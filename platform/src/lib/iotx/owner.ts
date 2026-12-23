/**
 * Foundry owner dashboard (the Foundry OS PDF's "initial owner dashboard"): merges the `facts`
 * that mould-production (06), heat-production, pouring (10) and production-planning send in their
 * EC2 summaries into 8 items. Pure: no fetching, so it can be checked with mocked answers.
 *
 * Then, as the downstream apps come online (PDF: "add actual recovered pieces, accepted pieces and
 * dispatch-ready pieces; do not present estimated pieces as actual output"):
 *   - the quantity chain today: each stage's own figure (06 → 10 → 11 → 12 → 13 → 14 → 15 → 17),
 *     never one computed from another;
 *   - plant status: WIP, orders, stores, cores, lab, maintenance, only for connected modules;
 *   - a recovered column in the part table (11's recovery_by_part).
 *
 * A missing or failing source is never shown as 0: each item carries "not-connected" or "no-data".
 * Estimated pieces are moulds poured x approved cavities, never counted castings.
 */
import type { Ec2FactList, Ec2FactNumber, Ec2FactRow, Ec2Facts, Ec2Module } from "./ec2";
import { PACKS } from "./packs";

export type OwnerStatus = "ok" | "not-connected" | "no-data";
/** Why an item has no value: the source isn't connected, or it is but sent nothing usable. */
export type OwnerSource = { status: OwnerStatus; module: string; note?: string };

export type OwnerMetric = OwnerSource & { value?: number };
export type OwnerRows = OwnerSource & { rows: Ec2FactRow[] };
export type OwnerPartRow = { part: string; produced: number | null; poured: number | null; pieces: number | null; recovered: number | null };

/** One stage of the quantity chain: its own figure from its own app, or why there is none. */
export type OwnerChainStep = OwnerMetric & {
  id: string;
  /** App number in the Foundry OS, e.g. "06". */
  app: string;
  label: string;
  /** Only estimated pieces (10): never to be read as counted output. */
  estimated?: true;
};
/** A plant status figure; only figures whose module is connected are listed. */
export type OwnerStatusItem = OwnerMetric & { id: string; app: string; label: string };

export type OwnerDashboard = {
  /** The day the modules report; undefined when none sent one or they disagree. */
  date?: string;
  warnings: string[];
  mouldsToday: OwnerMetric & { target?: number };
  heatsToday: OwnerMetric;
  estimatedPieces: OwnerMetric & { estimated: true; label: string; note: string };
  furnaces: OwnerRows;
  parts: { produced: OwnerSource; poured: OwnerSource; rows: OwnerPartRow[] };
  pairs: OwnerRows;
  producedVsPoured: { produced: OwnerMetric; poured: OwnerMetric; gap?: number };
  hourly: OwnerRows;
  planning: { status: OwnerStatus; planned?: number; ordersOpen?: number; ordersOverdue?: number };
  /** Moulds produced → … → dispatched today, each stage as reported by its own app. */
  chain: {
    steps: OwnerChainStep[];
    /** 14's rejected pieces today, shown beside accepted. */
    rejected: OwnerMetric;
    /** Recovered ÷ estimated pieces, in %, only when both are present (and the estimate > 0). */
    recovery?: { pct: number; label: "vs estimate" };
  };
  /** WIP, orders, stores, cores, lab and maintenance: only items whose module is connected. */
  plantStatus: OwnerStatusItem[];
  /** 11's part-wise recovery, the source of OwnerPartRow.recovered. */
  recoveredParts: OwnerSource;
};

export const ESTIMATE_NOTE = "moulds poured × approved cavities; not counted castings";

const NAMES: Record<string, string> = Object.fromEntries(PACKS.foundry.modules.map((m) => [m.id, m.name]));

type Src = { m?: Ec2Module; name: string };
const src = (modules: Ec2Module[], id: string): Src => {
  const m = modules.find((x) => x.id === id);
  return { m, name: m?.name ?? NAMES[id] ?? id };
};

/** The source's state for one fact: present, or why not. */
function status(s: Src, has: (f: Ec2Facts) => boolean): OwnerSource {
  const { m, name } = s;
  if (!m || m.state === "not-connected") return { status: "not-connected", module: name, note: `${name} isn't connected` };
  if (m.state === "no-summary") return { status: "not-connected", module: name, note: `${name} has no EC2 summary set up` };
  if (m.state === "error") return { status: "no-data", module: name, note: m.error ?? `Could not read ${name}` };
  if (!m.facts || !has(m.facts)) return { status: "no-data", module: name, note: `${name} sent no figures for this` };
  return { status: "ok", module: name };
}

function metric(s: Src, key: Ec2FactNumber): OwnerMetric {
  const st = status(s, (f) => typeof f[key] === "number");
  return st.status === "ok" ? { ...st, value: s.m!.facts![key] as number } : st;
}

function rows(s: Src, key: Ec2FactList): OwnerRows {
  const st = status(s, (f) => Array.isArray(f[key]));
  return { ...st, rows: st.status === "ok" ? [...(s.m!.facts![key] as Ec2FactRow[])] : [] };
}

const only = (r: OwnerRows): OwnerSource => ({ status: r.status, module: r.module, note: r.note });

/** Part numbers match whatever their case or surrounding spaces. */
const partKey = (k: string) => k.trim().toUpperCase();


/** null when no module sent any facts (the dashboard is then not shown). */
export function ownerDashboard(modules: Ec2Module[]): OwnerDashboard | null {
  if (!modules.some((m) => m.state === "ok" && m.facts)) return null;
  const mould = src(modules, "mould-production");
  const heat = src(modules, "heat-production");
  const pour = src(modules, "pouring");
  const plan = src(modules, "production-planning");
  const S = (id: string) => src(modules, id);
  const recovery = S("shakeout-recovery");

  // Dates: every module that sent one should report the same day.
  const dated = PACKS.foundry.modules.map((m) => src(modules, m.id)).filter((s) => s.m?.state === "ok" && s.m.facts?.date).map((s) => ({ name: s.name, date: s.m!.facts!.date! }));
  const days = [...new Set(dated.map((d) => d.date))];
  const warnings: string[] = [];
  if (days.length > 1) warnings.push(`Modules report different days: ${dated.map((d) => `${d.name} ${d.date}`).join(", ")}. Figures may not add up.`);

  const mouldsToday = metric(mould, "moulds_today");
  const planned = metric(plan, "planned_moulds_today");
  const pieces = metric(pour, "estimated_pieces_today");
  const poured = metric(pour, "moulds_poured_today");

  // Part-wise: 06 moulds produced joined with 10 moulds poured and estimated pieces.
  const prodRows = rows(mould, "moulds_by_part");
  const pourRows = rows(pour, "poured_by_part");
  const recRows = rows(recovery, "recovery_by_part");
  const parts = new Map<string, OwnerPartRow>();
  const row = (k: string) => {
    const id = partKey(k);
    let r = parts.get(id);
    if (!r) {
      r = {
        part: k.trim(),
        produced: prodRows.status === "ok" ? 0 : null,
        poured: pourRows.status === "ok" ? 0 : null,
        pieces: pourRows.status === "ok" ? 0 : null,
        recovered: recRows.status === "ok" ? 0 : null,
      };
      parts.set(id, r);
    }
    return r;
  };
  for (const r of prodRows.rows) row(r.key).produced! += r.value;
  for (const r of pourRows.rows) {
    const p = row(r.key);
    p.poured! += r.value;
    // A pour row without pieces leaves the estimate unknown rather than 0.
    p.pieces = r.pieces === undefined || p.pieces === null ? null : p.pieces + r.pieces;
  }
  // Recovered pieces are 11's own count; its `pieces` (estimate) is not used here, 10's is.
  for (const r of recRows.rows) row(r.key).recovered! += r.value;
  const partRows = [...parts.values()].sort((a, b) => a.part.localeCompare(b.part, undefined, { numeric: true }));

  const hourly = rows(mould, "moulds_by_hour");
  // Kept in the order the module sends: its production day (e.g. 07:00 … 06:00), which crosses midnight.

  const planSt = status(plan, () => true);
  const pf = planSt.status === "ok" ? plan.m!.facts! : undefined;

  // The quantity chain: every stage from its own app; a gap stays a gap.
  const step = (id: string, app: string, label: string, m: OwnerMetric, estimated?: true): OwnerChainStep => ({ ...m, id, app, label, ...(estimated ? { estimated } : {}) });
  const recovered = metric(recovery, "recovered_pieces_today");
  const dispatch = S("dispatch");
  const steps: OwnerChainStep[] = [
    step("moulds-produced", "06", "Moulds produced", mouldsToday),
    step("moulds-poured", "10", "Moulds poured", poured),
    step("estimated-pieces", "10", "Estimated pieces", pieces, true),
    step("recovered", "11", "Recovered pieces", recovered),
    step("cleaned", "12", "Cleaned pieces", metric(S("fettling"), "cleaned_pieces_today")),
    step("heat-treated", "13", "Heat-treated pieces", metric(S("heat-treatment"), "treated_pieces_today")),
    step("accepted", "14", "Accepted pieces", metric(S("quality"), "accepted_pieces_today")),
    step("machined", "15", "Machined pieces", metric(S("machining"), "machined_pieces_today")),
    step("dispatch-ready", "17", "Dispatch-ready stock", metric(dispatch, "dispatch_ready_pieces")),
    step("dispatched", "17", "Dispatched today", metric(dispatch, "dispatched_pieces_today")),
  ];
  const recovery_pct =
    recovered.value !== undefined && pieces.value !== undefined && pieces.value > 0
      ? { pct: Math.round((recovered.value / pieces.value) * 1000) / 10, label: "vs estimate" as const }
      : undefined;

  // Plant status: only modules that are connected (a connected module that failed shows "no data").
  const stat = (id: string, app: string, label: string, mod: string, key: Ec2FactNumber): OwnerStatusItem => ({ ...metric(S(mod), key), id, app, label });
  const plantStatus = [
    stat("wip", "16", "WIP pieces", "wip-traceability", "wip_pieces"),
    stat("customer-orders", "01", "Customer orders open", "customer-order", "customer_orders_open"),
    stat("due-7d", "01", "Pieces due in 7 days", "customer-order", "order_pieces_due_7d"),
    stat("below-reorder", "05", "Materials below reorder", "stores", "materials_below_reorder"),
    stat("cores-made", "07", "Cores made today", "core-shop", "cores_made_today"),
    stat("cores-rejected", "07", "Cores rejected today", "core-shop", "cores_rejected_today"),
    stat("heats-tested", "09", "Heats tested today", "metallurgy-lab", "heats_tested_today"),
    stat("heats-held", "09", "Heats held today", "metallurgy-lab", "heats_held_today"),
    stat("assets-down", "18", "Assets down", "maintenance", "assets_down"),
    stat("breakdown-min", "18", "Breakdown minutes today", "maintenance", "breakdown_minutes_today"),
  ].filter((i) => i.status !== "not-connected");

  return {
    date: days.length === 1 ? days[0] : undefined,
    warnings,
    mouldsToday: planned.status === "ok" ? { ...mouldsToday, target: planned.value } : mouldsToday,
    heatsToday: metric(heat, "heats_today"),
    estimatedPieces: { ...pieces, estimated: true, label: "Estimated pieces produced today", note: ESTIMATE_NOTE },
    furnaces: rows(heat, "heats_by_furnace"),
    parts: { produced: only(prodRows), poured: only(pourRows), rows: partRows },
    pairs: rows(pour, "poured_by_pair"),
    producedVsPoured: {
      produced: mouldsToday,
      poured,
      gap: mouldsToday.value !== undefined && poured.value !== undefined ? mouldsToday.value - poured.value : undefined,
    },
    hourly,
    planning: { status: planSt.status, planned: pf?.planned_moulds_today, ordersOpen: pf?.orders_open, ordersOverdue: pf?.orders_overdue },
    chain: { steps, rejected: metric(S("quality"), "rejected_pieces_today"), ...(recovery_pct ? { recovery: recovery_pct } : {}) },
    plantStatus,
    recoveredParts: only(recRows),
  };
}

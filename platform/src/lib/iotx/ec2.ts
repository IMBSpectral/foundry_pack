/**
 * EC2 (Executive Command Centre) data: each pack module reports its own summary through a
 * server function (PACK_MODULE_<ID>_EC2_URL, called with x-api-key = PACK_MODULE_<ID>_EC2_KEY).
 * EC2 only reads those summaries; it never touches a module's database.
 *
 * The contract every module's summary function answers (JSON):
 *   {
 *     "asOf": "2026-12-08T10:00:00.000Z",
 *     "kpis":   [{ "label": "Moulds today", "value": 412, "unit": "moulds", "target": 480, "tone": "warn", "hint": "86% of target" }],
 *     "alerts": [{ "text": "Line stopped 40 min (pattern change)", "level": "warn" }],
 *     "facts":  { "date": "2026-12-08", "moulds_today": 412, "moulds_by_hour": [{ "key": "08", "value": 52 }] }
 *   }
 *
 * `facts` (optional) are raw numbers for the owner dashboard (owner.ts). Known keys only:
 *   mould-production:    date, moulds_today, moulds_by_hour [{key,value}], moulds_by_part [{key,value}]
 *   heat-production:     date, heats_today, heats_by_furnace [{key,value}]
 *   pouring:             date, moulds_poured_today, estimated_pieces_today, heats_poured_today,
 *                        poured_by_part [{key,value,pieces}], poured_by_pair [{key,value,pieces}]
 *   production-planning: date, planned_moulds_today, orders_open, orders_overdue
 *   customer-order:      date, customer_orders_open, order_pieces_due_7d
 *   stores:              date, materials_below_reorder
 *   core-shop:           date, cores_made_today, cores_rejected_today
 *   metallurgy-lab:      date, heats_tested_today, heats_held_today
 *   shakeout-recovery:   date, recovered_pieces_today, recovery_by_part [{key: part, value: recovered, pieces: estimated}]
 *   fettling:            date, cleaned_pieces_today
 *   heat-treatment:      date, treated_pieces_today
 *   quality:             date, accepted_pieces_today, rejected_pieces_today
 *   machining:           date, machined_pieces_today
 *   wip-traceability:    date, wip_pieces
 *   dispatch:            date, dispatch_ready_pieces, dispatched_pieces_today
 *   maintenance:         date, assets_down, breakdown_minutes_today
 * (foundry-suite/docs/CONTRACTS.md, "EC2 facts, by app"). A missing source is left out, never sent as 0.
 */
import { activePack, moduleEc2, moduleUrl } from "./pack-server";
import type { PackId, PackModule } from "./packs";

export type Tone = "good" | "warn" | "bad" | "neutral";
export type Ec2Kpi = { label: string; value: string | number; unit?: string; target?: number; tone: Tone; hint?: string };
export type Ec2Alert = { text: string; level: "info" | "warn" | "bad" };
/** One row of a breakdown: key = hour, part number, furnace or pair; value = count; pieces = estimated pieces. */
export type Ec2FactRow = { key: string; value: number; pieces?: number };
export type Ec2Facts = {
  date?: string;
  moulds_today?: number;
  heats_today?: number;
  moulds_poured_today?: number;
  estimated_pieces_today?: number;
  heats_poured_today?: number;
  planned_moulds_today?: number;
  orders_open?: number;
  orders_overdue?: number;
  customer_orders_open?: number;
  order_pieces_due_7d?: number;
  materials_below_reorder?: number;
  cores_made_today?: number;
  cores_rejected_today?: number;
  heats_tested_today?: number;
  heats_held_today?: number;
  recovered_pieces_today?: number;
  cleaned_pieces_today?: number;
  treated_pieces_today?: number;
  accepted_pieces_today?: number;
  rejected_pieces_today?: number;
  machined_pieces_today?: number;
  wip_pieces?: number;
  dispatch_ready_pieces?: number;
  dispatched_pieces_today?: number;
  assets_down?: number;
  breakdown_minutes_today?: number;
  moulds_by_hour?: Ec2FactRow[];
  moulds_by_part?: Ec2FactRow[];
  heats_by_furnace?: Ec2FactRow[];
  poured_by_part?: Ec2FactRow[];
  poured_by_pair?: Ec2FactRow[];
  /** Shakeout & Recovery: key = part, value = recovered pieces, pieces = estimated pieces. */
  recovery_by_part?: Ec2FactRow[];
};
export type Ec2Module = PackModule & {
  state: "ok" | "not-connected" | "no-summary" | "error";
  opened: boolean;
  asOf?: string;
  kpis: Ec2Kpi[];
  alerts: Ec2Alert[];
  facts?: Ec2Facts;
  error?: string;
};

const TONES: Tone[] = ["good", "warn", "bad", "neutral"];
const LEVELS: Ec2Alert["level"][] = ["info", "warn", "bad"];
const str = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");

const FACT_NUMBERS = [
  "moulds_today",
  "heats_today",
  "moulds_poured_today",
  "estimated_pieces_today",
  "heats_poured_today",
  "planned_moulds_today",
  "orders_open",
  "orders_overdue",
  "customer_orders_open",
  "order_pieces_due_7d",
  "materials_below_reorder",
  "cores_made_today",
  "cores_rejected_today",
  "heats_tested_today",
  "heats_held_today",
  "recovered_pieces_today",
  "cleaned_pieces_today",
  "treated_pieces_today",
  "accepted_pieces_today",
  "rejected_pieces_today",
  "machined_pieces_today",
  "wip_pieces",
  "dispatch_ready_pieces",
  "dispatched_pieces_today",
  "assets_down",
  "breakdown_minutes_today",
] as const;
export type Ec2FactNumber = (typeof FACT_NUMBERS)[number];
const FACT_ROWS = ["moulds_by_hour", "moulds_by_part", "heats_by_furnace", "poured_by_part", "poured_by_pair", "recovery_by_part"] as const;
export type Ec2FactList = (typeof FACT_ROWS)[number];
const count = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** A real calendar day as YYYY-MM-DD, else undefined. */
function day(v: unknown): string | undefined {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : undefined;
}

/** Only the known fact keys, counts finite and >= 0, rows capped at 200; anything else is dropped. */
export function cleanFacts(raw: unknown): Ec2Facts | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const d = raw as Record<string, unknown>;
  const out: Ec2Facts = {};
  const date = day(d.date);
  if (date) out.date = date;
  for (const k of FACT_NUMBERS) {
    const n = count(d[k]);
    if (n !== undefined) out[k] = n;
  }
  for (const k of FACT_ROWS) {
    if (!Array.isArray(d[k])) continue;
    out[k] = (d[k] as unknown[])
      .slice(0, 200)
      .map((r): Ec2FactRow | null => {
        const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
        const key = typeof o.key === "string" ? o.key.trim() : "";
        const value = count(o.value);
        if (!key || key.length > 60 || value === undefined) return null;
        const pieces = count(o.pieces);
        return pieces === undefined ? { key, value } : { key, value, pieces };
      })
      .filter((r): r is Ec2FactRow => !!r);
  }
  return Object.keys(out).length ? out : undefined;
}

/** Keeps only well-formed fields: a module's answer is data, never trusted shape. */
export function cleanSummary(raw: unknown): { asOf?: string; kpis: Ec2Kpi[]; alerts: Ec2Alert[]; facts?: Ec2Facts } {
  const d = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const kpis = (Array.isArray(d.kpis) ? d.kpis : [])
    .slice(0, 12)
    .map((k): Ec2Kpi | null => {
      const o = (k ?? {}) as Record<string, unknown>;
      const label = str(o.label, 60);
      const value = typeof o.value === "number" && Number.isFinite(o.value) ? o.value : str(o.value, 40);
      if (!label || value === "") return null;
      return {
        label,
        value,
        unit: str(o.unit, 20) || undefined,
        target: typeof o.target === "number" && Number.isFinite(o.target) ? o.target : undefined,
        tone: TONES.includes(o.tone as Tone) ? (o.tone as Tone) : "neutral",
        hint: str(o.hint, 120) || undefined,
      };
    })
    .filter((k): k is Ec2Kpi => !!k);
  const alerts = (Array.isArray(d.alerts) ? d.alerts : [])
    .slice(0, 20)
    .map((a): Ec2Alert | null => {
      const o = (a ?? {}) as Record<string, unknown>;
      const text = str(o.text, 200);
      return text ? { text, level: LEVELS.includes(o.level as Ec2Alert["level"]) ? (o.level as Ec2Alert["level"]) : "info" } : null;
    })
    .filter((a): a is Ec2Alert => !!a);
  const asOf = str(d.asOf, 40);
  const facts = cleanFacts(d.facts);
  return { asOf: asOf && !Number.isNaN(Date.parse(asOf)) ? asOf : undefined, kpis, alerts, ...(facts ? { facts } : {}) };
}

async function readModule(m: PackModule): Promise<Ec2Module> {
  const base = { ...m, opened: !!moduleUrl(m), kpis: [], alerts: [] };
  if (!moduleUrl(m)) return { ...base, state: "not-connected" };
  const src = moduleEc2(m);
  if (!src) return { ...base, state: "no-summary" };
  try {
    const r = await fetch(src.url, {
      headers: { "x-api-key": src.key, ...(src.anon ? { apikey: src.anon } : {}) },
      cache: "no-store",
      // Generous: on a busy server the modules' functions queue, and a slow answer beats a false "down".
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) return { ...base, state: "error", error: `${m.name} answered ${r.status}` };
    return { ...base, state: "ok", ...cleanSummary(await r.json()) };
  } catch (e) {
    return { ...base, state: "error", error: e instanceof Error && e.name === "TimeoutError" ? `${m.name} took too long to answer` : `Could not reach ${m.name}` };
  }
}

export type Ec2Snapshot = { packId: PackId; pack: string; modules: Ec2Module[]; at: string };

/**
 * The last snapshot, kept in memory so EC2 opens at once: reading every module takes seconds (18 server
 * functions). Fresh for FRESH_MS; after that it is still shown (up to STALE_MS old) while a new one is read
 * in the background, so the next visit gets it. Older than that, the page waits for a new read.
 */
const FRESH_MS = 20_000;
const STALE_MS = 10 * 60_000;
let last: { snap: Ec2Snapshot; t: number } | null = null;
let reading: Promise<Ec2Snapshot | null> | null = null;

async function readAll(): Promise<Ec2Snapshot | null> {
  const pack = activePack();
  if (!pack) return null;
  const snap = { packId: pack.id, pack: pack.name, modules: await Promise.all(pack.modules.map(readModule)), at: new Date().toISOString() };
  last = { snap, t: Date.now() };
  return snap;
}

/** Every module of the active pack, read in parallel (see the cache note above). */
export async function ec2Snapshot(opts: { fresh?: boolean } = {}): Promise<Ec2Snapshot | null> {
  const pack = activePack();
  if (!pack) return null;
  const age = last && last.snap.packId === pack.id ? Date.now() - last.t : Infinity;
  if (!opts.fresh && age < FRESH_MS) return last!.snap;
  reading ??= readAll().finally(() => (reading = null));
  if (!opts.fresh && age < STALE_MS) {
    reading.catch(() => null);
    return last!.snap;
  }
  return reading;
}

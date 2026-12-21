// WIP & Traceability (Foundry OS app 16): where every casting lot is, and its full history from heat to dispatch.
// This app owns no master records. It reads Pouring (10), Shakeout & Recovery (11), Fettling (12), Heat Treatment
// (13), Quality (14), Machining (15) and Dispatch (17), keeps a cached copy of those reads, and stores only the
// cache and people's notes and "on watch" marks. Shared by the server function and the app. No imports.
//
// Quantities stay stage-specific. The pour's figure is an estimate (moulds × cavities) and is labelled so.
// Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "wip.view", label: "See WIP, genealogy and search, and refresh the data", group: "WIP" },
  { key: "wip.edit", label: "Put lots on watch and write notes", group: "WIP" },
];

export const ROLES = [
  { key: "manager", name: "Production manager", permissions: ["wip.view", "wip.edit", "admin.audit"] },
  { key: "user", name: "Shop floor", permissions: ["wip.view", "wip.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["wip.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** How many production days back the copy covers (lots dated in this window). */
  sync_days: "60",
  /** Scheduled refresh: the copy is refreshed when it's older than this many minutes. */
  sync_minutes: "15",
  /** A lot sitting at a stage longer than this many days is shown as old. */
  age_warn_days: "7",
};

export const LIMITS = { syncDaysMax: 365, readDays: 92 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** IDs and part numbers are matched case-insensitively after trimming. */
export const key = (s: unknown) => String(s ?? "").trim().toUpperCase();
export function cleanCode(v: unknown, label = "ID", max = 60): string {
  const s = str(v, max).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export function cleanInt(v: unknown, label: string, min: number, max: number, optional = false): number | null {
  if (blank(v)) {
    if (optional) return null;
    throw bad(`${label} is required.`);
  }
  const n = Number(String(v).trim());
  if (!Number.isInteger(n)) throw bad(`${label} must be a whole number.`);
  if (n < min || n > max) throw bad(`${label} must be from ${min} to ${max}.`);
  return n;
}

// ---- dates and the production day ----
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isDate(v: unknown): v is string {
  if (typeof v !== "string" || !DATE_RE.test(v)) return false;
  const d = new Date(v + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
export function cleanDate(v: unknown, label = "Date"): string {
  const s = str(v, 10);
  if (!isDate(s)) throw bad(`${label} must be a date (YYYY-MM-DD).`);
  return s;
}
export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86_400_000);
export function dayConfig(settings: Record<string, string | undefined>) {
  const h = Number(settings.day_start_hour);
  const tz = Number(settings.tz);
  return { startHour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 7, tz: Number.isInteger(tz) && tz >= -720 && tz <= 840 ? tz : 330 };
}
/** The production date an instant belongs to (06:59 on 10 Dec in India with a 07:00 start is still 9 Dec). */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}
/** Date windows of at most `days` days covering from..to (read APIs take at most 92 days per call). */
export function windows(from: string, to: string, days = LIMITS.readDays): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let a = from;
  while (a <= to && out.length < 10) {
    const b = addDays(a, days - 1) < to ? addDays(a, days - 1) : to;
    out.push({ from: a, to: b });
    a = addDays(b, 1);
  }
  return out;
}

// ---- the sources (contract shapes, see docs/CONTRACTS.md) ----
export type Pour = { pour_id: string; date: string; heat_no: string; furnace?: string; pattern_code: string; pair_group_id: string | null; moulds_poured: number; moulds_scrapped?: number; lines: { part_no: string; cavities: number; estimated_pieces: number }[] };
export type Lot = { lot_id: string; date: string; pour_id: string; heat_no: string; pattern_code: string; pair_group_id: string | null; part_no: string; estimated_pieces: number; recovered_pieces: number; rejected_pieces: number; status: string };
export type Fettle = { record_id: string; date: string; lot_id: string; part_no: string; pieces_in: number; cleaned_pieces: number; rejected_pieces: number };
export type Batch = { batch_id: string; date: string; furnace?: string; cycle?: string; status: string; lots: { lot_id: string; part_no: string; pieces: number }[]; treated_pieces?: number };
export type Insp = { inspection_id: string; date: string; lot_id: string; part_no: string; stage: string; pieces_inspected: number; accepted: number; rejected: number; rework: number; disposition: string };
export type MJob = { job_id: string; date: string; lot_id: string; part_no: string; pieces_in: number; machined_ok: number; rejected: number; outsourced_to: string | null; status: string };
/** v1: pieces = on hand; available = unreserved ready stock. Additive movement fields are optional for old snapshots. */
export type Fg = { fg_lot_id: string; part_no: string; pieces: number; available: number; inspection_id: string; received?: number; adjusted?: number; dispatched?: number; reserved?: number; on_hand?: number };
/** Never infer dispatch from missing stock: adjustment and reservation are distinct movements. */
export const hasFgMovements = (f: Fg) => [f.received, f.adjusted, f.dispatched, f.reserved, f.on_hand].every((n) => typeof n === "number" && Number.isFinite(n));
/** Pieces that came into an FG lot: received when Dispatch sends it, otherwise the pieces on hand. */
export const fgIn = (f: Fg) => n0(f.received ?? f.pieces);
export type Disp = { dispatch_id: string; date: string; customer_id?: string; order_id?: string; part_no: string; pieces: number; vehicle?: string; invoice_no?: string; fg_lot_id?: string; lot_id?: string };

export type Snapshot = { pours: Pour[] | null; lots: Lot[] | null; fettling: Fettle[] | null; batches: Batch[] | null; inspections: Insp[] | null; jobs: MJob[] | null; fg: Fg[] | null; dispatches: Disp[] | null };
export const SOURCES: { key: keyof Snapshot; prefix: string; name: string; ranged: boolean; label: string; params?: Record<string, string> }[] = [
  { key: "pours", prefix: "POURING", name: "pours", ranged: true, label: "Pouring" },
  { key: "lots", prefix: "RECOVERY", name: "casting_lots", ranged: true, label: "Shakeout & Recovery" },
  { key: "fettling", prefix: "FETTLING", name: "fettling", ranged: true, label: "Fettling" },
  { key: "batches", prefix: "TREATMENT", name: "batches", ranged: true, label: "Heat Treatment" },
  { key: "inspections", prefix: "QUALITY", name: "inspection_lots", ranged: true, label: "Quality" },
  { key: "jobs", prefix: "MACHINING", name: "jobs", ranged: true, label: "Machining" },
  // include_empty: lots dispatched in full stay in the copy, so their dispatches trace back to the lot.
  { key: "fg", prefix: "DISPATCH", name: "fg_stock", ranged: false, label: "Finished goods stock", params: { include_empty: "1" } },
  { key: "dispatches", prefix: "DISPATCH", name: "dispatches", ranged: true, label: "Dispatches" },
];
export const emptySnapshot = (): Snapshot => ({ pours: null, lots: null, fettling: null, batches: null, inspections: null, jobs: null, fg: null, dispatches: null });

// ---- stages ----
export const STAGES = ["pour_estimate", "recovery", "fettling", "treatment", "inspection", "machining", "final_inspection", "fg", "dispatch"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  pour_estimate: "Pour (estimate)",
  recovery: "Shakeout & recovery",
  fettling: "Fettling",
  treatment: "Heat treatment",
  inspection: "Inspection",
  machining: "Machining",
  final_inspection: "Final inspection",
  fg: "Finished goods",
  dispatch: "Dispatch",
};
/** Stages pieces move through, in order. The pour (an estimate) and dispatch (out of FG) aren't in the chain. */
export const CHAIN: Stage[] = ["recovery", "fettling", "treatment", "inspection", "machining", "final_inspection", "fg"];
/** Stages where pieces count as work in progress (finished goods are stock, not WIP). */
export const WIP_STAGES: Stage[] = ["recovery", "fettling", "treatment", "inspection", "machining", "final_inspection"];
/** An inspection after machining (final, PDI…) comes after the machining stage. */
export const isFinalInspection = (stage: unknown) => /machin|final|dispatch|pdi/i.test(String(stage ?? ""));

export type StageRecord = {
  stage: Stage;
  ref: string;
  date: string;
  pieces_in: number | null;
  /** null while the stage is still working on the pieces (loaded batch, open job). */
  pieces_out: number | null;
  rejected: number | null;
  estimate?: boolean;
  status?: string;
  note?: string;
  flags: string[];
};
export type StageTotal = { stage: Stage; records: number; pieces_in: number; pieces_out: number; in_process: number; taken_by_next: number; waiting: number; last_date: string; flags: string[] };
export type Genealogy = {
  lot_id: string;
  found: boolean;
  part_no: string;
  heat_no: string;
  pour_id: string;
  pattern_code: string;
  pair_group_id: string | null;
  date: string;
  records: StageRecord[];
  totals: StageTotal[];
  flags: string[];
  wip: number;
  wip_stage: Stage | null;
  /** Stock physically present, draft reservations, and ready stock are separate. */
  fg_on_hand: number;
  fg_reserved: number;
  fg_available: number;
  fg_adjusted: number | null;
  fg_accounting_complete: boolean;
  dispatched: number;
  /** The furthest stage reached. */
  stage: Stage | null;
};

const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const n0 = (v: unknown) => num(v) ?? 0;
const group = <T>(rows: T[] | null, k: (r: T) => string) => {
  const m = new Map<string, T[]>();
  for (const r of rows ?? []) {
    const kk = key(k(r));
    if (!kk) continue;
    const l = m.get(kk);
    if (l) l.push(r);
    else m.set(kk, [r]);
  }
  return m;
};

/** The snapshot grouped by lot, built once per request. */
export function indexSnapshot(s: Snapshot) {
  const batchByLot = new Map<string, { b: Batch; pieces: number }[]>();
  for (const b of s.batches ?? [])
    for (const l of b.lots ?? []) {
      const kk = key(l.lot_id);
      if (!kk) continue;
      const e = batchByLot.get(kk) ?? [];
      e.push({ b, pieces: n0(l.pieces) });
      batchByLot.set(kk, e);
    }
  const inspById = new Map((s.inspections ?? []).map((i) => [key(i.inspection_id), i]));
  const fgByLot = new Map<string, Fg[]>();
  for (const f of s.fg ?? []) {
    const i = inspById.get(key(f.inspection_id));
    if (!i) continue;
    const kk = key(i.lot_id);
    fgByLot.set(kk, [...(fgByLot.get(kk) ?? []), f]);
  }
  const fgById = new Map((s.fg ?? []).map((f) => [key(f.fg_lot_id), f]));
  const dispByLot = new Map<string, Disp[]>();
  for (const d of s.dispatches ?? []) {
    let lk = key(d.lot_id);
    if (!lk && d.fg_lot_id) {
      const f = fgById.get(key(d.fg_lot_id));
      const i = f ? inspById.get(key(f.inspection_id)) : undefined;
      lk = i ? key(i.lot_id) : "";
    }
    if (lk) dispByLot.set(lk, [...(dispByLot.get(lk) ?? []), d]);
  }
  const idx = {
    s,
    lots: new Map((s.lots ?? []).map((l) => [key(l.lot_id), l])),
    pours: new Map((s.pours ?? []).map((p) => [key(p.pour_id), p])),
    fettling: group(s.fettling, (r) => r.lot_id),
    batches: batchByLot,
    inspections: group(s.inspections, (r) => r.lot_id),
    jobs: group(s.jobs, (r) => r.lot_id),
    fg: fgByLot,
    fgById,
    inspById,
    dispatches: dispByLot,
  };
  // Every lot any source mentions (a downstream record can name a lot Recovery doesn't list).
  const ids = new Map<string, string>();
  for (const l of s.lots ?? []) if (key(l.lot_id)) ids.set(key(l.lot_id), l.lot_id);
  for (const m of [idx.fettling, idx.inspections, idx.jobs] as Map<string, { lot_id: string }[]>[]) for (const [k, rows] of m) if (!ids.has(k)) ids.set(k, rows[0].lot_id);
  for (const [k, rows] of batchByLot) if (!ids.has(k)) ids.set(k, (rows[0].b.lots.find((l) => key(l.lot_id) === k)?.lot_id ?? k) as string);
  return { ...idx, lotIds: ids };
}
export type Index = ReturnType<typeof indexSnapshot>;

/** Full history of one lot: each stage's records with pieces in and out, stage totals, and what doesn't add up. */
export function genealogy(lotIdIn: string, idx: Index, today: string): Genealogy {
  const k = key(lotIdIn);
  const lot = idx.lots.get(k);
  const fet = idx.fettling.get(k) ?? [];
  const bat = idx.batches.get(k) ?? [];
  const ins = idx.inspections.get(k) ?? [];
  const jobs = idx.jobs.get(k) ?? [];
  const fg = idx.fg.get(k) ?? [];
  const disp = idx.dispatches.get(k) ?? [];
  const pour = lot?.pour_id ? idx.pours.get(key(lot.pour_id)) : undefined;
  const part_no = lot?.part_no || fet[0]?.part_no || ins[0]?.part_no || jobs[0]?.part_no || bat[0]?.b.lots.find((l) => key(l.lot_id) === k)?.part_no || "";
  const records: StageRecord[] = [];
  const push = (r: Omit<StageRecord, "flags"> & { flags?: string[] }) => records.push({ ...r, flags: r.flags ?? [] });
  const overIn = (inp: number | null, out: number | null) => (inp !== null && out !== null && out > inp ? [`${out - inp} more out than in`] : []);
  const lost = (inp: number | null, out: number | null, rej: number | null, extra = 0) => {
    if (inp === null || out === null) return [];
    const u = inp - out - (rej ?? 0) - extra;
    return u > 0 ? [`${u} piece(s) unaccounted`] : u < 0 && out <= inp ? [`${-u} more out + rejected than in`] : [];
  };

  if (pour) {
    const line = pour.lines?.find((l) => key(l.part_no) === key(part_no));
    push({ stage: "pour_estimate", ref: pour.pour_id, date: pour.date, pieces_in: null, pieces_out: line ? n0(line.estimated_pieces) : null, rejected: null, estimate: true, note: `${n0(pour.moulds_poured)} mould(s) poured, pattern ${pour.pattern_code}` });
  }
  if (lot) {
    const out = n0(lot.recovered_pieces);
    const rej = n0(lot.rejected_pieces);
    const est = num(lot.estimated_pieces);
    push({ stage: "recovery", ref: lot.lot_id, date: lot.date, pieces_in: out + rej, pieces_out: out, rejected: rej, status: lot.status, note: est !== null ? `estimate was ${est}` : undefined });
  }
  for (const f of fet) {
    const i = num(f.pieces_in);
    const o = num(f.cleaned_pieces);
    const r = num(f.rejected_pieces);
    push({ stage: "fettling", ref: f.record_id, date: f.date, pieces_in: i, pieces_out: o, rejected: r, flags: [...overIn(i, o), ...lost(i, o, r)] });
  }
  for (const { b, pieces } of bat) push({ stage: "treatment", ref: b.batch_id, date: b.date, pieces_in: pieces, pieces_out: b.status === "done" ? pieces : b.status === "failed" ? 0 : null, rejected: b.status === "failed" ? pieces : null, status: b.status, note: b.status === "failed" ? "batch failed" : b.status === "loaded" ? "in the furnace" : undefined });
  for (const i of ins) {
    const inp = num(i.pieces_inspected);
    const ok = num(i.accepted);
    const rej = num(i.rejected);
    const rw = n0(i.rework);
    const hold = i.disposition === "hold";
    push({
      stage: isFinalInspection(i.stage) ? "final_inspection" : "inspection",
      ref: i.inspection_id,
      date: i.date,
      pieces_in: inp,
      pieces_out: ok,
      rejected: rej,
      status: i.disposition,
      note: [i.stage, rw ? `${rw} for rework` : "", hold ? "on hold" : ""].filter(Boolean).join(" · ") || undefined,
      flags: [...overIn(inp, ok), ...(hold ? [] : lost(inp, ok, rej, rw))],
    });
  }
  for (const j of jobs) {
    const done = j.status === "done";
    const i = num(j.pieces_in);
    const o = done ? num(j.machined_ok) : null;
    const r = done ? num(j.rejected) : null;
    push({ stage: "machining", ref: j.job_id, date: j.date, pieces_in: i, pieces_out: o, rejected: r, status: j.status, note: j.outsourced_to ? `at ${j.outsourced_to}` : "in-house", flags: done ? [...overIn(i, o), ...lost(i, o, r)] : [] });
  }
  const fgMovements = fg.map((f) => {
    const received = fgIn(f);
    const onHand = n0(f.on_hand ?? f.pieces);
    const available = Math.max(0, n0(f.available));
    const reserved = n0(f.reserved ?? Math.max(0, onHand - available));
    const complete = hasFgMovements(f);
    // A legacy cached row can report physical stock, but its missing movement totals
    // cannot be inferred. Count only confirmed dispatch records explicitly tied to it.
    const linked = disp.filter((d) => key(d.fg_lot_id) === key(f.fg_lot_id)).reduce((s, d) => s + n0(d.pieces), 0);
    const shipped = complete ? n0(f.dispatched) : linked;
    const adjusted = complete ? n0(f.adjusted) : null;
    const flags: string[] = [];
    if (complete) {
      if (received + n0(adjusted) - shipped !== onHand) flags.push("Finished-goods on-hand balance does not match receipts + adjustments − shipments");
      if (onHand - reserved !== available || onHand < 0 || reserved < 0 || shipped < 0 || received < 0) flags.push("Finished-goods availability or movement totals are inconsistent");
      if (linked > shipped) flags.push(`${linked} confirmed dispatch pieces exceed the FG ledger's ${shipped} shipped pieces; refresh sources`);
    } else {
      flags.push("Older FG snapshot lacks movement totals; refresh to verify all shipments and adjustments");
    }
    const note = [`${onHand} on hand`, `${reserved} reserved`, `${available} ready`, adjusted === null ? "adjustments unknown" : `adjustment ${adjusted > 0 ? "+" : ""}${adjusted}`, complete ? `${shipped} dispatched` : `${shipped} confirmed from linked records`].join(" · ");
    push({ stage: "fg", ref: f.fg_lot_id, date: idx.inspById.get(key(f.inspection_id))?.date ?? "", pieces_in: received, pieces_out: shipped, rejected: null, note, flags });
    return { onHand, available, reserved, shipped, adjusted, complete };
  });
  for (const d of disp) push({ stage: "dispatch", ref: d.dispatch_id, date: d.date, pieces_in: n0(d.pieces), pieces_out: n0(d.pieces), rejected: null, note: d.invoice_no ? `invoice ${d.invoice_no}` : undefined });
  records.sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) || a.date.localeCompare(b.date) || a.ref.localeCompare(b.ref));

  // Stage totals along the chain: what each stage took from the one before, and what is waiting.
  const present = CHAIN.filter((st) => records.some((r) => r.stage === st));
  const totals: StageTotal[] = present.map((st) => {
    const rs = records.filter((r) => r.stage === st);
    const hold = st === "inspection" || st === "final_inspection" ? rs.filter((r) => r.status === "hold" || /rework/.test(r.note ?? "")) : [];
    const heldPieces = hold.reduce((s, r) => s + Math.max(0, n0(r.pieces_in) - n0(r.pieces_out) - n0(r.rejected)), 0);
    return {
      stage: st,
      records: rs.length,
      pieces_in: rs.reduce((s, r) => s + n0(r.pieces_in), 0),
      pieces_out: rs.reduce((s, r) => s + n0(r.pieces_out), 0),
      in_process: rs.filter((r) => r.pieces_out === null).reduce((s, r) => s + n0(r.pieces_in), 0) + heldPieces,
      taken_by_next: 0,
      waiting: 0,
      last_date: rs.reduce((m, r) => (r.date > m ? r.date : m), ""),
      flags: rs.flatMap((r) => r.flags.map((f) => `${r.ref}: ${f}`)),
    };
  });
  for (let i = 0; i < totals.length; i++) {
    const t = totals[i];
    const next = totals[i + 1];
    t.taken_by_next = next ? next.pieces_in : 0;
    if (next && next.pieces_in > t.pieces_out) t.flags.push(`${STAGE_LABEL[next.stage]} took ${next.pieces_in} but only ${t.pieces_out} came out of ${STAGE_LABEL[t.stage].toLowerCase()}`);
    t.waiting = t.stage === "fg" ? 0 : Math.max(0, t.pieces_out - t.taken_by_next);
  }
  const dispatchedFromFg = fgMovements.reduce((s, f) => s + f.shipped, 0);
  const dispTotal = records.filter((r) => r.stage === "dispatch").reduce((s, r) => s + n0(r.pieces_in), 0);
  const complete = fgMovements.every((f) => f.complete);
  const flags = totals.flatMap((t) => t.flags);
  // Dispatch read rows are date-limited but the FG ledger is cumulative. A smaller
  // history is normal; larger confirmed history means the source copies disagree.
  if (complete && fg.length && dispTotal > dispatchedFromFg) flags.push(`${dispTotal} confirmed dispatch pieces exceed the FG ledger's ${dispatchedFromFg} shipped pieces; refresh sources`);
  const wipByStage = totals.filter((t) => WIP_STAGES.includes(t.stage)).map((t) => ({ stage: t.stage, pieces: t.waiting + t.in_process }));
  const wip = wipByStage.reduce((s, w) => s + w.pieces, 0);
  const lastWip = [...wipByStage].reverse().find((w) => w.pieces > 0);
  const furthest = [...records].reverse().find((r) => r.stage !== "pour_estimate")?.stage ?? (records.length ? "pour_estimate" : null);
  void today;
  return {
    lot_id: lot?.lot_id ?? idx.lotIds.get(k) ?? lotIdIn,
    found: !!lot,
    part_no,
    heat_no: lot?.heat_no || pour?.heat_no || "",
    pour_id: lot?.pour_id || "",
    pattern_code: lot?.pattern_code || pour?.pattern_code || "",
    pair_group_id: lot?.pair_group_id || pour?.pair_group_id || null,
    date: lot?.date || records.find((r) => r.stage !== "pour_estimate")?.date || "",
    records,
    totals,
    flags,
    wip,
    wip_stage: lastWip?.stage ?? null,
    fg_on_hand: fgMovements.reduce((s, f) => s + f.onHand, 0),
    fg_reserved: fgMovements.reduce((s, f) => s + f.reserved, 0),
    fg_available: fgMovements.reduce((s, f) => s + f.available, 0),
    fg_adjusted: complete ? fgMovements.reduce((s, f) => s + n0(f.adjusted), 0) : null,
    fg_accounting_complete: complete && (fg.length > 0 || dispTotal === 0),
    dispatched: complete && fg.length ? dispatchedFromFg : Math.max(dispatchedFromFg, dispTotal),
    stage: furthest,
  };
}

/** The read API's shape of a genealogy (docs/CONTRACTS.md). */
export const genealogyOut = (g: Genealogy) => ({
  lot_id: g.lot_id,
  part_no: g.part_no,
  heat_no: g.heat_no,
  pour_id: g.pour_id,
  pattern_code: g.pattern_code,
  stages: g.records.map((r) => ({ stage: r.stage, ref: r.ref, date: r.date, pieces_in: r.pieces_in, pieces_out: r.pieces_out })),
});

export type WipRow = { stage: Stage; part_no: string; pieces: number; lots: number; oldest_date: string; oldest_lot: string; age_days: number };
/** Pieces sitting at each stage per part (output not yet taken by the next stage, plus pieces being worked on). */
export function wipByStage(idx: Index, today: string): { rows: WipRow[]; total: number; lots: number } {
  const m = new Map<string, WipRow>();
  let total = 0;
  let lots = 0;
  for (const id of idx.lotIds.values()) {
    const g = genealogy(id, idx, today);
    if (g.wip > 0) lots++;
    for (const t of g.totals) {
      if (!WIP_STAGES.includes(t.stage)) continue;
      const pieces = t.waiting + t.in_process;
      if (pieces <= 0) continue;
      total += pieces;
      const kk = `${t.stage}|${key(g.part_no)}`;
      const row = m.get(kk) ?? { stage: t.stage, part_no: g.part_no || "(unknown part)", pieces: 0, lots: 0, oldest_date: "", oldest_lot: "", age_days: 0 };
      row.pieces += pieces;
      row.lots++;
      const since = t.last_date || g.date;
      if (since && (!row.oldest_date || since < row.oldest_date)) {
        row.oldest_date = since;
        row.oldest_lot = g.lot_id;
        row.age_days = Math.max(0, daysBetween(since, today));
      }
      m.set(kk, row);
    }
  }
  const rows = [...m.values()].sort((a, b) => WIP_STAGES.indexOf(a.stage) - WIP_STAGES.indexOf(b.stage) || a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
  return { rows, total, lots };
}

export type LotSummary = { lot_id: string; date: string; part_no: string; heat_no: string; pour_id: string; found: boolean; stage: Stage | null; recovered: number | null; wip: number; wip_stage: Stage | null; fg_available: number; dispatched: number; flags: string[]; matched?: string };
export function summary(g: Genealogy): LotSummary {
  const rec = g.records.find((r) => r.stage === "recovery");
  return { lot_id: g.lot_id, date: g.date, part_no: g.part_no, heat_no: g.heat_no, pour_id: g.pour_id, found: g.found, stage: g.stage, recovered: rec ? rec.pieces_out : null, wip: g.wip, wip_stage: g.wip_stage, fg_available: g.fg_available, dispatched: g.dispatched, flags: g.flags };
}

/**
 * Find lots by lot ID (or part of it), heat, pour ID, part, or any record ID along the way (fettling record,
 * treatment batch, inspection lot, machining job, FG lot, dispatch). A dispatch that doesn't name its FG lot is
 * traced back by part only, and says so.
 */
export function search(qIn: string, idx: Index, today: string): { lots: LotSummary[]; note: string | null } {
  const Q = key(qIn);
  if (!Q) return { lots: [], note: null };
  const hits = new Map<string, string>();
  const add = (lotId: string, why: string) => {
    const kk = key(lotId);
    if (kk && !hits.has(kk)) hits.set(kk, why);
  };
  for (const [kk, id] of idx.lotIds) if (kk === Q) add(id, "lot");
  for (const l of idx.s.lots ?? []) {
    if (key(l.heat_no) === Q) add(l.lot_id, `heat ${l.heat_no}`);
    if (key(l.pour_id) === Q) add(l.lot_id, `pour ${l.pour_id}`);
    if (key(l.part_no) === Q) add(l.lot_id, `part ${l.part_no}`);
  }
  // A heat whose pours Recovery hasn't turned into lots yet still finds the lots by pour ID.
  const pourIds = new Set((idx.s.pours ?? []).filter((p) => key(p.heat_no) === Q).map((p) => key(p.pour_id)));
  for (const l of idx.s.lots ?? []) if (pourIds.has(key(l.pour_id))) add(l.lot_id, `heat ${qIn.trim()}`);
  for (const f of idx.s.fettling ?? []) if (key(f.record_id) === Q || key(f.part_no) === Q) add(f.lot_id, key(f.record_id) === Q ? `fettling ${f.record_id}` : `part ${f.part_no}`);
  for (const b of idx.s.batches ?? []) if (key(b.batch_id) === Q) for (const l of b.lots ?? []) add(l.lot_id, `batch ${b.batch_id}`);
  for (const i of idx.s.inspections ?? []) if (key(i.inspection_id) === Q) add(i.lot_id, `inspection ${i.inspection_id}`);
  for (const j of idx.s.jobs ?? []) if (key(j.job_id) === Q) add(j.lot_id, `machining job ${j.job_id}`);
  const fgHit = idx.fgById.get(Q);
  if (fgHit) {
    const i = idx.inspById.get(key(fgHit.inspection_id));
    if (i) add(i.lot_id, `FG lot ${fgHit.fg_lot_id}`);
  }
  let note: string | null = null;
  const d = (idx.s.dispatches ?? []).find((x) => key(x.dispatch_id) === Q);
  if (d) {
    let linked = false;
    for (const [lk, ds] of idx.dispatches)
      if (ds.includes(d)) {
        add(idx.lotIds.get(lk) ?? lk, `dispatch ${d.dispatch_id}`);
        linked = true;
      }
    if (!linked) {
      // The dispatch doesn't say which FG lot it came from: offer the lots of that part that reached finished goods.
      for (const [lk, fgs] of idx.fg) if (fgs.some((f) => key(f.part_no) === key(d.part_no) && (hasFgMovements(f) ? n0(f.dispatched) > 0 : fgIn(f) > n0(f.pieces)))) add(idx.lotIds.get(lk) ?? lk, `part ${d.part_no} (dispatch ${d.dispatch_id}, matched by part only)`);
      note = `Dispatch ${d.dispatch_id} (${d.pieces} × ${d.part_no} on ${d.date}) doesn't name its FG lot, so these are candidate lots of the same part with recorded shipments or a legacy stock change; no shipment can be attributed by part alone.`;
    }
  }
  if (!hits.size && Q.length >= 3) for (const [kk, id] of idx.lotIds) if (kk.includes(Q)) add(id, "lot");
  const lots = [...hits.entries()].slice(0, 300).map(([kk, why]) => ({ ...summary(genealogy(idx.lotIds.get(kk) ?? kk, idx, today)), matched: why }));
  lots.sort((a, b) => b.date.localeCompare(a.date) || a.lot_id.localeCompare(b.lot_id));
  return { lots, note };
}

/** Dispatches of a part (for a lot whose dispatches don't name their FG lot). */
export const dispatchesOfPart = (part: string, s: Snapshot) => (s.dispatches ?? []).filter((d) => key(d.part_no) === key(part) && !d.fg_lot_id && !d.lot_id);

// ---- CSV ----
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
/** RFC 4180 CSV with a header row; cells that a spreadsheet would run as a formula are quoted with '. */
export function toCsv<T extends Record<string, unknown>>(rows: T[], cols: { key: string; label: string; value?: (r: T) => unknown }[]): string {
  const head = cols.map((c) => cell(c.label)).join(",");
  const body = rows.map((r) => cols.map((c) => cell(c.value ? c.value(r) : r[c.key])).join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

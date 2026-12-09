// Core Shop (Foundry OS app 07): core boxes, core batches (made / ok / rejected), core stock, issues to
// moulding and core readiness against the day's planned moulds.
// Shared by the server function and the app. No imports.
//
// Owns: core batch IDs (CB-YYYYMMDD-###). Reads parts from Product & Engineering (02), the approved plan from
// Production Planning (04) and layouts from Pattern & Tooling (03); every link is optional.
//
// Quantities: cores made, ok and rejected are this shop's own counts. Core stock = ok cores − cores issued
// − cores scrapped from stock, per part and core box; an issue can never take more than is in stock.
// Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "cores.view", label: "See core boxes, batches, stock and readiness", group: "Core shop" },
  { key: "cores.edit", label: "Record core batches, issue cores and type a plan", group: "Core shop" },
  { key: "cores.approve", label: "Manage core boxes, delete batches and issues", group: "Core shop" },
];

export const ROLES = [
  { key: "manager", name: "Core shop manager", permissions: ["cores.view", "cores.edit", "cores.approve", "admin.audit"] },
  { key: "user", name: "Core shop operator", permissions: ["cores.view", "cores.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["cores.view"] },
];

export const PROCESSES = ["CO2", "Shell", "Cold-box", "No-bake"] as const;
export type Process = (typeof PROCESSES)[number];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  shifts: "A, B, C",
  reject_reasons: "Broken, Under-cured, Sand drop, Dimension, Blow holes, Other",
  machines: "",
  /** Warn when a core box has used this share (%) of its life. */
  box_life_warn_pct: "90",
  /** "1": a core box's parts must exist in Product & Engineering (no typed parts). */
  require_part_link: "0",
};

export const LIMITS = { cores: 100_000, coresPerBox: 200, coresPerPiece: 50, weightKg: 2000, boxLife: 10_000_000, curingMin: 10_080, rangeDays: 366, readDays: 92 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Codes (core box, part, pattern): letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code"): string {
  const s = str(v, 40).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export const codeKey = (s: string) => String(s ?? "").trim().toUpperCase();

/** A whole number within limits; null when optional and empty. */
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
/** A number (decimals allowed) within limits; null when optional and empty. */
export function cleanNum(v: unknown, label: string, min: number, max: number, optional = false): number | null {
  if (blank(v)) {
    if (optional) return null;
    throw bad(`${label} is required.`);
  }
  const n = Number(String(v).trim());
  if (!Number.isFinite(n)) throw bad(`${label} must be a number.`);
  if (n < min || n > max) throw bad(`${label} must be from ${min} to ${max}.`);
  return n;
}

// ---- core box master ----
/** A part a core box serves, and how many of its cores go into one casting of that part. */
export type BoxPart = { part_no: string; cores_per_piece: number };
export interface CoreBoxInput {
  code: string;
  description: string;
  rev: string;
  parts: BoxPart[];
  /** Cores made by one shot / fill of the box. */
  cores_per_box: number;
  core_weight_kg: number | null;
  process: Process;
  /** Shots the box is good for; null when not tracked. */
  box_life: number | null;
  /** Shots made before the box came into this app. */
  shots_before: number;
  status: "active" | "retired";
  notes: string;
}

export function cleanBoxParts(v: unknown): BoxPart[] {
  const out: BoxPart[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, 20)) {
    const raw = str((x as BoxPart)?.part_no, 60);
    if (!raw) continue;
    const part_no = cleanCode(raw, "Part number");
    const k = codeKey(part_no);
    if (seen.has(k)) throw bad(`${part_no} is listed twice.`);
    seen.add(k);
    const cores_per_piece = cleanInt((x as BoxPart)?.cores_per_piece ?? 1, `Cores per casting for ${part_no}`, 1, LIMITS.coresPerPiece) as number;
    out.push({ part_no, cores_per_piece });
  }
  return out;
}

export function cleanCoreBox(v: Record<string, unknown>): CoreBoxInput {
  const code = cleanCode(v.code, "Core box code");
  const parts = cleanBoxParts(v.parts);
  if (!parts.length) throw bad("Add at least one part this core box makes cores for.");
  const process = str(v.process, 20) as Process;
  if (!PROCESSES.includes(process)) throw bad(`Process must be one of: ${PROCESSES.join(", ")}.`);
  const status = v.status === "retired" ? "retired" : "active";
  return {
    code,
    description: str(v.description, 200),
    rev: str(v.rev, 10),
    parts,
    cores_per_box: cleanInt(v.cores_per_box, "Cores per box (per shot)", 1, LIMITS.coresPerBox) as number,
    core_weight_kg: cleanNum(v.core_weight_kg, "Core weight (kg)", 0.001, LIMITS.weightKg, true),
    process,
    box_life: cleanInt(v.box_life, "Box life (shots)", 1, LIMITS.boxLife, true),
    shots_before: cleanInt(v.shots_before, "Shots made before", 0, LIMITS.boxLife, true) ?? 0,
    status,
    notes: str(v.notes, 1000),
  };
}

/** Box life used: shots = shots before + ⌈cores made ÷ cores per box⌉. */
export function boxLife(coresMade: number, coresPerBox: number, shotsBefore: number, life: number | null, warnPct = 90) {
  const shots = Math.max(0, Math.trunc(shotsBefore || 0)) + Math.ceil(Math.max(0, coresMade) / Math.max(1, coresPerBox));
  if (!life) return { shots, left: null as number | null, used_pct: null as number | null, state: "untracked" as const };
  const used_pct = Math.round((shots / life) * 1000) / 10;
  const state = shots >= life ? ("worn" as const) : used_pct >= warnPct ? ("near" as const) : ("ok" as const);
  return { shots, left: Math.max(0, life - shots), used_pct, state };
}

// ---- core batches ----
export type RejectLine = { reason: string; qty: number };
export interface BatchInput {
  shift: string;
  made: number;
  ok: number;
  rejected: number;
  rejects: RejectLine[];
  sand_ref: string;
  operator: string;
  machine: string;
  curing_min: number | null;
  notes: string;
}

/**
 * Check a core batch. ok + rejected can't be more than made; the difference is cores still waiting for
 * inspection. When cores are rejected the reasons must add up to the rejected count.
 */
export function cleanBatch(v: Record<string, unknown>, opts: { shifts?: string[]; reasons?: string[]; machines?: string[] } = {}): BatchInput {
  const made = cleanInt(v.made, "Cores made", 1, LIMITS.cores) as number;
  const ok = cleanInt(v.ok, "OK cores", 0, LIMITS.cores) as number;
  const rejects: RejectLine[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v.rejects) ? v.rejects : []).slice(0, 20)) {
    const reason = str((x as RejectLine)?.reason, 60);
    const qtyRaw = (x as RejectLine)?.qty;
    if (!reason && blank(qtyRaw)) continue;
    if (!reason) throw bad("Pick a reason for each rejected line.");
    if (opts.reasons?.length && !opts.reasons.includes(reason)) throw bad(`Reject reason must be one of: ${opts.reasons.join(", ")}.`);
    if (seen.has(reason)) throw bad(`${reason} is listed twice. Put all of it on one line.`);
    seen.add(reason);
    const qty = cleanInt(qtyRaw, `Rejected (${reason})`, 1, LIMITS.cores) as number;
    rejects.push({ reason, qty });
  }
  const byReasons = rejects.reduce((s, r) => s + r.qty, 0);
  const rejected = blank(v.rejected) ? byReasons : (cleanInt(v.rejected, "Rejected cores", 0, LIMITS.cores) as number);
  if (rejected > 0 && byReasons !== rejected) throw bad(`The reject reasons add up to ${byReasons}, but ${rejected} cores are rejected.`);
  if (ok + rejected > made) throw bad(`OK (${ok}) + rejected (${rejected}) is more than the ${made} cores made.`);
  const shift = str(v.shift, 20);
  if (opts.shifts?.length && !opts.shifts.includes(shift)) throw bad(`Shift must be one of: ${opts.shifts.join(", ")}.`);
  const machine = str(v.machine, 40);
  if (machine && opts.machines?.length && !opts.machines.includes(machine)) throw bad(`Machine must be one of: ${opts.machines.join(", ")}.`);
  return {
    shift,
    made,
    ok,
    rejected,
    rejects,
    sand_ref: str(v.sand_ref, 60),
    operator: str(v.operator, 80),
    machine,
    curing_min: cleanInt(v.curing_min, "Curing time (minutes)", 0, LIMITS.curingMin, true),
    notes: str(v.notes, 1000),
  };
}
/** Cores made but not yet passed or rejected. */
export const awaiting = (b: { made: number; ok: number; rejected: number }) => Math.max(0, b.made - b.ok - b.rejected);

function nextId(prefix: string, date: string, existing: string[]) {
  const p = `${prefix}-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(p)) continue;
    const n = Number(id.slice(p.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return p + String(max + 1).padStart(3, "0");
}
/** Next core batch ID for a production date: CB-YYYYMMDD-001, -002 … */
export const nextBatchId = (date: string, existing: string[]) => nextId("CB", date, existing);

// ---- stock ----
export const stockKey = (partNo: string, box: string) => `${codeKey(partNo)}|${codeKey(box)}`;
export type StockRow = { part_no: string; core_box: string; ok: number; issued: number; scrapped: number; available: number };

/** Core stock per part and core box: ok cores − issued to moulding − scrapped from stock. */
export function stockOf(
  batches: { part_no: string; core_box: string; ok: number }[],
  moves: { part_no: string; core_box: string; qty: number; kind: string }[],
): StockRow[] {
  const m = new Map<string, StockRow>();
  const get = (part_no: string, core_box: string) => {
    const k = stockKey(part_no, core_box);
    let r = m.get(k);
    if (!r) m.set(k, (r = { part_no, core_box, ok: 0, issued: 0, scrapped: 0, available: 0 }));
    return r;
  };
  for (const b of batches) get(b.part_no, b.core_box).ok += Math.max(0, Number(b.ok) || 0);
  for (const x of moves) {
    const r = get(x.part_no, x.core_box);
    const q = Math.max(0, Number(x.qty) || 0);
    if (x.kind === "scrap") r.scrapped += q;
    else r.issued += q;
  }
  return [...m.values()]
    .map((r) => ({ ...r, available: r.ok - r.issued - r.scrapped }))
    .sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }) || a.core_box.localeCompare(b.core_box, undefined, { numeric: true }));
}

// ---- readiness ----
export type PlanLine = { part_no: string; pattern_code?: string | null; planned_moulds: number; planned_pieces?: number | null };
export type Layout = { pattern_code: string; layout: { part_no: string; cavities: number }[] };
export type PartNeed = { part_no: string; moulds: number; pieces: number; patterns: string[]; from_layout: boolean };

/**
 * Planned castings per part. Lines on a pattern whose layout is known: the pattern's moulds are the largest
 * line on it (lines on a pair pattern describe the same moulds), and every part of the layout gets
 * moulds × its cavities. Otherwise a line's planned pieces count for its own part (moulds × 1 when unknown).
 */
export function partNeeds(lines: PlanLine[], layouts: Layout[]): PartNeed[] {
  const lay = new Map(layouts.map((l) => [codeKey(l.pattern_code), l]));
  const out = new Map<string, PartNeed>();
  const add = (part_no: string, moulds: number, pieces: number, pattern: string | null, fromLayout: boolean) => {
    const k = codeKey(part_no);
    const r = out.get(k) ?? { part_no, moulds: 0, pieces: 0, patterns: [], from_layout: true };
    r.moulds += moulds;
    r.pieces += pieces;
    if (pattern && !r.patterns.includes(pattern)) r.patterns.push(pattern);
    r.from_layout = r.from_layout && fromLayout;
    out.set(k, r);
  };
  const byPattern = new Map<string, { code: string; moulds: number }>();
  for (const l of lines) {
    const moulds = Math.max(0, Math.trunc(Number(l.planned_moulds) || 0));
    const pc = String(l.pattern_code ?? "").trim();
    const known = pc ? lay.get(codeKey(pc)) : undefined;
    if (known && known.layout.length) {
      const g = byPattern.get(codeKey(pc)) ?? { code: known.pattern_code, moulds: 0 };
      g.moulds = Math.max(g.moulds, moulds);
      byPattern.set(codeKey(pc), g);
    } else {
      const pieces = l.planned_pieces === null || l.planned_pieces === undefined || !Number.isFinite(Number(l.planned_pieces)) ? moulds : Math.max(0, Math.trunc(Number(l.planned_pieces)));
      add(l.part_no, moulds, pieces, pc || null, false);
    }
  }
  for (const [k, g] of byPattern) for (const c of lay.get(k)!.layout) add(c.part_no, g.moulds, g.moulds * Math.max(0, Number(c.cavities) || 0), g.code, true);
  return [...out.values()].sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
}

export type ReadyRow = { part_no: string; core_box: string | null; moulds: number; pieces: number; cores_per_piece: number | null; needed: number | null; available: number | null; short: number | null; state: "ready" | "short" | "no_box" };

/** Cores needed (planned castings × cores per casting) against cores available, per part and core box. */
export function readiness(needs: PartNeed[], boxes: { code: string; status: string; parts: BoxPart[] }[], stock: StockRow[]): ReadyRow[] {
  const st = new Map(stock.map((s) => [stockKey(s.part_no, s.core_box), s.available]));
  const rows: ReadyRow[] = [];
  for (const n of needs) {
    const serving = boxes.filter((b) => b.status !== "retired" && b.parts.some((p) => codeKey(p.part_no) === codeKey(n.part_no)));
    if (!serving.length) {
      rows.push({ part_no: n.part_no, core_box: null, moulds: n.moulds, pieces: n.pieces, cores_per_piece: null, needed: null, available: null, short: null, state: "no_box" });
      continue;
    }
    for (const b of serving) {
      const cpp = b.parts.find((p) => codeKey(p.part_no) === codeKey(n.part_no))!.cores_per_piece;
      const needed = n.pieces * cpp;
      const available = Math.max(0, st.get(stockKey(n.part_no, b.code)) ?? 0);
      const short = Math.max(0, needed - available);
      rows.push({ part_no: n.part_no, core_box: b.code, moulds: n.moulds, pieces: n.pieces, cores_per_piece: cpp, needed, available, short, state: short > 0 ? "short" : "ready" });
    }
  }
  return rows;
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

/** Settings → numbers, falling back to the defaults (07:00 day start, India time). */
export function dayConfig(settings: Record<string, string | undefined>) {
  const h = Number(settings.day_start_hour);
  const tz = Number(settings.tz);
  return { startHour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 7, tz: Number.isInteger(tz) && tz >= -720 && tz <= 840 ? tz : 330 };
}
/**
 * The production date an instant belongs to. With a 07:00 start in India (tz 330), 06:59 on 10 Dec is still
 * the 9 Dec production day and 07:00 starts 10 Dec.
 */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}

/** A from/to range: to defaults to today, from to to; at most maxDays days. */
export function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number = LIMITS.rangeDays) {
  const to = blank(toIn) ? today : cleanDate(toIn, "To");
  const from = blank(fromIn) ? to : cleanDate(fromIn, "From");
  if (from > to) throw bad("From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw bad(`Pick at most ${maxDays} days.`);
  return { from, to };
}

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

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);

// Heat Treatment (Foundry OS app 13): treatment batches. One or more casting lots (each with a number of pieces)
// are loaded into a treatment furnace on a cycle recipe; the batch is then completed as done or failed with the
// actual temperature, times and operator. Shared by the server function and the app. No imports.
//
// Owns: Treatment Batch ID (TB-YYYYMMDD-###). Reads casting lots from Shakeout & Recovery (11), cleaned pieces
// from Fettling (12) and part routes from Product & Engineering (02); every link is optional.
//
// Quantities: pieces available to treat = cleaned pieces (when the lot has been fettled) or recovered pieces,
// less pieces already in other loaded or done batches. A failed batch gives its pieces back for re-treatment.
// Heat-treated pieces are the pieces of done batches only. Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "treatment.view", label: "See treatment batches and records", group: "Heat treatment" },
  { key: "treatment.edit", label: "Load, edit and complete treatment batches", group: "Heat treatment" },
  { key: "treatment.approve", label: "Reopen completed batches and delete batches", group: "Heat treatment" },
];

export const ROLES = [
  { key: "manager", name: "Heat treatment manager", permissions: ["treatment.view", "treatment.edit", "treatment.approve", "admin.audit"] },
  { key: "user", name: "Furnace operator", permissions: ["treatment.view", "treatment.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["treatment.view"] },
];

export const PROCESSES = ["annealing", "normalising", "hardening", "tempering", "solution"] as const;
export type Process = (typeof PROCESSES)[number];
export const PROCESS_LABEL: Record<Process, string> = { annealing: "Annealing", normalising: "Normalising", hardening: "Hardening", tempering: "Tempering", solution: "Solution treatment" };

export type Cycle = { name: string; process: Process; temp_c: number; soak_min: number; cooling: string };

export const DEFAULT_CYCLES: Cycle[] = [
  { name: "ANN-900", process: "annealing", temp_c: 900, soak_min: 120, cooling: "Furnace cool" },
  { name: "NORM-880", process: "normalising", temp_c: 880, soak_min: 90, cooling: "Air cool" },
  { name: "HARD-850", process: "hardening", temp_c: 850, soak_min: 60, cooling: "Oil quench" },
  { name: "TEMP-550", process: "tempering", temp_c: 550, soak_min: 120, cooling: "Air cool" },
  { name: "SOL-1050", process: "solution", temp_c: 1050, soak_min: 60, cooling: "Water quench" },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** Treatment furnaces, separated by commas. */
  furnaces: "HT-1, HT-2",
  /** Cycle recipes (JSON list of {name, process, temp_c, soak_min, cooling}). */
  cycles: JSON.stringify(DEFAULT_CYCLES),
  /** How many days of casting lots the load form offers (1–92). */
  lot_days: "30",
  /** "1": lots must come from Shakeout & Recovery (no typed lots). */
  require_lot_link: "0",
};

export const LIMITS = { pieces: 100_000, weightKg: 100_000, tempMin: 100, tempMax: 1300, soakMax: 2880, lotsPerBatch: 50, rangeDays: 92 };
export const STATUSES = ["loaded", "done", "failed"] as const;
export type Status = (typeof STATUSES)[number];

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Lot IDs, part numbers, furnace and cycle names: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code", max = 60): string {
  const s = str(v, max).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
/** Identifiers are matched case-insensitively after trimming. */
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

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);

// ---- cycle recipes ----
/** Check the cycle recipe table (Settings). Names are unique (case-insensitive). */
export function cleanCycles(v: unknown): Cycle[] {
  let list: unknown = v;
  if (typeof v === "string") {
    try {
      list = JSON.parse(v);
    } catch {
      throw bad("The cycle recipes aren't a valid list.");
    }
  }
  if (!Array.isArray(list)) throw bad("The cycle recipes aren't a valid list.");
  const out: Cycle[] = [];
  const seen = new Set<string>();
  for (const x of list.slice(0, 100) as Record<string, unknown>[]) {
    if (blank(x?.name)) continue;
    const name = cleanCode(x.name, "Cycle name", 40);
    const k = codeKey(name);
    if (seen.has(k)) throw bad(`Cycle ${name} is listed twice.`);
    seen.add(k);
    const process = String(x.process ?? "") as Process;
    if (!PROCESSES.includes(process)) throw bad(`Cycle ${name}: the process must be one of ${PROCESSES.join(", ")}.`);
    const temp_c = cleanInt(x.temp_c, `Cycle ${name}: temperature °C`, LIMITS.tempMin, LIMITS.tempMax) as number;
    const soak_min = cleanInt(x.soak_min, `Cycle ${name}: soak minutes`, 1, LIMITS.soakMax) as number;
    const cooling = str(x.cooling, 40);
    if (!cooling) throw bad(`Cycle ${name}: say how it is cooled.`);
    out.push({ name, process, temp_c, soak_min, cooling });
  }
  if (!out.length) throw bad("Keep at least one cycle recipe.");
  return out;
}
/** The cycles in Settings; the defaults when the setting can't be read. */
export function cyclesOf(settings: Record<string, string | undefined>): Cycle[] {
  try {
    return cleanCycles(settings.cycles ?? "");
  } catch {
    return DEFAULT_CYCLES;
  }
}

// ---- dates and the production day (same helpers as Pouring) ----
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
/** The production date an instant belongs to (06:59 on 10 Dec is still 9 Dec with a 07:00 start). */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}
const LOCAL_RE = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})$/;
/** Plant local time "YYYY-MM-DDTHH:mm" → UTC ISO. */
export function localToIso(local: string, tzMinutes = 330): string | null {
  const m = LOCAL_RE.exec(String(local ?? "").trim());
  if (!m || !isDate(m[1])) return null;
  const h = Number(m[2]);
  const mi = Number(m[3]);
  if (h > 23 || mi > 59) return null;
  return new Date(Date.parse(m[1] + "T00:00:00Z") + (h * 60 + mi - tzMinutes) * 60_000).toISOString();
}
/** UTC ISO → plant local "YYYY-MM-DDTHH:mm" (for inputs and display). */
export function isoToLocal(iso: string | null | undefined, tzMinutes = 330): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t + tzMinutes * 60_000).toISOString().slice(0, 16);
}
/** A range of production dates: default today only, at most `max` days. */
export function cleanRange(fromIn: unknown, toIn: unknown, today: string, max = LIMITS.rangeDays) {
  const to = blank(toIn) ? today : cleanDate(toIn, "To");
  const from = blank(fromIn) ? to : cleanDate(fromIn, "From");
  if (from > to) throw bad("From must be on or before To.");
  if (daysBetween(from, to) >= max) throw bad(`Pick at most ${max} days.`);
  return { from, to };
}

/** Next ID for a production date: <prefix>-YYYYMMDD-001, -002 … */
export function nextId(prefix: string, date: string, existing: string[]): string {
  const p = `${prefix}-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(p)) continue;
    const n = Number(id.slice(p.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return p + String(max + 1).padStart(3, "0");
}
export const nextBatchId = (date: string, existing: string[]) => nextId("TB", date, existing);

// ---- does a part need heat treatment? ----
export type Need = "required" | "not_required" | "unknown";
/** From the part's route in Product & Engineering: "unknown" when the part (or the link) isn't there. */
/**
 * The operation names of a part's route. Product & Engineering sends steps as {op, outsourced, note} (op is a key
 * such as "heat_treatment"); plain names ("Heat treatment") are read too.
 */
export function routeOps(route: unknown): string[] | null {
  if (!Array.isArray(route)) return null;
  return route.map((s) => (s && typeof s === "object" ? String((s as { op?: unknown; label?: unknown }).op ?? (s as { label?: unknown }).label ?? "") : String(s ?? "")));
}
export function treatmentNeed(route: unknown): Need {
  const ops = routeOps(route);
  if (!ops) return "unknown";
  return ops.some((op) => /heat[\s_-]*treat/i.test(op)) ? "required" : "not_required";
}
/** True when the route lists fettling (or cleaning / shot blasting) before treatment. */
export const routeHasFettling = (route: unknown) => !!routeOps(route)?.some((op) => /fettl|shot[\s_-]*blast|clean/i.test(op));

// ---- pieces available for a lot ----
export type LotSource = {
  /** Recovered pieces from Shakeout & Recovery. */
  recovered: number;
  /** Cleaned pieces from Fettling; null when Fettling isn't connected. */
  cleaned: number | null;
  /** True when Fettling has records for the lot (cleaned or rejected pieces). */
  fettled: boolean;
};
/** The pieces that came in for treatment: cleaned pieces when the lot has been fettled, otherwise recovered. */
export function sourcePieces(s: LotSource): { pieces: number; stage: "fettling" | "recovery" } {
  if (s.fettled && s.cleaned !== null) return { pieces: Math.max(0, Math.trunc(s.cleaned)), stage: "fettling" };
  return { pieces: Math.max(0, Math.trunc(s.recovered)), stage: "recovery" };
}

export type LoadLine = { batch_id: string; lot_key: string; pieces: number; status: Status };
/** Pieces of a lot already in loaded or done batches (failed batches give theirs back), except one batch. */
export function piecesTaken(lines: LoadLine[], lotKey: string, exceptBatch?: string): number {
  return lines.filter((l) => l.lot_key === lotKey && l.batch_id !== exceptBatch && (l.status === "loaded" || l.status === "done")).reduce((s, l) => s + (Number(l.pieces) || 0), 0);
}
/** Pieces still free to load: never below zero. */
export const piecesAvailable = (source: number, taken: number) => Math.max(0, source - taken);

/** Pieces actually heat-treated by a batch: all its pieces when done, none otherwise. */
export const treatedPieces = (status: Status, lots: { pieces: number }[]) => (status === "done" ? lots.reduce((s, l) => s + (Number(l.pieces) || 0), 0) : 0);

// ---- a batch ----
export type LotInput = { lot_id: string; part_no: string; pieces: number; weight_kg: number | null };
/** Check the lots of a batch: at least one, a lot only once, pieces ≥ 1. Part numbers are kept as typed. */
export function cleanLots(v: unknown): LotInput[] {
  const out: LotInput[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, LIMITS.lotsPerBatch + 1) as Record<string, unknown>[]) {
    if (blank(x?.lot_id)) continue;
    const lot_id = cleanCode(x.lot_id, "Lot ID", 40);
    const k = codeKey(lot_id);
    if (seen.has(k)) throw bad(`Lot ${lot_id} is listed twice. Put all its pieces on one line.`);
    seen.add(k);
    const part_no = blank(x.part_no) ? "" : cleanCode(x.part_no, `Part number of lot ${lot_id}`);
    const pieces = cleanInt(x.pieces, `Pieces of lot ${lot_id}`, 1, LIMITS.pieces) as number;
    const weight_kg = cleanInt(x.weight_kg, `Weight of lot ${lot_id} (kg)`, 0, LIMITS.weightKg, true);
    out.push({ lot_id, part_no, pieces, weight_kg });
  }
  if (!out.length) throw bad("Add at least one casting lot.");
  if (out.length > LIMITS.lotsPerBatch) throw bad(`A batch can hold at most ${LIMITS.lotsPerBatch} lots.`);
  return out;
}

export type Completion = {
  status: "done" | "failed";
  actual_temp_c: number | null;
  actual_soak_min: number | null;
  cooling_actual: string;
  start_at: string;
  end_at: string;
  operator: string;
  note: string;
};
/** Completing a batch: the result, the actual temperature, start and end times and the operator. Failed needs a reason. */
export function cleanCompletion(v: Record<string, unknown>, tz = 330): Completion {
  const status = String(v.status ?? "");
  if (status !== "done" && status !== "failed") throw bad("Say whether the batch is done or failed.");
  const time = (x: unknown, label: string) => {
    if (blank(x)) throw bad(`${label} is required.`);
    const iso = localToIso(String(x), tz);
    if (!iso) throw bad(`${label} must be a date and time.`);
    return iso;
  };
  const start_at = time(v.start, "Start time");
  const end_at = time(v.end, "End time");
  if (end_at < start_at) throw bad("The end time can't be before the start time.");
  const actual_temp_c = cleanInt(v.actual_temp_c, "Actual temperature °C", LIMITS.tempMin, LIMITS.tempMax, status === "failed");
  const actual_soak_min = cleanInt(v.actual_soak_min, "Actual soak minutes", 0, LIMITS.soakMax, true);
  const operator = str(v.operator, 80);
  if (!operator) throw bad("Operator is required.");
  const note = str(v.note, 1000);
  if (status === "failed" && !note) throw bad("Say why the batch failed.");
  return { status, actual_temp_c, actual_soak_min, cooling_actual: str(v.cooling_actual, 40), start_at, end_at, operator, note };
}

/** How far the actual temperature was from the cycle's set temperature (°C), or null. */
export const tempDeviation = (set: number | null, actual: number | null) => (set === null || actual === null ? null : actual - set);

// ---- totals ----
/** Heat-treated pieces per part (done batches only). Part numbers are grouped, never added. */
export function treatedByPart(batches: { status: Status; lots: { part_no: string; pieces: number }[] }[]): { part_no: string; pieces: number; batches: number }[] {
  const m = new Map<string, { part_no: string; pieces: number; batches: number }>();
  for (const b of batches) {
    if (b.status !== "done") continue;
    const seen = new Set<string>();
    for (const l of b.lots) {
      const k = codeKey(l.part_no || "—");
      const t = m.get(k) ?? { part_no: l.part_no || "—", pieces: 0, batches: 0 };
      t.pieces += Number(l.pieces) || 0;
      if (!seen.has(k)) t.batches += 1;
      seen.add(k);
      m.set(k, t);
    }
  }
  return [...m.values()].sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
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

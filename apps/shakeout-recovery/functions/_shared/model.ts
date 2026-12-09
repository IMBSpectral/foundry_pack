// Shakeout & Recovery (Foundry OS app 11): the shakeout schedule, Casting Lots made from pour records, the pieces
// actually recovered and rejected at shakeout, sand recovered, and estimated against actual reconciliation.
// Shared by the server function and the app. No imports.
//
// Owns: Casting Lot ID (CL-YYYYMMDD-###). Reads pour records from Pouring (10, read "pours"); the link is optional.
// Without it, people type the pour, heat, pattern, part and estimate, and the lot is marked "typed".
//
// Quantities are stage-specific: estimated pieces (from Pouring, always an estimate), recovered pieces (counted good
// castings at shakeout) and rejected pieces (visible defects or damage). Part numbers are never summed.

export const PERMS = [
  { key: "lots.view", label: "See the shakeout schedule, casting lots and reconciliation", group: "Shakeout" },
  { key: "lots.edit", label: "Record shakeouts and edit open casting lots", group: "Shakeout" },
  { key: "lots.approve", label: "Allow counts above moulds × cavities, close and reopen lots", group: "Shakeout" },
];

export const ROLES = [
  { key: "manager", name: "Shakeout manager", permissions: ["lots.view", "lots.edit", "lots.approve", "admin.audit"] },
  { key: "user", name: "Shakeout operator", permissions: ["lots.view", "lots.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["lots.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** Hours a poured mould cools before it can be shaken out. */
  cooling_hours: "4",
  /** Lots recovering less than this percentage of the estimate are flagged. */
  recovery_alert_pct: "90",
  /** Production days of pours the shakeout schedule looks back over. */
  schedule_days: "3",
  reject_reasons: "Broken, Cold shut, Misrun, Sand inclusion, Shrinkage, Other",
  /** "1": lots must come from a pour record in Pouring (no typed lots). */
  require_pour_link: "0",
};

export const LIMITS = { pieces: 100_000, moulds: 2000, sandKg: 1_000_000, rangeDays: 366, readDays: 92, coolingHours: 240, scheduleDays: 14 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Pour IDs, heat numbers, pattern codes and part numbers: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code", max = 60): string {
  const s = str(v, max).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
/** Part numbers, pour IDs and lot IDs are matched case-insensitively after trimming. */
export const codeKey = (s: string) => String(s ?? "").trim().toUpperCase();
/** One lot per part line of a pour. */
export const lotKey = (pourId: string, partNo: string) => `${codeKey(pourId)}|${codeKey(partNo)}`;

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
/** When a production day starts and ends (end exclusive), as UTC ISO times. */
export function productionDayBounds(date: string, tzMinutes = 330, startHour = 7) {
  const start = Date.parse(date + "T00:00:00Z") + startHour * 3_600_000 - tzMinutes * 60_000;
  return { start: new Date(start).toISOString(), end: new Date(start + 86_400_000).toISOString() };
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

/** The production date in a Pour Record ID (PR-YYYYMMDD-###), or null. */
export function pourDate(pourId: string): string | null {
  const m = /^PR-(\d{4})(\d{2})(\d{2})-\d+$/i.exec(String(pourId ?? "").trim());
  if (!m) return null;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  return isDate(d) ? d : null;
}

/**
 * When a pour can be shaken out at the earliest. Pouring doesn't share the time of each pour, so cooling is
 * counted from the start of the pour's production day: the real due time can be later.
 */
export function earliestDue(pourDateStr: string, coolingHours: number, tzMinutes = 330, startHour = 7): string {
  const { start } = productionDayBounds(pourDateStr, tzMinutes, startHour);
  return new Date(Date.parse(start) + Math.max(0, coolingHours) * 3_600_000).toISOString();
}

// ---- casting lot IDs ----
/** Next ID of the form <PREFIX>-YYYYMMDD-### for a production date. */
export function nextDailyId(prefix: string, date: string, existing: string[]): string {
  const p = `${prefix}-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(p)) continue;
    const n = Number(id.slice(p.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return p + String(max + 1).padStart(3, "0");
}
export const nextLotId = (date: string, existing: string[]) => nextDailyId("CL", date, existing);

// ---- counts at shakeout ----
export type Reject = { reason: string; pieces: number };

/** Rejected pieces by reason. One line per reason; pieces 1+; the reason must be in the list (or kept from before). */
export function cleanRejects(v: unknown, reasons: string[], keep: string[] = []): Reject[] {
  const m = new Map<string, Reject>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, 30)) {
    const reason = str((x as Reject)?.reason, 60);
    const raw = (x as Reject)?.pieces;
    if (!reason && blank(raw)) continue;
    if (!reason) throw bad("Pick a reason for each line of rejected pieces.");
    if (reasons.length && !reasons.includes(reason) && !keep.includes(reason)) throw bad(`Reject reason must be one of: ${reasons.join(", ")}.`);
    const pieces = cleanInt(raw, `Rejected pieces (${reason})`, 1, LIMITS.pieces) as number;
    const ex = m.get(reason);
    if (ex) ex.pieces += pieces;
    else m.set(reason, { reason, pieces });
  }
  return [...m.values()];
}
export const rejectTotal = (r: Reject[]) => r.reduce((s, x) => s + x.pieces, 0);

/**
 * Pieces found at shakeout (recovered + rejected) can't be more than the moulds poured × cavities, unless
 * someone allowed to approve says why. Returns the number over the limit (0 when within it).
 */
export function overCap(recovered: number, rejected: number, cap: number | null): number {
  if (cap === null || cap === undefined || !Number.isFinite(cap)) return 0;
  return Math.max(0, recovered + rejected - cap);
}

/** Recovered as a percentage of the estimate, 1 decimal; null when there's no estimate. */
export function recoveryPct(recovered: number, estimated: number): number | null {
  if (!estimated || estimated <= 0) return null;
  return Math.round((recovered / estimated) * 1000) / 10;
}

// ---- reconciliation ----
export type LotLike = { lot_id: string; date: string; part_no: string; estimated_pieces: number; recovered_pieces: number; rejected_pieces: number; rejects?: Reject[] };
export type ReconRow = { key: string; lots: number; estimated: number; recovered: number; rejected: number; unaccounted: number; pct: number | null; low: boolean };

/** Estimated against actual, grouped by a key (part, day, lot). unaccounted = estimate − recovered − rejected (never below 0). */
export function summarise(lots: LotLike[], keyOf: (l: LotLike) => string, alertPct: number, display?: (l: LotLike) => string): ReconRow[] {
  const m = new Map<string, ReconRow>();
  for (const l of lots) {
    const k = keyOf(l);
    const r = m.get(k) ?? { key: display ? display(l) : k, lots: 0, estimated: 0, recovered: 0, rejected: 0, unaccounted: 0, pct: null, low: false };
    r.lots += 1;
    r.estimated += l.estimated_pieces;
    r.recovered += l.recovered_pieces;
    r.rejected += l.rejected_pieces;
    r.unaccounted += Math.max(0, l.estimated_pieces - l.recovered_pieces - l.rejected_pieces);
    m.set(k, r);
  }
  return [...m.values()]
    .map((r) => {
      const pct = recoveryPct(r.recovered, r.estimated);
      return { ...r, pct, low: pct !== null && pct < alertPct };
    })
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}
export const byPart = (lots: LotLike[], alertPct: number) => summarise(lots, (l) => codeKey(l.part_no), alertPct, (l) => l.part_no);
export const byDay = (lots: LotLike[], alertPct: number) => summarise(lots, (l) => l.date, alertPct);
export const byLot = (lots: LotLike[], alertPct: number) => summarise(lots, (l) => l.lot_id, alertPct);

export const NOT_FOUND = "Not found at shakeout";
/** Pieces lost against the estimate, by reject reason, plus pieces of the estimate not found at all. */
export function lossByReason(lots: LotLike[]): Reject[] {
  const m = new Map<string, number>();
  for (const l of lots) {
    for (const r of l.rejects ?? []) m.set(r.reason, (m.get(r.reason) ?? 0) + r.pieces);
    const listed = rejectTotal(l.rejects ?? []);
    if (l.rejected_pieces > listed) m.set("Other", (m.get("Other") ?? 0) + l.rejected_pieces - listed);
    const missing = Math.max(0, l.estimated_pieces - l.recovered_pieces - l.rejected_pieces);
    if (missing) m.set(NOT_FOUND, (m.get(NOT_FOUND) ?? 0) + missing);
  }
  return [...m.entries()].map(([reason, pieces]) => ({ reason, pieces })).filter((r) => r.pieces > 0).sort((a, b) => b.pieces - a.pieces);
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

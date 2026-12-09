// Fettling & Shot Blasting (Foundry OS app 12): work recorded against Casting Lots from Shakeout & Recovery (11):
// pieces taken in, operations done (cut-off, grinding, shot blasting, chipping…), shot-blast machine and cycle, and
// the cleaned and rejected pieces that come out. Shared by the server function and the app. No imports.
//
// Owns: Fettling record ID (FT-YYYYMMDD-###). Reads casting lots from Recovery (read "casting_lots" and
// "casting_lot"); the link is optional. Without it, people type the lot, part and pieces in ("typed").
//
// Quantity rules: pieces in ≤ the lot's pieces still available (recovered, less pieces already taken by earlier
// fettling records); cleaned + rejected ≤ pieces in. Part numbers are never summed.

export const PERMS = [
  { key: "fettling.view", label: "See fettling records and lots waiting", group: "Fettling" },
  { key: "fettling.edit", label: "Record and edit today's fettling work", group: "Fettling" },
  { key: "fettling.approve", label: "Change or delete fettling records of earlier days", group: "Fettling" },
];

export const ROLES = [
  { key: "manager", name: "Fettling manager", permissions: ["fettling.view", "fettling.edit", "fettling.approve", "admin.audit"] },
  { key: "user", name: "Fettling operator", permissions: ["fettling.view", "fettling.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["fettling.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  operations: "Cut-off, Grinding, Shot blasting, Chipping",
  shot_machines: "SB-1, SB-2",
  reject_reasons: "Crack, Grinding damage, Surface defect, Broken, Other",
  /** Production days of casting lots the waiting list looks back over (1–92). */
  queue_days: "30",
  /** "1": records must be against a casting lot from Recovery (no typed lots). */
  require_lot_link: "0",
};

export const LIMITS = { pieces: 100_000, rangeDays: 366, readDays: 92, queueDays: 92 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Lot IDs and part numbers: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code", max = 60): string {
  const s = str(v, max).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
/** Part numbers and lot IDs are matched case-insensitively after trimming. */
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
/** Whole minutes from start to end; null when either is missing. */
export function minutesBetween(startIso: string | null, endIso: string | null): number | null {
  if (!startIso || !endIso) return null;
  const m = Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000);
  return Number.isFinite(m) && m >= 0 ? m : null;
}

// ---- fettling record IDs ----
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
export const nextRecordId = (date: string, existing: string[]) => nextDailyId("FT", date, existing);

// ---- operations and rejects ----
/** Operations done: at least one, each from the settings list (or kept from before). */
export function cleanOps(v: unknown, allowed: string[], keep: string[] = []): string[] {
  const out: string[] = [];
  for (const x of (Array.isArray(v) ? v : []).slice(0, 20)) {
    const s = str(x, 60);
    if (!s || out.includes(s)) continue;
    if (allowed.length && !allowed.includes(s) && !keep.includes(s)) throw bad(`Operation must be one of: ${allowed.join(", ")}.`);
    out.push(s);
  }
  if (!out.length) throw bad("Tick at least one operation done.");
  return out;
}
/** Shot blasting needs a machine. */
export const isShotBlast = (op: string) => /shot|blast/i.test(op);
export const needsMachine = (ops: string[]) => ops.some(isShotBlast);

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

// ---- quantities ----
/** Pieces of a lot still available to fettling: recovered less pieces already taken (never below 0). */
export const available = (recovered: number, taken: number) => Math.max(0, (Number(recovered) || 0) - (Number(taken) || 0));

/**
 * Checks a record's pieces. avail is the lot's pieces still available without this record (null when not known,
 * e.g. a typed lot). Returns pieces still in work (in − cleaned − rejected).
 */
export function checkPieces(piecesIn: number, cleaned: number, rejected: number, avail: number | null): number {
  if (piecesIn < 1) throw bad("Pieces in must be at least 1.");
  if (avail !== null && piecesIn > avail) throw bad(`Pieces in (${piecesIn}) is more than the lot has left for fettling (${avail}).`);
  if (cleaned + rejected > piecesIn) throw bad(`Cleaned (${cleaned}) + rejected (${rejected}) is more than the ${piecesIn} pieces taken in.`);
  return piecesIn - cleaned - rejected;
}

// ---- totals ----
export type RecLike = { lot_id: string; operator: string; date: string; pieces_in: number; cleaned_pieces: number; rejected_pieces: number; minutes: number | null; operations: string[]; rejects: Reject[] };

/** Pieces taken from each lot (by lot ID, case-insensitive). */
export function takenByLot(rows: { lot_id: string; pieces_in: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(codeKey(r.lot_id), (m.get(codeKey(r.lot_id)) ?? 0) + (Number(r.pieces_in) || 0));
  return m;
}
/** Cleaned and rejected pieces of one lot over all its records. */
export function lotCleaned(rows: RecLike[], lotId: string) {
  const k = codeKey(lotId);
  const mine = rows.filter((r) => codeKey(r.lot_id) === k);
  return { cleaned_pieces: mine.reduce((s, r) => s + r.cleaned_pieces, 0), rejected_pieces: mine.reduce((s, r) => s + r.rejected_pieces, 0) };
}

export type Productivity = { key: string; records: number; pieces_in: number; cleaned: number; rejected: number; minutes: number; per_hour: number | null };
/** Output and time grouped by a key (operator, day). per_hour = cleaned per hour of recorded time. */
export function productivity(rows: RecLike[], keyOf: (r: RecLike) => string): Productivity[] {
  const m = new Map<string, Productivity & { timed: number }>();
  for (const r of rows) {
    const k = keyOf(r) || "—";
    const t = m.get(k) ?? { key: k, records: 0, pieces_in: 0, cleaned: 0, rejected: 0, minutes: 0, per_hour: null, timed: 0 };
    t.records += 1;
    t.pieces_in += r.pieces_in;
    t.cleaned += r.cleaned_pieces;
    t.rejected += r.rejected_pieces;
    if (r.minutes !== null && r.minutes > 0) {
      t.minutes += r.minutes;
      t.timed += r.cleaned_pieces;
    }
    m.set(k, t);
  }
  return [...m.values()]
    .map(({ timed, ...t }) => ({ ...t, per_hour: t.minutes > 0 ? Math.round((timed / t.minutes) * 600) / 10 : null }))
    .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}
/** Pieces rejected at fettling, by reason. */
export function rejectsByReason(rows: RecLike[]): Reject[] {
  const m = new Map<string, number>();
  for (const r of rows) for (const x of r.rejects) m.set(x.reason, (m.get(x.reason) ?? 0) + x.pieces);
  return [...m.entries()].map(([reason, pieces]) => ({ reason, pieces })).sort((a, b) => b.pieces - a.pieces);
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

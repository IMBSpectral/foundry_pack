// Pouring & Heat Allocation (Foundry OS app 10): which heat pours which moulds, the actual pour records
// (temperature, ladle, team, times), pouring exceptions and the reconciliation of each heat.
// Shared by the server function and the app. No imports.
//
// Owns: Pour Record ID (PR-YYYYMMDD-###). Reads approved layouts from Pattern & Tooling (03) and the day's
// heats from Melting (08); both links are optional.
//
// Estimated pieces = moulds poured × the approved cavities of each part in the pattern's layout. It is always
// an estimate: never recovered or accepted pieces. Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "pours.view", label: "See pours, heats and records", group: "Pouring" },
  { key: "pours.edit", label: "Record and edit pours, allocations and exceptions", group: "Pouring" },
  { key: "pours.approve", label: "Close (reconcile) and reopen heats", group: "Pouring" },
];

export const ROLES = [
  { key: "manager", name: "Pouring manager", permissions: ["pours.view", "pours.edit", "pours.approve", "admin.audit"] },
  { key: "supervisor", name: "Pouring supervisor", permissions: ["pours.view", "pours.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["pours.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  ladles: "L-1, L-2, L-3",
  exception_reasons: "Spillage, Interrupted pour, Short pour, Other",
  /** "1": a pour's pattern must come from Pattern & Tooling (no typed patterns). */
  require_pattern_link: "0",
};

export const LIMITS = { moulds: 2000, tempMin: 1000, tempMax: 1800, metalKg: 200_000, rangeDays: 366 };

export type Cavity = { part_no: string; cavities: number };
export type EstimateLine = { part_no: string; cavities: number; estimated_pieces: number };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Pattern codes and heat numbers: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Pattern code"): string {
  const s = str(v, 40).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export const codeKey = (s: string) => String(s ?? "").trim().toUpperCase();
/** A heat is identified by its number on its production date. */
export const heatKey = (date: string, heatNo: string) => `${date}|${codeKey(heatNo)}`;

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

/** Cavity layout: one line per part, cavities 1–200, a part only once (same rule as Pattern & Tooling). */
export function cleanLayout(v: unknown): Cavity[] {
  const out: Cavity[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, 50)) {
    const part_no = str((x as Cavity)?.part_no, 60);
    if (!part_no) continue;
    const n = Number((x as Cavity)?.cavities);
    if (!Number.isInteger(n) || n < 1 || n > 200) throw bad(`Cavities for ${part_no} must be a whole number from 1 to 200.`);
    const k = part_no.toUpperCase();
    if (seen.has(k)) throw bad(`${part_no} is listed twice. Put all its cavities on one line.`);
    seen.add(k);
    out.push({ part_no, cavities: n });
  }
  return out;
}

/** Pattern & Tooling's rule: a layout with two or more different parts is a pair group. */
export const pairGroupId = (code: string, layout: Cavity[]) => (layout.length >= 2 ? `PG-${code}` : null);

/** Estimated pieces per part: moulds poured × cavities. An estimate, never recovered or accepted pieces. */
export function estimatePieces(mouldsPoured: number, layout: Cavity[]): EstimateLine[] {
  const m = Math.max(0, Math.trunc(Number(mouldsPoured) || 0));
  return layout.map((c) => ({ part_no: c.part_no, cavities: c.cavities, estimated_pieces: m * c.cavities }));
}
export const totalEstimate = (lines: EstimateLine[]) => lines.reduce((s, l) => s + l.estimated_pieces, 0);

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

// ---- a pour line ----
export interface PourInput {
  moulds_poured: number;
  moulds_scrapped: number;
  temp_c: number | null;
  ladle: string;
  operator: string;
  start_at: string | null;
  end_at: string | null;
  metal_kg: number | null;
  notes: string;
}
/**
 * Check a pour's figures. Times come in plant local time ("YYYY-MM-DDTHH:mm") and go out as UTC ISO.
 * moulds_scrapped are moulds of this heat and pattern lost at pouring instead of being poured.
 */
export function cleanPour(v: Record<string, unknown>, opts: { tz?: number; ladles?: string[] } = {}): PourInput {
  const tz = opts.tz ?? 330;
  const moulds_poured = cleanInt(v.moulds_poured, "Moulds poured", 1, LIMITS.moulds) as number;
  const moulds_scrapped = (cleanInt(v.moulds_scrapped, "Moulds scrapped", 0, LIMITS.moulds, true) ?? 0) as number;
  const temp_c = cleanInt(v.temp_c, "Pouring temperature (°C)", LIMITS.tempMin, LIMITS.tempMax, true);
  const metal_kg = cleanInt(v.metal_kg, "Metal used (kg)", 0, LIMITS.metalKg, true);
  const ladle = str(v.ladle, 40);
  if (ladle && opts.ladles?.length && !opts.ladles.includes(ladle)) throw bad(`Ladle must be one of: ${opts.ladles.join(", ")}.`);
  const time = (x: unknown, label: string) => {
    if (blank(x)) return null;
    const iso = localToIso(String(x), tz);
    if (!iso) throw bad(`${label} must be a date and time.`);
    return iso;
  };
  const start_at = time(v.start, "Start time");
  const end_at = time(v.end, "End time");
  if (start_at && end_at && end_at < start_at) throw bad("The end time can't be before the start time.");
  return { moulds_poured, moulds_scrapped, temp_c, ladle, operator: str(v.operator, 80), start_at, end_at, metal_kg, notes: str(v.notes, 1000) };
}

/** Next Pour Record ID for a production date: PR-YYYYMMDD-001, -002 … */
export function nextPourId(date: string, existing: string[]): string {
  const prefix = `PR-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return prefix + String(max + 1).padStart(3, "0");
}

// ---- totals ----
export type LineLike = { pattern_code: string; pair_group_id: string | null; moulds_poured: number; moulds_scrapped?: number; lines: EstimateLine[] };

/** Moulds poured and estimated pieces per part. A pair pattern's moulds count against each part it makes. */
export function partTotals(rows: LineLike[]): { part_no: string; moulds_poured: number; estimated_pieces: number }[] {
  const m = new Map<string, { part_no: string; moulds_poured: number; estimated_pieces: number }>();
  for (const r of rows)
    for (const l of r.lines) {
      const k = codeKey(l.part_no);
      const t = m.get(k) ?? { part_no: l.part_no, moulds_poured: 0, estimated_pieces: 0 };
      t.moulds_poured += r.moulds_poured;
      t.estimated_pieces += l.estimated_pieces;
      m.set(k, t);
    }
  return [...m.values()].sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
}
/** Moulds poured and estimated pieces per pair group (single-part patterns are left out). */
export function pairTotals(rows: LineLike[]): { key: string; value: number; pieces: number }[] {
  const m = new Map<string, { key: string; value: number; pieces: number }>();
  for (const r of rows) {
    if (!r.pair_group_id) continue;
    const t = m.get(r.pair_group_id) ?? { key: r.pair_group_id, value: 0, pieces: 0 };
    t.value += r.moulds_poured;
    t.pieces += totalEstimate(r.lines);
    m.set(r.pair_group_id, t);
  }
  return [...m.values()].sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
}

// ---- reconciliation of a heat ----
export type Recon = {
  allocated: number;
  poured: number;
  scrapped: number;
  /** allocated − poured − scrapped (negative when more was poured than allocated). */
  unaccounted: number;
  metal_used_kg: number | null;
  tapped_kg: number | null;
  /** tapped − used, when both are known. */
  metal_left_kg: number | null;
  by_pattern: { pattern_code: string; allocated: number; poured: number; scrapped: number; unaccounted: number }[];
  issues: string[];
  balanced: boolean;
};
export function reconcile(
  allocations: { pattern_code: string; moulds: number }[],
  lines: { pattern_code: string; moulds_poured: number; moulds_scrapped: number; metal_kg: number | null }[],
  tappedKg: number | null,
): Recon {
  const pats = new Map<string, Recon["by_pattern"][number]>();
  const get = (code: string) => {
    const k = codeKey(code);
    let p = pats.get(k);
    if (!p) pats.set(k, (p = { pattern_code: code, allocated: 0, poured: 0, scrapped: 0, unaccounted: 0 }));
    return p;
  };
  for (const a of allocations) get(a.pattern_code).allocated += a.moulds;
  for (const l of lines) {
    const p = get(l.pattern_code);
    p.poured += l.moulds_poured;
    p.scrapped += l.moulds_scrapped || 0;
  }
  const by_pattern = [...pats.values()].map((p) => ({ ...p, unaccounted: p.allocated - p.poured - p.scrapped }));
  const sum = (f: (p: Recon["by_pattern"][number]) => number) => by_pattern.reduce((s, p) => s + f(p), 0);
  const allocated = sum((p) => p.allocated);
  const poured = sum((p) => p.poured);
  const scrapped = sum((p) => p.scrapped);
  const known = lines.filter((l) => l.metal_kg !== null && l.metal_kg !== undefined);
  const metal_used_kg = known.length ? known.reduce((s, l) => s + Number(l.metal_kg), 0) : null;
  const tapped_kg = tappedKg === null || tappedKg === undefined || !Number.isFinite(Number(tappedKg)) ? null : Number(tappedKg);
  const metal_left_kg = metal_used_kg !== null && tapped_kg !== null ? tapped_kg - metal_used_kg : null;
  const issues: string[] = [];
  for (const p of by_pattern) {
    if (p.allocated && p.unaccounted > 0) issues.push(`${p.pattern_code}: ${p.unaccounted} allocated mould(s) neither poured nor scrapped`);
    if (p.allocated && p.unaccounted < 0) issues.push(`${p.pattern_code}: ${-p.unaccounted} more mould(s) poured or scrapped than allocated`);
    if (!p.allocated && p.poured + p.scrapped > 0 && allocations.length) issues.push(`${p.pattern_code}: poured without an allocation`);
  }
  if (!lines.length) issues.push("Nothing poured from this heat");
  if (metal_left_kg !== null && metal_left_kg < 0) issues.push(`Metal used is ${-metal_left_kg} kg more than the tapped weight`);
  return { allocated, poured, scrapped, unaccounted: allocated - poured - scrapped, metal_used_kg, tapped_kg, metal_left_kg, by_pattern, issues, balanced: issues.length === 0 };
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

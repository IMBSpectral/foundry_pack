// Metallurgy & Lab (Foundry OS app 09): heat samples with spectro chemistry, temperature, carbon equivalent and
// nodularity, checked against the grade; the heat's decision (approved / held / rejected); chemistry corrections;
// mechanical tests; test equipment and trends.
// Shared by the server function and the app. No imports.
//
// Owns: Test ID (LT-YYYYMMDD-###, numbered on the heat's production date). Reads the day's heats from Melting (08)
// and grade specs (materials) from Product & Engineering (02); both links are optional.

export const PERMS = [
  { key: "lab.view", label: "See heats, tests, trends and equipment", group: "Lab" },
  { key: "lab.edit", label: "Record samples, corrections and mechanical tests; approve or hold heats", group: "Lab" },
  { key: "lab.approve", label: "Release held heats, reject heats, change decisions, manage equipment", group: "Lab" },
];

export const ROLES = [
  { key: "manager", name: "Lab manager", permissions: ["lab.view", "lab.edit", "lab.approve", "admin.audit"] },
  { key: "user", name: "Lab chemist", permissions: ["lab.view", "lab.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["lab.view"] },
];

export const SAMPLE_TYPES = ["bath", "final", "ladle"] as const;
export type SampleType = (typeof SAMPLE_TYPES)[number];
export const STATUSES = ["pending", "approved", "held", "rejected"] as const;
export type Status = (typeof STATUSES)[number];
export type Decision = Exclude<Status, "pending">;

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** Elements measured on the spectrometer, in display order. */
  elements: "C, Si, Mn, P, S, Cr, Ni, Mo, Cu, Mg",
  /** Carbon equivalent formula: "iron" (C + (Si + P)/3) or "steel" (IIW: C + Mn/6 + (Cr+Mo+V)/5 + (Ni+Cu)/15). */
  ce_formula: "iron",
  /** "1": a held heat must be released by a manager other than the person who held it. */
  four_eyes: "1",
  hold_reasons: "Chemistry out of range, Temperature low, Nodularity low, Awaiting retest, Other",
  additions: "FeSi, FeMn, Carbon raiser, FeSiMg, Copper, FeCr, Steel scrap, Other",
};

export const LIMITS = { tempMin: 1000, tempMax: 1800, rangeDays: 366, additionKg: 10_000, mechMax: 5000 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Heat numbers and codes: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code"): string {
  const s = str(v, 40).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export const codeKey = (s: string) => String(s ?? "").trim().toUpperCase();
/** A heat is identified by its number on its production date. */
export const heatKey = (date: string, heatNo: string) => `${date}|${codeKey(heatNo)}`;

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
const round = (n: number, dp: number) => Math.round(n * 10 ** dp) / 10 ** dp;

// ---- chemistry ----
export type Chemistry = Record<string, number>;
export type Limits = { min: number | null; max: number | null };
export type Spec = Record<string, Limits>;

/** Element symbols from the settings (e.g. "C, Si, Mn"), each a valid symbol, no repeats. */
export function parseElements(s: string | undefined): string[] {
  const out: string[] = [];
  for (const x of String(s ?? "").split(",")) {
    const el = x.trim();
    if (/^[A-Z][a-z]?$/.test(el) && !out.includes(el)) out.push(el);
  }
  return out.slice(0, 30);
}

/** Spectro readings in % (0–100, up to 4 decimals). Empty elements are left out; unknown elements are refused. */
export function cleanChemistry(v: unknown, elements: string[]): Chemistry {
  const src = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: Chemistry = {};
  for (const [el, raw] of Object.entries(src)) {
    if (blank(raw)) continue;
    if (!elements.includes(el)) throw bad(`${el} isn't one of the elements in Settings (${elements.join(", ")}).`);
    out[el] = round(cleanNum(raw, `${el} %`, 0, 100) as number, 4);
  }
  return out;
}

/** Carbon equivalent; null without carbon. */
export function carbonEquivalent(chem: Chemistry, formula: string = "iron"): number | null {
  const g = (el: string) => Number(chem[el]) || 0;
  if (chem.C === undefined || chem.C === null) return null;
  if (formula === "steel") return round(g("C") + g("Mn") / 6 + (g("Cr") + g("Mo") + g("V")) / 5 + (g("Ni") + g("Cu")) / 15, 3);
  return round(g("C") + (g("Si") + g("P")) / 3, 3);
}

export type CheckState = "ok" | "low" | "high" | "missing" | "no_limit";
export type CheckRow = { el: string; value: number | null; min: number | null; max: number | null; state: CheckState };

/** Each element against the grade's min/max. "missing": the grade limits it but it wasn't measured. */
export function checkChemistry(chem: Chemistry, spec: Spec | null | undefined, order: string[] = []): { rows: CheckRow[]; out: number; missing: number; hasSpec: boolean } {
  const sp = spec ?? {};
  const els = [...new Set([...order, ...Object.keys(chem), ...Object.keys(sp)])].filter((el) => chem[el] !== undefined || sp[el]);
  const rows: CheckRow[] = els.map((el) => {
    const l = sp[el];
    const min = l?.min ?? null;
    const max = l?.max ?? null;
    const value = chem[el] ?? null;
    let state: CheckState = "no_limit";
    if (min !== null || max !== null) {
      if (value === null) state = "missing";
      else if (min !== null && value < min) state = "low";
      else if (max !== null && value > max) state = "high";
      else state = "ok";
    }
    return { el, value, min, max, state };
  });
  return { rows, out: rows.filter((r) => r.state === "low" || r.state === "high").length, missing: rows.filter((r) => r.state === "missing").length, hasSpec: Object.keys(sp).length > 0 };
}

/** A grade's chemistry from Product & Engineering ({El: {min, max}}), cleaned. */
export function specOf(chemistry: unknown): Spec {
  const out: Spec = {};
  if (!chemistry || typeof chemistry !== "object") return out;
  for (const [el, l] of Object.entries(chemistry as Record<string, any>)) {
    const min = l?.min === null || l?.min === undefined || l?.min === "" ? null : Number(l.min);
    const max = l?.max === null || l?.max === undefined || l?.max === "" ? null : Number(l.max);
    const ok = (n: number | null) => n === null || Number.isFinite(n);
    if (ok(min) && ok(max) && (min !== null || max !== null)) out[el] = { min, max };
  }
  return out;
}

// ---- mechanical ----
export type MechSpec = { tensile_min?: number | null; yield_min?: number | null; elongation_min?: number | null; hardness_min?: number | null; hardness_max?: number | null; hardness_unit?: string };
export type MechInput = { test_ref: string; tensile_mpa: number | null; yield_mpa: number | null; elongation_pct: number | null; hardness: number | null; hardness_unit: string; notes: string };
export function cleanMech(v: Record<string, unknown>): MechInput {
  const r: MechInput = {
    test_ref: str(v.test_ref, 40),
    tensile_mpa: cleanNum(v.tensile_mpa, "Tensile strength (MPa)", 0, LIMITS.mechMax, true),
    yield_mpa: cleanNum(v.yield_mpa, "Yield strength (MPa)", 0, LIMITS.mechMax, true),
    elongation_pct: cleanNum(v.elongation_pct, "Elongation (%)", 0, 100, true),
    hardness: cleanNum(v.hardness, "Hardness", 0, LIMITS.mechMax, true),
    hardness_unit: str(v.hardness_unit, 10) || "HB",
    notes: str(v.notes, 1000),
  };
  if (r.tensile_mpa === null && r.yield_mpa === null && r.elongation_pct === null && r.hardness === null) throw bad("Enter at least one result.");
  if (r.tensile_mpa !== null && r.yield_mpa !== null && r.yield_mpa > r.tensile_mpa) throw bad("Yield strength can't be above tensile strength.");
  return r;
}
export function checkMech(m: Pick<MechInput, "tensile_mpa" | "yield_mpa" | "elongation_pct" | "hardness">, spec: MechSpec | null | undefined) {
  const s = spec ?? {};
  const row = (key: string, label: string, value: number | null, min: number | null | undefined, max: number | null | undefined) => {
    const lo = min ?? null;
    const hi = max ?? null;
    let state: CheckState = "no_limit";
    if (lo !== null || hi !== null) state = value === null ? "missing" : lo !== null && value < lo ? "low" : hi !== null && value > hi ? "high" : "ok";
    return { key, label, value, min: lo, max: hi, state };
  };
  const rows = [
    row("tensile_mpa", "Tensile (MPa)", m.tensile_mpa, s.tensile_min, null),
    row("yield_mpa", "Yield (MPa)", m.yield_mpa, s.yield_min, null),
    row("elongation_pct", "Elongation (%)", m.elongation_pct, s.elongation_min, null),
    row("hardness", `Hardness (${s.hardness_unit || "HB"})`, m.hardness, s.hardness_min, s.hardness_max),
  ];
  return { rows, out: rows.filter((r) => r.state === "low" || r.state === "high").length };
}

// ---- heat decision ----
export type DecideCheck = { status: Status; held_by_uid?: string | null; samples: number; outOfSpec: number };
/**
 * Whether this person may move a heat to `to`. Returns the reason it can't, or null.
 * - A first decision needs a sample. Approving a heat whose latest sample is out of spec needs a reason.
 * - Hold and reject always need a reason. Rejecting needs lab.approve.
 * - Releasing a held heat needs lab.approve, and with four-eyes on, someone other than who held it.
 * - Changing an approved or rejected heat needs lab.approve and a reason.
 */
export function decisionError(h: DecideCheck, to: string, who: { uid: string; canApprove: boolean; fourEyes: boolean }, reason: string): string | null {
  if (!["approved", "held", "rejected"].includes(to)) return "The decision must be approved, held or rejected.";
  if (h.status === to) return `The heat is already ${to}.`;
  if (!h.samples) return "Record a sample before deciding on the heat.";
  const why = reason.trim();
  if ((to === "held" || to === "rejected") && !why) return `Say why the heat is ${to}.`;
  if (to === "approved" && h.outOfSpec > 0 && !why) return `The latest sample has ${h.outOfSpec} element(s) out of the grade's range. Give a reason to approve it anyway.`;
  if (to === "rejected" && !who.canApprove) return "Only a lab manager can reject a heat.";
  if (h.status === "held" && to === "approved") {
    if (!who.canApprove) return "Only a lab manager can release a held heat.";
    if (who.fourEyes && h.held_by_uid && h.held_by_uid === who.uid) return "Four-eyes rule: someone other than the person who held this heat must release it.";
  }
  if (h.status === "approved" || h.status === "rejected") {
    if (!who.canApprove) return `Only a lab manager can change a heat that is ${h.status}.`;
    if (!why) return "Say why the decision is changed.";
  }
  return null;
}
/** Samples and corrections can be changed only while the heat isn't approved or rejected. */
export const isLocked = (status: string) => status === "approved" || status === "rejected";

// ---- the latest sample ----
export type SampleLike = { test_id: string; tested_at: string | null; chemistry: Chemistry };
/** The latest sample by test time (then test ID). Its chemistry is the heat's result. */
export function latestSample<T extends SampleLike>(samples: T[]): T | null {
  let best: T | null = null;
  for (const s of samples) {
    if (!best) best = s;
    else {
      const a = s.tested_at ?? "";
      const b = best.tested_at ?? "";
      if (a > b || (a === b && s.test_id > best.test_id)) best = s;
    }
  }
  return best;
}

// ---- trends ----
export type TrendPoint = { date: string; heat_no: string; chemistry: Chemistry };
export type TrendRow = { el: string; n: number; min: number | null; max: number | null; avg: number | null; sd: number | null; out: number; spec_min: number | null; spec_max: number | null };
/** Per element: count, min, max, average, standard deviation and out-of-spec heats. */
export function trendStats(points: TrendPoint[], spec: Spec, elements: string[]): TrendRow[] {
  const els = [...new Set([...elements, ...Object.keys(spec)])];
  return els
    .map((el) => {
      const vals = points.map((p) => p.chemistry[el]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const l = spec[el];
      const n = vals.length;
      const avg = n ? vals.reduce((s, v) => s + v, 0) / n : null;
      const sd = n > 1 && avg !== null ? Math.sqrt(vals.reduce((s, v) => s + (v - avg) ** 2, 0) / (n - 1)) : null;
      const out = vals.filter((v) => (l?.min !== null && l?.min !== undefined && v < l.min) || (l?.max !== null && l?.max !== undefined && v > l.max)).length;
      return { el, n, min: n ? Math.min(...vals) : null, max: n ? Math.max(...vals) : null, avg: avg === null ? null : round(avg, 4), sd: sd === null ? null : round(sd, 4), out, spec_min: l?.min ?? null, spec_max: l?.max ?? null };
    })
    .filter((r) => r.n > 0 || r.spec_min !== null || r.spec_max !== null);
}

// ---- IDs ----
/** Next Test ID for a production date: LT-YYYYMMDD-001, -002 … */
export function nextTestId(date: string, existing: string[]): string {
  const p = `LT-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(p)) continue;
    const n = Number(id.slice(p.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return p + String(max + 1).padStart(3, "0");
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
/**
 * The production date an instant belongs to. With a 07:00 start in India (tz 330), 06:59 on 10 Dec is still
 * the 9 Dec production day and 07:00 starts 10 Dec.
 */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}
export function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number = LIMITS.rangeDays) {
  const to = blank(toIn) ? today : cleanDate(toIn, "To");
  const from = blank(fromIn) ? to : cleanDate(fromIn, "From");
  if (from > to) throw bad("From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw bad(`Pick at most ${maxDays} days.`);
  return { from, to };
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

// ---- CSV ----
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv<T extends Record<string, unknown>>(rows: T[], cols: { key: string; label: string; value?: (r: T) => unknown }[]): string {
  const head = cols.map((c) => cell(c.label)).join(",");
  const body = rows.map((r) => cols.map((c) => cell(c.value ? c.value(r) : r[c.key])).join(","));
  return [head, ...body].join("\r\n") + "\r\n";
}

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);

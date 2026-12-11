// Maintenance & Utilities (Foundry OS app 18): the asset register, breakdowns, preventive maintenance plans and
// work orders, daily utility meter readings, and reliability (MTBF / MTTR / availability) per asset.
// Shared by the server function and the app. No imports.
//
// Owns: Asset ID (AS-####), Breakdown (BD-YYYY-####), Work order (WO-YYYY-####).
// Reads moulds per day from Moulding (06) and heats per day from Melting (08), both optional, for energy per unit.

export const PERMS = [
  { key: "maint.view", label: "See assets, breakdowns, work orders and utilities", group: "Maintenance" },
  { key: "maint.edit", label: "Report and close breakdowns, work on work orders, enter meter readings and running hours", group: "Maintenance" },
  { key: "maint.approve", label: "Keep the asset register, maintenance plans and meters; cancel work orders; correct closed breakdowns", group: "Maintenance" },
];

export const ROLES = [
  { key: "manager", name: "Maintenance manager", permissions: ["maint.view", "maint.edit", "maint.approve", "admin.audit"] },
  { key: "user", name: "Maintenance technician", permissions: ["maint.view", "maint.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["maint.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  causes: "Mechanical, Electrical, Hydraulic, Pneumatic, Refractory, Instrumentation, Operator error, Utility failure, Other",
  locations: "Melting shop, Moulding line, Core shop, Fettling, Heat treatment, Machine shop, Utilities, Other",
  /** A day-based plan's work order is made this many days before it is due. */
  pm_lead_days: "3",
  /** An hours-based plan's work order is made this many running hours before it is due. */
  pm_lead_hours: "24",
  /** "1": historic entry for go-live data migration. Admins may date work orders earlier (wo.create date, and
   *  wo.generate / plans.save as_of), never before the record they depend on. */
  allow_backdate: "0",
};

export const ASSET_TYPES = ["furnace", "moulding", "core", "shotblast", "treatment", "machine", "utility", "other"] as const;
export type AssetType = (typeof ASSET_TYPES)[number];
export const TYPE_LABEL: Record<AssetType, string> = {
  furnace: "Furnace",
  moulding: "Moulding",
  core: "Core shop",
  shotblast: "Shot blast",
  treatment: "Heat treatment",
  machine: "Machine",
  utility: "Utility",
  other: "Other",
};
export const ASSET_STATUSES = ["running", "down", "maintenance", "retired"] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];
export const CRITICALITY = ["high", "medium", "low"] as const;
export type Criticality = (typeof CRITICALITY)[number];

export const METER_KINDS = ["power", "water", "air", "gas"] as const;
export type MeterKind = (typeof METER_KINDS)[number];
export const KIND_LABEL: Record<MeterKind, string> = { power: "Power", water: "Water", air: "Compressed air", gas: "Gas" };
export const KIND_UNIT: Record<MeterKind, string> = { power: "kWh", water: "m³", air: "Nm³", gas: "m³" };

export const LIMITS = { hours: 10_000_000, reading: 1e12, multiplier: 100_000, interval: 100_000, rangeDays: 366, readRangeDays: 92, utilityDays: 92, checklist: 60 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
export const round = (n: number, d = 2) => Math.round((Number(n) || 0) * 10 ** d) / 10 ** d;

export function cleanCode(v: unknown, label = "Code"): string {
  const s = str(v, 40).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export const codeKey = (s: string) => String(s ?? "").trim().toUpperCase();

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
/** A number ≥ 0 with up to `dp` decimals; null when optional and empty. */
export function cleanNum(v: unknown, label: string, max: number, opts: { optional?: boolean; dp?: number; positive?: boolean } = {}): number | null {
  if (blank(v)) {
    if (opts.optional) return null;
    throw bad(`${label} is required.`);
  }
  const n = Number(String(v).trim());
  if (!Number.isFinite(n)) throw bad(`${label} must be a number.`);
  if (n < 0 || (opts.positive && n === 0)) throw bad(`${label} must be ${opts.positive ? "more than" : "at least"} 0.`);
  if (n > max) throw bad(`${label} can't be above ${max.toLocaleString("en")}.`);
  const dp = opts.dp ?? 2;
  if (Math.abs(round(n, dp) - n) > 1e-9) throw bad(`${label} can have at most ${dp} decimals.`);
  return round(n, dp);
}

// ---- dates and the production day (same helper as Pouring) ----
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
export function datesIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export function dayConfig(settings: Record<string, string | undefined>) {
  const h = Number(settings.day_start_hour);
  const tz = Number(settings.tz);
  return { startHour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 7, tz: Number.isInteger(tz) && tz >= -720 && tz <= 840 ? tz : 330 };
}
/** The production date an instant belongs to (06:59 on 10 Dec in India with a 07:00 start is still 9 Dec). */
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
/** UTC ISO → plant local "YYYY-MM-DDTHH:mm". */
export function isoToLocal(iso: string | null | undefined, tzMinutes = 330): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t + tzMinutes * 60_000).toISOString().slice(0, 16);
}

// ---- identifiers ----
/** Asset IDs run through the whole register: AS-0001, AS-0002 … */
export function nextAssetId(existing: string[]): string {
  let max = 0;
  for (const id of existing) {
    const m = /^AS-(\d+)$/.exec(String(id ?? ""));
    if (m && Number(m[1]) > max) max = Number(m[1]);
  }
  return "AS-" + String(max + 1).padStart(4, "0");
}
/** Yearly numbers from the production date: BD-2026-0001, WO-2026-0001 … */
export function nextYearId(prefix: string, date: string, existing: string[]): string {
  const head = `${prefix}-${date.slice(0, 4)}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(head)) continue;
    const n = Number(id.slice(head.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return head + String(max + 1).padStart(4, "0");
}

// ---- assets ----
export type AssetInput = { name: string; type: AssetType; location: string; make: string; model: string; serial: string; install_date: string; criticality: Criticality; notes: string };
export function cleanAsset(v: Record<string, unknown>, locations: string[]): AssetInput {
  const name = str(v.name, 120);
  if (!name) throw bad("Asset name is required.");
  const type = str(v.type, 20) as AssetType;
  if (!ASSET_TYPES.includes(type)) throw bad(`Type must be one of: ${ASSET_TYPES.join(", ")}.`);
  const location = str(v.location, 60);
  if (!location) throw bad("Location is required.");
  if (locations.length && !locations.includes(location)) throw bad(`Location must be one of: ${locations.join(", ")}.`);
  const install_date = blank(v.install_date) ? "" : cleanDate(v.install_date, "Install date");
  const criticality = (str(v.criticality, 10) || "medium") as Criticality;
  if (!CRITICALITY.includes(criticality)) throw bad("Criticality must be high, medium or low.");
  return { name, type, location, make: str(v.make, 60), model: str(v.model, 60), serial: str(v.serial, 60), install_date, criticality, notes: str(v.notes, 1000) };
}

/** Opening a breakdown puts the asset down (a retired asset stays retired). */
export const statusOnOpen = (current: AssetStatus): AssetStatus => (current === "retired" ? "retired" : "down");
/** Closing a breakdown puts the asset back to running, unless another breakdown is still open on it. */
export const statusOnClose = (current: AssetStatus, otherOpen: boolean): AssetStatus => (current === "retired" ? "retired" : otherOpen ? "down" : "running");

// ---- breakdowns ----
export type Spare = { item: string; qty: number; uom: string };
/** Spares used, typed: item, quantity and unit. */
export function cleanSpares(v: unknown): Spare[] {
  const out: Spare[] = [];
  for (const x of (Array.isArray(v) ? v : []).slice(0, 40)) {
    const r = (x ?? {}) as Record<string, unknown>;
    const item = str(r.item, 120);
    if (!item) continue;
    const qty = cleanNum(r.qty, `Quantity of ${item}`, 1_000_000, { positive: true, dp: 3 }) as number;
    out.push({ item, qty, uom: str(r.uom, 12) || "nos" });
  }
  return out;
}
/** Minutes from start to end (whole minutes, never negative). */
export const minutesBetween = (startIso: string, endIso: string) => Math.max(0, Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60_000));

/** Start and end in plant local time → UTC. End may be empty (still open); never before start or in the future. */
export function cleanTimes(startIn: unknown, endIn: unknown, tz: number, nowMs: number, endRequired = false) {
  const start = localToIso(String(startIn ?? ""), tz);
  if (!start) throw bad("Start must be a date and time.");
  if (Date.parse(start) > nowMs + 60_000) throw bad("The start can't be in the future.");
  let end: string | null = null;
  if (!blank(endIn)) {
    end = localToIso(String(endIn), tz);
    if (!end) throw bad("End must be a date and time.");
    if (end < start) throw bad("The end can't be before the start.");
    if (Date.parse(end) > nowMs + 60_000) throw bad("The end can't be in the future.");
  } else if (endRequired) throw bad("End is required to close the breakdown.");
  return { start, end };
}

/** Downtime minutes of a breakdown inside a window [winStart, winEnd). An open breakdown runs until now. */
export function minutesInWindow(startIso: string, endIso: string | null, winStartIso: string, winEndIso: string, nowMs: number): number {
  const s = Math.max(Date.parse(startIso), Date.parse(winStartIso));
  const e = Math.min(endIso ? Date.parse(endIso) : nowMs, Date.parse(winEndIso), nowMs);
  return e > s ? Math.round((e - s) / 60_000) : 0;
}

export type BdLike = { asset_id: string; start_at: string; end_at: string | null };
export type Reliability = { asset_id: string; breakdowns: number; downtime_min: number; mttr_min: number | null; mtbf_hours: number | null; availability_pct: number };
/**
 * Reliability over a period (calendar time, not scheduled hours):
 * - downtime = breakdown minutes inside the period (open ones up to now);
 * - MTTR = downtime ÷ breakdowns, minutes;
 * - MTBF = (period − downtime) ÷ breakdowns, hours (null with no breakdowns);
 * - availability = (period − downtime) ÷ period.
 */
export function reliability(assetIds: string[], bds: BdLike[], winStartIso: string, winEndIso: string, nowMs: number): Reliability[] {
  const period = Math.max(0, Math.round((Math.min(Date.parse(winEndIso), nowMs) - Date.parse(winStartIso)) / 60_000));
  return assetIds.map((id) => {
    const mine = bds.filter((b) => codeKey(b.asset_id) === codeKey(id) && minutesInWindow(b.start_at, b.end_at, winStartIso, winEndIso, nowMs) > 0);
    const downtime = mine.reduce((s, b) => s + minutesInWindow(b.start_at, b.end_at, winStartIso, winEndIso, nowMs), 0);
    const n = mine.length;
    return {
      asset_id: id,
      breakdowns: n,
      downtime_min: downtime,
      mttr_min: n ? round(downtime / n, 1) : null,
      mtbf_hours: n ? round(Math.max(0, period - downtime) / n / 60, 1) : null,
      availability_pct: period ? round((100 * Math.max(0, period - downtime)) / period, 1) : 100,
    };
  });
}

// ---- preventive maintenance ----
export type IntervalKind = "days" | "hours";
export type PlanInput = { title: string; interval_kind: IntervalKind; interval_value: number; checklist: string[]; start_date: string; start_hours: number | null };
export function cleanPlan(v: Record<string, unknown>): PlanInput {
  const title = str(v.title, 120);
  if (!title) throw bad("What the maintenance is (title) is required.");
  const interval_kind = str(v.interval_kind, 10) as IntervalKind;
  if (interval_kind !== "days" && interval_kind !== "hours") throw bad("Repeat every N days or every N running hours.");
  const interval_value = cleanInt(v.interval_value, interval_kind === "days" ? "Every (days)" : "Every (running hours)", 1, LIMITS.interval) as number;
  const checklist = cleanChecklistItems(v.checklist);
  const start_date = blank(v.start_date) ? "" : cleanDate(v.start_date, "Counting from");
  const start_hours = cleanNum(v.start_hours, "Counting from (running hours)", LIMITS.hours, { optional: true, dp: 1 });
  if (interval_kind === "days" && !start_date) throw bad("Pick the date to count from (the last time it was done, or today).");
  return { title, interval_kind, interval_value, checklist, start_date, start_hours };
}
export function cleanChecklistItems(v: unknown): string[] {
  const list = Array.isArray(v) ? v : String(v ?? "").split("\n");
  const out = [...new Set(list.map((x) => str(x, 200)).filter(Boolean))].slice(0, LIMITS.checklist);
  if (!out.length) throw bad("Add at least one checklist item.");
  return out;
}

export type PlanLike = { id: string; asset_id: string; interval_kind: IntervalKind; interval_value: number; start_date: string; start_hours: number | null; last_done_date: string | null; last_done_hours: number | null; active: boolean };
/** When a plan is next due: a date for day plans, a running-hours reading for hours plans. */
export function nextDue(p: PlanLike): { due_date: string | null; due_hours: number | null } {
  if (p.interval_kind === "days") return { due_date: addDays(p.last_done_date || p.start_date, p.interval_value), due_hours: null };
  const base = p.last_done_hours ?? p.start_hours ?? 0;
  return { due_date: null, due_hours: round(base + p.interval_value, 1) };
}
/**
 * Plans that need a work order now: active, no open work order already, and due within the lead time
 * (days before the due date, or running hours before the due reading). Hours plans need a running-hours reading.
 */
export function dueWork(plans: PlanLike[], hoursByAsset: Map<string, number>, openPlanIds: Set<string>, today: string, leadDays: number, leadHours: number, retired: Set<string> = new Set()) {
  const out: { plan_id: string; asset_id: string; due_date: string | null; due_hours: number | null }[] = [];
  for (const p of plans) {
    if (!p.active || openPlanIds.has(p.id) || retired.has(codeKey(p.asset_id))) continue;
    const d = nextDue(p);
    if (d.due_date !== null) {
      if (d.due_date <= addDays(today, leadDays)) out.push({ plan_id: p.id, asset_id: p.asset_id, ...d });
    } else {
      const h = hoursByAsset.get(codeKey(p.asset_id));
      if (h !== undefined && d.due_hours !== null && h >= d.due_hours - leadHours) out.push({ plan_id: p.id, asset_id: p.asset_id, ...d });
    }
  }
  return out;
}
/** A work order still open after its due date, or with the asset's running hours past the due reading. */
export function isOverdue(wo: { status: string; due_date: string | null; due_hours: number | null }, today: string, currentHours: number | undefined): boolean {
  if (wo.status !== "open" && wo.status !== "in_progress") return false;
  if (wo.due_date && wo.due_date < today) return true;
  return wo.due_hours !== null && wo.due_hours !== undefined && currentHours !== undefined && currentHours > wo.due_hours;
}

export type CheckItem = { item: string; done: boolean; note: string };
/** Completing a work order: every checklist item is either done or has a note saying why not. */
export function cleanCompletion(items: CheckItem[], input: unknown): CheckItem[] {
  const given = Array.isArray(input) ? input : [];
  return items.map((it, i) => {
    const g = (given[i] ?? {}) as Record<string, unknown>;
    const done = g.done === true || g.done === "1" || g.done === 1;
    const note = str(g.note, 300);
    if (!done && !note) throw bad(`"${it.item}" isn't ticked. Tick it, or say why it wasn't done.`);
    return { item: it.item, done, note };
  });
}

// ---- utilities ----
export type MeterLike = { code: string; kind: MeterKind; multiplier: number; active: boolean };
export type ReadingLike = { meter_code: string; date: string; reading: number; reset: boolean };
export type Consumption = { meter_code: string; date: string; value: number | null; days: number };
/**
 * Consumption from cumulative readings: (reading − previous reading) × multiplier, given on the later reading's date.
 * days = how many production days it covers (1 when read every day). After a meter reset or replacement
 * the value is unknown (null). A reading lower than the one before it without a reset is also unknown.
 */
export function consumption(meter: MeterLike, readings: ReadingLike[]): Consumption[] {
  const rs = readings.filter((r) => codeKey(r.meter_code) === codeKey(meter.code)).sort((a, b) => a.date.localeCompare(b.date));
  const out: Consumption[] = [];
  for (let i = 1; i < rs.length; i++) {
    const r = rs[i];
    const p = rs[i - 1];
    const diff = r.reading - p.reading;
    out.push({ meter_code: meter.code, date: r.date, value: r.reset || diff < 0 ? null : round(diff * (meter.multiplier || 1), 2), days: daysBetween(p.date, r.date) });
  }
  return out;
}

export type UtilityDay = { date: string; kind: MeterKind; value: number; complete: boolean; meters: number; missing: string[] };
/**
 * Consumption per production day and kind. A day is complete when every active meter of that kind has a one-day
 * consumption for it; otherwise the value is a partial sum and isn't used for per-unit figures.
 */
export function utilityDays(meters: MeterLike[], readings: ReadingLike[], dates: string[]): UtilityDay[] {
  const out: UtilityDay[] = [];
  const cons = new Map(meters.map((m) => [m.code, consumption(m, readings)]));
  for (const kind of METER_KINDS) {
    const ms = meters.filter((m) => m.kind === kind && m.active);
    if (!ms.length) continue;
    for (const date of dates) {
      let value = 0;
      const missing: string[] = [];
      for (const m of ms) {
        const c = cons.get(m.code)?.find((x) => x.date === date);
        if (!c || c.value === null || c.days !== 1) missing.push(m.code);
        else value += c.value;
      }
      if (missing.length === ms.length) continue;
      out.push({ date, kind, value: round(value, 2), complete: missing.length === 0, meters: ms.length, missing });
    }
  }
  return out;
}
/** value ÷ units, or null when there are no units (never a wrong 0). */
export const perUnit = (value: number | null | undefined, units: number | null | undefined, dp = 2) => (value === null || value === undefined || !units || units <= 0 ? null : round(value / units, dp));

/** Moulds per production date from Moulding's moulds_by_day_part (moulds of a day are split across parts, so they add up). */
export function mouldsPerDay(rows: { date: string; part_no: string; moulds: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.date, (m.get(r.date) ?? 0) + (Number(r.moulds) || 0));
  return m;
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

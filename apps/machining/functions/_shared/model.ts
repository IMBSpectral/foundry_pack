// Machining & Outsourcing (Foundry OS app 15): machining jobs against a casting lot, done in-house (machine,
// operation, operator) or sent to an outside vendor (challan, send / expected / received dates, pieces sent and
// pieces received back), with the machined OK and rejected count of each job.
// Shared by the server function and the app. No imports.
//
// Owns: Machining job ID (MJ-YYYYMMDD-###). Reads casting lots (11 RECOVERY), cleaned pieces (12 FETTLING),
// treatment batches (13 TREATMENT), inspection lots (14 QUALITY) and part routes (02 PRODUCT). Every link is optional.
//
// Quantities: pieces in ≤ pieces available from the lot's latest stage (less pieces already in other jobs);
// machined OK + rejected ≤ pieces in (or ≤ pieces received back for an outsourced job). Part numbers are never summed.

export const PERMS = [
  { key: "machining.view", label: "See machining jobs, vendors and records", group: "Machining" },
  { key: "machining.edit", label: "Create jobs, send to and receive from vendors, record machined pieces", group: "Machining" },
  { key: "machining.approve", label: "Reopen finished jobs and remove jobs", group: "Machining" },
];

export const ROLES = [
  { key: "manager", name: "Machining manager", permissions: ["machining.view", "machining.edit", "machining.approve", "admin.audit"] },
  { key: "user", name: "Shop floor", permissions: ["machining.view", "machining.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["machining.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** Outside machining suppliers. */
  vendors: "Acme Machining, Precision Works",
  machines: "CNC-1, CNC-2, VMC-1, Lathe-1, Drill-1",
  operations: "Turning, Facing, Drilling, Milling, Boring, Tapping",
  reject_reasons: "Undersize, Oversize, Blow hole exposed, Tool mark, Other",
  /** Days a vendor gets to return a job when no expected date is typed. */
  default_turnaround_days: "7",
  /** "1": a job's lot must be found in Shakeout & Recovery (no typed lots). */
  require_lot_link: "0",
};

export const LIMITS = { pieces: 100_000, rate: 1_000_000, rangeDays: 366, readDays: 92 };

export const STATUSES = ["open", "sent", "received", "done"] as const;
export type Status = (typeof STATUSES)[number];
export const MODES = ["inhouse", "outsourced"] as const;
export type Mode = (typeof MODES)[number];

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Lot IDs, part numbers, machines…: letters, digits, spaces and . _ / - */
export function cleanCode(v: unknown, label = "Code", max = 60): string {
  const s = str(v, max).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
/** Part numbers and lot IDs are matched case-insensitively after trimming. */
export const codeKey = (s: unknown) => String(s ?? "").trim().toUpperCase();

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
/** A number ≥ 0 with up to 2 decimals (money); null when empty. */
export function cleanMoney(v: unknown, label: string): number | null {
  if (blank(v)) return null;
  const n = Number(String(v).trim());
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.rate) throw bad(`${label} must be a number from 0 to ${LIMITS.rate}.`);
  return Math.round(n * 100) / 100;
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
export const optDate = (v: unknown, label: string) => (blank(v) ? null : cleanDate(v, label));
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
/** The production date an instant belongs to (06:59 on 10 Dec in India with a 07:00 start is still 9 Dec). */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}

/** Date windows of at most `days` days covering from..to (read APIs take at most 92 days per call). */
export function windows(from: string, to: string, days = LIMITS.readDays, max = 4): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  let a = from;
  while (a <= to && out.length < max) {
    const b = addDays(a, days - 1) < to ? addDays(a, days - 1) : to;
    out.push({ from: a, to: b });
    a = addDays(b, 1);
  }
  return out;
}
/** The production date in a lot ID like CL-20261209-004, or null. */
export function lotDate(lotId: string): string | null {
  const m = /^[A-Z]{2}-(\d{4})(\d{2})(\d{2})-\d+$/i.exec(String(lotId ?? "").trim());
  if (!m) return null;
  const d = `${m[1]}-${m[2]}-${m[3]}`;
  return isDate(d) ? d : null;
}

/** Next Machining job ID for a production date: MJ-YYYYMMDD-001, -002 … */
export function nextJobId(date: string, existing: string[]): string {
  const prefix = `MJ-${date.replace(/-/g, "")}-`;
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return prefix + String(max + 1).padStart(3, "0");
}

// ---- which parts need machining ----
/** A part needs machining when its route (from Product & Engineering) has a "Machining" operation. */
/**
 * The operation names of a part's route. Product & Engineering sends steps as {op, outsourced, note} (op is a key
 * such as "heat_treatment"); plain names ("Heat treatment") are read too.
 */
export function routeOps(route: unknown): string[] | null {
  if (!Array.isArray(route)) return null;
  return route.map((s) => (s && typeof s === "object" ? String((s as { op?: unknown; label?: unknown }).op ?? (s as { label?: unknown }).label ?? "") : String(s ?? "")));
}
export function needsMachining(route: unknown): boolean | null {
  const ops = routeOps(route);
  if (!ops) return null;
  return ops.some((op) => /machin/i.test(op));
}

// ---- pieces available from a lot ----
export type Basis = "accepted" | "treated" | "cleaned" | "recovered";
export const BASIS_LABEL: Record<Basis, string> = {
  accepted: "accepted by Quality",
  treated: "heat-treated",
  cleaned: "cleaned (fettling)",
  recovered: "recovered at shakeout",
};
/**
 * The lot's latest-stage output. Each figure is null when that stage has no record of the lot (or isn't connected).
 * Order: Quality-released accepted pieces (inspected after fettling or treatment), else heat-treated, else cleaned,
 * else recovered pieces.
 */
export function lotOutput(s: { recovered: number | null; cleaned: number | null; treated: number | null; accepted: number | null }): { basis: Basis; pieces: number } | null {
  for (const basis of ["accepted", "treated", "cleaned", "recovered"] as Basis[]) {
    const v = s[basis];
    if (v !== null && v !== undefined && Number.isFinite(Number(v))) return { basis, pieces: Math.max(0, Math.trunc(Number(v))) };
  }
  return null;
}

/** An inspection counts as the lot's release for machining when it isn't itself a post-machining inspection. */
export const preMachiningInspection = (stage: unknown) => !/machin|final|dispatch|pdi/i.test(String(stage ?? ""));

type Insp = { lot_id: string; stage?: string; accepted: number; disposition?: string };
type Batch = { status: string; lots: { lot_id: string; pieces: number }[] };
/** Accepted pieces of a lot from Quality inspection lots before machining; null when none. */
export function acceptedOf(lotId: string, inspections: Insp[]): number | null {
  const k = codeKey(lotId);
  const mine = inspections.filter((i) => codeKey(i.lot_id) === k && preMachiningInspection(i.stage));
  if (!mine.length) return null;
  return mine.filter((i) => i.disposition !== "hold" && i.disposition !== "rejected").reduce((s, i) => s + (Number(i.accepted) || 0), 0);
}
/** Heat-treated pieces of a lot: its pieces in finished batches (failed batches give 0); null when in no batch. */
export function treatedOf(lotId: string, batches: Batch[]): number | null {
  const k = codeKey(lotId);
  let seen = false;
  let n = 0;
  for (const b of batches)
    for (const l of b.lots ?? [])
      if (codeKey(l.lot_id) === k) {
        seen = true;
        if (b.status === "done") n += Number(l.pieces) || 0;
      }
  return seen ? n : null;
}

// ---- a job ----
export interface JobState {
  mode: Mode;
  status: Status;
  pieces_in: number;
  pieces_received: number | null;
  machined_ok: number | null;
  rejected: number | null;
  sent_date: string | null;
  expected_date: string | null;
  received_date: string | null;
  challan_no: string;
  vendor: string;
  machine: string;
  operation: string;
}
/** The pieces a job can turn into OK or rejected pieces: pieces in, or pieces received back for outsourced jobs. */
export const jobBase = (j: Pick<JobState, "mode" | "pieces_in" | "pieces_received">) => (j.mode === "outsourced" ? Number(j.pieces_received) || 0 : j.pieces_in);

/** Check that a job's figures agree with its status. Throws a plain message for the first problem. */
export function checkJob(j: JobState) {
  if (!Number.isInteger(j.pieces_in) || j.pieces_in < 1) throw bad("Pieces in must be at least 1.");
  if (j.mode === "inhouse") {
    if (!j.machine) throw bad("Pick the machine.");
    if (!j.operation) throw bad("Pick the operation.");
    if (j.status === "sent" || j.status === "received") throw bad("An in-house job isn't sent to a vendor.");
  } else {
    if (!j.vendor) throw bad("Pick the vendor.");
    const after = STATUSES.indexOf(j.status);
    if (after >= 1) {
      if (!j.challan_no) throw bad("Type the challan or document number.");
      if (!j.sent_date) throw bad("Type the date the pieces were sent.");
      if (j.expected_date && j.expected_date < j.sent_date) throw bad("The expected return date can't be before the send date.");
    }
    if (after >= 2) {
      if (!j.received_date) throw bad("Type the date the pieces came back.");
      if (j.sent_date && j.received_date < j.sent_date) throw bad("The received date can't be before the send date.");
      if (j.pieces_received === null || j.pieces_received < 0) throw bad("Type the pieces received back.");
      if (j.pieces_received > j.pieces_in) throw bad(`Pieces received back (${j.pieces_received}) can't be more than pieces sent (${j.pieces_in}).`);
    }
  }
  if (j.status === "done") {
    if (j.machined_ok === null) throw bad("Type the machined OK pieces.");
    const ok = j.machined_ok;
    const rej = j.rejected ?? 0;
    if (ok < 0 || rej < 0) throw bad("Pieces can't be negative.");
    const base = jobBase(j);
    if (ok + rej > base) throw bad(`Machined OK + rejected (${ok + rej}) can't be more than ${j.mode === "outsourced" ? "pieces received back" : "pieces in"} (${base}).`);
  }
}

/** Pieces in must fit what the lot has left: available = lot output − pieces in other jobs of the lot. */
export function checkAvailable(piecesIn: number, output: number, inOtherJobs: number) {
  const available = Math.max(0, output - inOtherJobs);
  if (piecesIn > available) throw bad(`Only ${available} piece(s) of this lot are available for machining (${output} out of the last stage, ${inOtherJobs} already in other jobs).`);
  return available;
}

/** Pieces of a job not accounted for: in − OK − rejected (outsourced: also pieces not returned), once done. */
export function jobLoss(j: Pick<JobState, "mode" | "status" | "pieces_in" | "pieces_received" | "machined_ok" | "rejected">) {
  const short = j.mode === "outsourced" && j.pieces_received !== null && STATUSES.indexOf(j.status) >= 2 ? j.pieces_in - j.pieces_received : 0;
  const unaccounted = j.status === "done" ? jobBase(j) - (j.machined_ok ?? 0) - (j.rejected ?? 0) : 0;
  return { not_returned: Math.max(0, short), unaccounted: Math.max(0, unaccounted) };
}

/** Overdue: sent to a vendor, not back yet, and the expected date has passed. */
export const isOverdue = (j: { mode: string; status: string; expected_date: string | null }, today: string) =>
  j.mode === "outsourced" && j.status === "sent" && !!j.expected_date && j.expected_date < today;

export type VendorStat = { vendor: string; jobs: number; at_vendor_jobs: number; pieces_at_vendor: number; overdue: number; returned_jobs: number; avg_turnaround_days: number | null; max_turnaround_days: number | null; pieces_sent: number; pieces_received: number; rejected: number };
/** Per vendor: jobs, pieces still out, overdue returns, and turnaround days (send → received) of returned jobs. */
export function vendorStats(
  jobs: { mode: string; status: string; vendor: string; pieces_in: number; pieces_received: number | null; rejected: number | null; sent_date: string | null; received_date: string | null; expected_date: string | null }[],
  today: string,
): VendorStat[] {
  const m = new Map<string, VendorStat & { days: number[] }>();
  for (const j of jobs) {
    if (j.mode !== "outsourced" || !j.vendor) continue;
    const k = codeKey(j.vendor);
    const v = m.get(k) ?? { vendor: j.vendor, jobs: 0, at_vendor_jobs: 0, pieces_at_vendor: 0, overdue: 0, returned_jobs: 0, avg_turnaround_days: null, max_turnaround_days: null, pieces_sent: 0, pieces_received: 0, rejected: 0, days: [] };
    v.jobs++;
    if (j.status === "sent") {
      v.at_vendor_jobs++;
      v.pieces_at_vendor += j.pieces_in;
      if (isOverdue(j, today)) v.overdue++;
    }
    if (j.status !== "open") v.pieces_sent += j.pieces_in;
    if ((j.status === "received" || j.status === "done") && j.sent_date && j.received_date) {
      v.returned_jobs++;
      v.days.push(Math.max(0, daysBetween(j.sent_date, j.received_date)));
      v.pieces_received += Number(j.pieces_received) || 0;
    }
    if (j.status === "done") v.rejected += Number(j.rejected) || 0;
    m.set(k, v);
  }
  return [...m.values()]
    .map(({ days, ...v }) => ({ ...v, avg_turnaround_days: days.length ? Math.round((days.reduce((s, d) => s + d, 0) / days.length) * 10) / 10 : null, max_turnaround_days: days.length ? Math.max(...days) : null }))
    .sort((a, b) => a.vendor.localeCompare(b.vendor));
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

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 100);
export const STATUS_LABEL: Record<Status, string> = { open: "Open", sent: "At vendor", received: "Received back", done: "Done" };

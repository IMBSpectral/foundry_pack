// Production Planning (Foundry OS app 04): customer demand, production orders, the weekly mould schedule,
// capacity, material requirement and plan vs actual. The approved plan is what other modules read.
// Shared by the server function and the app. No imports.
//
// Owns: Production Order ID (PO-YYYY-####) and Plan ID (PL-<Monday of the week>).
// Part numbers, weights and routes come from Product & Engineering (02); pattern layouts and cavities from
// Pattern & Tooling (03); moulds made from Moulding (06); moulds poured from Pouring (10).

export const PERMS = [
  { key: "plan.view", label: "See orders, demand, the schedule and plan vs actual", group: "Planning" },
  { key: "demand.edit", label: "Add, import and change customer demand", group: "Planning" },
  { key: "orders.edit", label: "Create and change production orders and priorities", group: "Planning" },
  { key: "plan.edit", label: "Edit the schedule (draft plans)", group: "Planning" },
  { key: "plan.approve", label: "Approve or reject plans", group: "Planning" },
];

export const ROLES = [
  { key: "manager", name: "Production manager", permissions: ["plan.view", "demand.edit", "orders.edit", "plan.edit", "plan.approve", "admin.audit"] },
  { key: "planner", name: "Planner", permissions: ["plan.view", "demand.edit", "orders.edit", "plan.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["plan.view"] },
];

export const SETTINGS: Record<string, string> = {
  four_eyes: "1",
  rev_scheme: "numbers",
  /** The production day starts at this hour (plant time). */
  day_start_hour: "7",
  /** Plant time zone, minutes from UTC (330 = UTC+5:30). */
  tz: "330",
  /** Capacity: empty means not set. */
  moulds_per_hour: "",
  hours_per_day: "",
  heats_per_day: "",
  kg_per_heat: "",
  shifts: "A,B",
};
export const CAPACITY_KEYS = ["moulds_per_hour", "hours_per_day", "heats_per_day", "kg_per_heat"] as const;

export const PRIORITIES = ["urgent", "high", "normal"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { urgent: "Urgent", high: "High", normal: "Normal" };
export const PRIORITY_RANK: Record<Priority, number> = { urgent: 0, high: 1, normal: 2 };
export const ORDER_STATUSES = ["open", "done", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const DEMAND_STATUSES = ["open", "ordered", "cancelled"] as const;
export type DemandStatus = (typeof DEMAND_STATUSES)[number];

/** Operation names of Product & Engineering's process route (read only here). */
export const ROUTE_LABELS: Record<string, string> = {
  moulding: "Moulding",
  core: "Core making",
  melting: "Melting",
  pouring: "Pouring",
  shakeout: "Shakeout & recovery",
  fettling: "Fettling",
  shot_blasting: "Shot blasting",
  heat_treatment: "Heat treatment",
  machining: "Machining",
  ndt: "NDT",
  final_inspection: "Final inspection",
  packing_dispatch: "Packing & dispatch",
};

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);

// ---------------- dates ----------------
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function cleanDate(v: unknown, label = "Date"): string {
  const s = str(v, 20);
  if (!isDate(s)) throw bad(`${label} must be a date (YYYY-MM-DD).`);
  return s;
}
export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86_400_000);
/** The production date: plant time (UTC + tz minutes), and before day_start_hour it is still the previous day. */
export function productionDate(nowMs: number, tzMin: number, dayStartHour = 7): string {
  const w = new Date(nowMs + tzMin * 60_000);
  if (w.getUTCHours() < dayStartHour) w.setUTCDate(w.getUTCDate() - 1);
  return w.toISOString().slice(0, 10);
}
/** Monday of the date's week. */
export function weekStart(date: string): string {
  const dow = new Date(date + "T00:00:00Z").getUTCDay(); // 0 = Sunday
  return addDays(date, -((dow + 6) % 7));
}
export const weekDays = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}
/** Settings as numbers, with fallbacks. */
export function settingNum(settings: Record<string, string>, key: string, fallback: number): number {
  const s = String(settings[key] ?? "").trim();
  const n = Number(s);
  return s !== "" && Number.isFinite(n) ? n : fallback;
}
export const todayFor = (settings: Record<string, string>, nowMs = Date.now()) => productionDate(nowMs, settingNum(settings, "tz", 330), settingNum(settings, "day_start_hour", 7));

// ---------------- identifiers ----------------
export const formatOrderId = (year: number, seq: number) => `PO-${year}-${String(seq).padStart(4, "0")}`;
/** The next sequence number for the year from the order ids already used. */
export function nextOrderSeq(ids: string[], year: number): number {
  let max = 0;
  const re = new RegExp(`^PO-${year}-(\\d+)$`, "i");
  for (const id of ids) {
    const m = re.exec(String(id).trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}
export const planIdFor = (weekStartDate: string) => `PL-${weekStartDate}`;
export const keyOf = (s: string) => String(s ?? "").trim().toUpperCase();

export function cleanPartNo(v: unknown, label = "Part number"): string {
  const s = str(v, 60).replace(/\s+/g, " ");
  if (!s) throw bad(`${label} is required.`);
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export function cleanQty(v: unknown, label = "Quantity"): number {
  const n = Number(String(v ?? "").trim());
  if (!Number.isInteger(n) || n < 1 || n > 10_000_000) throw bad(`${label} must be a whole number of pieces from 1 to 10,000,000.`);
  return n;
}
export function cleanCavities(v: unknown): number {
  const n = Number(String(v ?? "").trim());
  if (!Number.isInteger(n) || n < 1 || n > 200) throw bad("Cavities must be a whole number from 1 to 200.");
  return n;
}
export function cleanPriority(v: unknown): Priority {
  const s = str(v, 20) || "normal";
  if (!(PRIORITIES as readonly string[]).includes(s)) throw bad("Priority must be urgent, high or normal.");
  return s as Priority;
}

// ---------------- demand ----------------
export interface DemandInput {
  customer: string;
  part_no: string;
  qty: number;
  due_date: string;
  note: string;
}
export function cleanDemand(v: Record<string, unknown>): DemandInput {
  const customer = str(v.customer, 80);
  if (!customer) throw bad("Customer is required.");
  return { customer, part_no: cleanPartNo(v.part_no), qty: cleanQty(v.qty), due_date: cleanDate(normaliseDate(v.due_date), "Due date"), note: str(v.note, 300) };
}

/** YYYY-MM-DD as is; DD-MM-YYYY, DD/MM/YYYY and DD.MM.YYYY turned round. Anything else is returned unchanged. */
export function normaliseDate(v: unknown): string {
  const s = str(v, 20);
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  const y = /^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/.exec(s);
  if (y) return `${y[1]}-${y[2].padStart(2, "0")}-${y[3].padStart(2, "0")}`;
  return s;
}

/** Split one CSV line, honouring double quotes ("" inside quotes is a quote). */
export function splitCsvLine(line: string, sep = ","): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === sep) {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const HEADERS: Record<keyof Omit<DemandInput, "note"> | "note", string[]> = {
  customer: ["customer", "customer name", "customer_name", "client"],
  part_no: ["part_no", "part no", "part number", "part", "part_number", "item"],
  qty: ["qty", "quantity", "pieces", "pcs", "qty (pcs)"],
  due_date: ["due_date", "due date", "due", "delivery date", "required date"],
  note: ["note", "notes", "remarks", "po", "customer po"],
};
export const MAX_IMPORT_ROWS = 2000;

/** Demand CSV: a header row naming customer, part_no, qty and due_date (common aliases accepted). */
export function parseDemandCsv(textIn: string): { rows: DemandInput[]; errors: { line: number; message: string }[] } {
  const lines = String(textIn ?? "").replace(/^﻿/, "").split(/\r?\n/);
  const rows: DemandInput[] = [];
  const errors: { line: number; message: string }[] = [];
  const first = lines.findIndex((l) => l.trim() !== "");
  if (first < 0) return { rows, errors: [{ line: 1, message: "The file is empty." }] };
  const head = lines[first];
  const sep = head.includes("\t") ? "\t" : head.split(";").length > head.split(",").length ? ";" : ",";
  const cols = splitCsvLine(head, sep).map((h) => h.toLowerCase().replace(/\s+/g, " ").trim());
  const idx = Object.fromEntries(Object.entries(HEADERS).map(([k, names]) => [k, cols.findIndex((c) => names.includes(c))])) as Record<keyof DemandInput, number>;
  const missing = (["customer", "part_no", "qty", "due_date"] as const).filter((k) => idx[k] < 0);
  if (missing.length) return { rows, errors: [{ line: first + 1, message: `The header row needs these columns: ${missing.join(", ")}.` }] };
  for (let i = first + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    if (rows.length + errors.length >= MAX_IMPORT_ROWS) {
      errors.push({ line: i + 1, message: `Only ${MAX_IMPORT_ROWS} rows can be imported at once.` });
      break;
    }
    const cells = splitCsvLine(lines[i], sep);
    const get = (k: keyof DemandInput) => (idx[k] >= 0 ? cells[idx[k]] ?? "" : "");
    try {
      rows.push(cleanDemand({ customer: get("customer"), part_no: get("part_no"), qty: get("qty").replace(/,/g, ""), due_date: get("due_date"), note: get("note") }));
    } catch (e) {
      errors.push({ line: i + 1, message: (e as Error).message });
    }
  }
  return { rows, errors };
}

// ---------------- orders ----------------
/** Moulds needed to make the pieces with this many cavities for the part. */
export function mouldsNeeded(pieces: number, cavities: number): number {
  if (!(pieces > 0) || !(cavities > 0)) return 0;
  return Math.ceil(pieces / cavities);
}
export const isOverdue = (o: { status: string; due_date: string }, today: string) => o.status === "open" && !!o.due_date && o.due_date < today;

export type OrderLike = { order_id: string; priority: Priority | string; sort_order?: number | null; due_date: string };
/** Urgent first, then high, then normal; within a priority by sort order, then due date, then id. */
export function compareOrders(a: OrderLike, b: OrderLike): number {
  const ra = PRIORITY_RANK[a.priority as Priority] ?? 9;
  const rb = PRIORITY_RANK[b.priority as Priority] ?? 9;
  if (ra !== rb) return ra - rb;
  const sa = a.sort_order ?? 0;
  const sb = b.sort_order ?? 0;
  if (sa !== sb) return sa - sb;
  if (a.due_date !== b.due_date) return a.due_date < b.due_date ? -1 : 1;
  return a.order_id.localeCompare(b.order_id, undefined, { numeric: true });
}

/** Layouts from Pattern & Tooling's "patterns" read, filtered to those making the part, with its cavities. */
export type Layout = { pattern_code: string; description?: string; layout: { part_no: string; cavities: number }[]; total_cavities?: number; pair_group_id?: string | null; condition?: string };
export function layoutsForPart<T extends Layout>(patterns: T[], partNo: string): (T & { cavities: number })[] {
  const want = keyOf(partNo);
  return patterns.flatMap((p) => {
    const c = (Array.isArray(p.layout) ? p.layout : []).find((x) => keyOf(x.part_no) === want);
    return c ? [{ ...p, cavities: Number(c.cavities) }] : [];
  });
}

// ---------------- plans ----------------
/** One schedule line: moulds of an order on a date (and optionally a shift), with optional resources. */
export interface PlanLine {
  date: string;
  shift: string;
  order_id: string;
  part_no: string;
  pattern_code: string;
  cavities: number;
  moulds: number;
  line: string;
  furnace: string;
  team: string;
}
export interface PlanData {
  lines: PlanLine[];
  remarks: string;
}
export const PLAN_FIELDS: (keyof PlanData)[] = ["lines", "remarks"];
export const PLAN_JSON_FIELDS: (keyof PlanData)[] = ["lines"];
export const PLAN_LABELS: Record<keyof PlanData, string> = { lines: "Schedule", remarks: "Remarks" };
export const MAX_PLAN_LINES = 3000;

/** Structure check for draft lines sent by the app. Order details (part, pattern, cavities) are filled in by the server. */
export function cleanPlanLines(v: unknown, days: string[], shifts: string[]): { date: string; shift: string; order_id: string; moulds: number; line: string; furnace: string; team: string }[] {
  const list = Array.isArray(v) ? v : [];
  if (list.length > MAX_PLAN_LINES) throw bad(`A plan can have at most ${MAX_PLAN_LINES} lines.`);
  const seen = new Set<string>();
  const out = [];
  for (const x of list as Record<string, unknown>[]) {
    const moulds = Number(x?.moulds ?? 0);
    if (!Number.isInteger(moulds) || moulds < 0 || moulds > 100_000) throw bad("Moulds must be a whole number from 0 to 100,000.");
    if (!moulds) continue;
    const date = str(x?.date, 20);
    if (!days.includes(date)) throw bad(`${date || "A line"} is not in this plan's week.`);
    const order_id = str(x?.order_id, 40);
    if (!order_id) throw bad("Every schedule line needs a production order.");
    const shift = str(x?.shift, 20);
    if (shift && !shifts.includes(shift)) throw bad(`Shift must be one of: ${shifts.join(", ")} (or the whole day).`);
    const k = `${date}|${keyOf(order_id)}|${shift}`;
    if (seen.has(k)) throw bad(`${order_id} is in the schedule twice on ${date}${shift ? ` shift ${shift}` : ""}. Put it on one row.`);
    seen.add(k);
    out.push({ date, shift, order_id, moulds, line: str(x?.line, 40), furnace: str(x?.furnace, 40), team: str(x?.team, 60) });
  }
  return out.sort((a, b) => (a.date === b.date ? a.order_id.localeCompare(b.order_id) : a.date < b.date ? -1 : 1));
}

/** Grid rows (one per order + shift) from lines, and back. Resources belong to the row. */
export type GridRow = { key: string; order_id: string; shift: string; line: string; furnace: string; team: string; cells: Record<string, number> };
export function linesToRows(lines: Pick<PlanLine, "date" | "shift" | "order_id" | "moulds" | "line" | "furnace" | "team">[]): GridRow[] {
  const rows = new Map<string, GridRow>();
  for (const l of lines) {
    const key = `${keyOf(l.order_id)}|${l.shift ?? ""}`;
    let r = rows.get(key);
    if (!r) rows.set(key, (r = { key, order_id: l.order_id, shift: l.shift ?? "", line: l.line ?? "", furnace: l.furnace ?? "", team: l.team ?? "", cells: {} }));
    r.cells[l.date] = (r.cells[l.date] ?? 0) + (Number(l.moulds) || 0);
    if (!r.line && l.line) r.line = l.line;
    if (!r.furnace && l.furnace) r.furnace = l.furnace;
    if (!r.team && l.team) r.team = l.team;
  }
  return [...rows.values()];
}
export function rowsToLines(rows: GridRow[], days: string[]) {
  return rows.flatMap((r) => days.filter((d) => (Number(r.cells[d]) || 0) > 0).map((d) => ({ date: d, shift: r.shift, order_id: r.order_id, moulds: Number(r.cells[d]), line: r.line, furnace: r.furnace, team: r.team })));
}

export const piecesOf = (l: Pick<PlanLine, "moulds" | "cavities">) => (Number(l.moulds) || 0) * (Number(l.cavities) || 0);

// ---------------- capacity and material ----------------
export type PartInfo = { gross_wt?: number | null; material_code?: string | null };
export type Capacity = { mouldsPerDay: number | null; kgPerDay: number | null; kgPerHeat: number | null; heatsPerDay: number | null };
export function capacityFrom(settings: Record<string, string>): Capacity {
  const n = (k: string) => {
    const v = settingNum(settings, k, NaN);
    return Number.isFinite(v) && v > 0 ? v : null;
  };
  const mph = n("moulds_per_hour");
  const hpd = n("hours_per_day");
  const hpdFurnace = n("heats_per_day");
  const kph = n("kg_per_heat");
  return {
    mouldsPerDay: mph && hpd ? Math.round(mph * hpd) : null,
    heatsPerDay: hpdFurnace,
    kgPerHeat: kph,
    kgPerDay: hpdFurnace && kph ? hpdFurnace * kph : null,
  };
}
const round1 = (n: number) => Math.round(n * 10) / 10;

export type DayLoad = { date: string; moulds: number; pieces: number; kg: number; missingWeight: string[]; heats: number | null; mouldCap: number | null; kgCap: number | null; mouldPct: number | null; kgPct: number | null; overMoulds: boolean; overFurnace: boolean };
/** Load per day against capacity. Metal ≈ pieces × gross weight of the part (parts without a weight are listed). */
export function capacityLoad(lines: Pick<PlanLine, "date" | "part_no" | "moulds" | "cavities">[], parts: Record<string, PartInfo>, cap: Capacity, days: string[]): DayLoad[] {
  return days.map((date) => {
    const ls = lines.filter((l) => l.date === date);
    const moulds = ls.reduce((s, l) => s + (Number(l.moulds) || 0), 0);
    const pieces = ls.reduce((s, l) => s + piecesOf(l), 0);
    const missing = new Set<string>();
    let kg = 0;
    for (const l of ls) {
      const w = Number(parts[keyOf(l.part_no)]?.gross_wt);
      if (w > 0) kg += piecesOf(l) * w;
      else missing.add(l.part_no);
    }
    kg = round1(kg);
    return {
      date,
      moulds,
      pieces,
      kg,
      missingWeight: [...missing],
      heats: cap.kgPerHeat ? Math.ceil(kg / cap.kgPerHeat) : null,
      mouldCap: cap.mouldsPerDay,
      kgCap: cap.kgPerDay,
      mouldPct: cap.mouldsPerDay ? Math.round((moulds / cap.mouldsPerDay) * 100) : null,
      kgPct: cap.kgPerDay ? Math.round((kg / cap.kgPerDay) * 100) : null,
      overMoulds: !!cap.mouldsPerDay && moulds > cap.mouldsPerDay,
      overFurnace: !!cap.kgPerDay && kg > cap.kgPerDay,
    };
  });
}

export type GradeNeed = { grade: string; pieces: number; kg: number; parts: string[]; missingWeight: string[] };
/** Metal needed per material grade ≈ pieces × part gross weight. */
export function materialByGrade(lines: Pick<PlanLine, "part_no" | "moulds" | "cavities">[], parts: Record<string, PartInfo>): GradeNeed[] {
  const by = new Map<string, GradeNeed>();
  for (const l of lines) {
    const p = parts[keyOf(l.part_no)];
    const grade = str(p?.material_code) || "Unknown grade";
    let g = by.get(grade);
    if (!g) by.set(grade, (g = { grade, pieces: 0, kg: 0, parts: [], missingWeight: [] }));
    const pcs = piecesOf(l);
    g.pieces += pcs;
    if (!g.parts.includes(l.part_no)) g.parts.push(l.part_no);
    const w = Number(p?.gross_wt);
    if (w > 0) g.kg += pcs * w;
    else if (!g.missingWeight.includes(l.part_no)) g.missingWeight.push(l.part_no);
  }
  return [...by.values()].map((g) => ({ ...g, kg: round1(g.kg) })).sort((a, b) => b.kg - a.kg || a.grade.localeCompare(b.grade));
}

/**
 * Fill free moulding capacity with the remaining moulds of open orders, most urgent first.
 * `used` is the moulds already on each day. Returns the moulds to add per day and order.
 */
export function suggestSchedule(orders: (OrderLike & { remaining: number })[], days: string[], used: Record<string, number>, capPerDay: number): { date: string; order_id: string; moulds: number }[] {
  if (!(capPerDay > 0)) return [];
  const free = Object.fromEntries(days.map((d) => [d, Math.max(0, capPerDay - (used[d] ?? 0))]));
  const out: { date: string; order_id: string; moulds: number }[] = [];
  for (const o of [...orders].sort(compareOrders)) {
    let left = Math.max(0, Math.floor(o.remaining));
    for (const d of days) {
      if (!left) break;
      const take = Math.min(left, free[d]);
      if (take > 0) {
        out.push({ date: d, order_id: o.order_id, moulds: take });
        free[d] -= take;
        left -= take;
      }
    }
  }
  return out;
}

// ---------------- plan vs actual ----------------
export type Moulded = { date: string; part_no: string; moulds: number };
export type Pour = { pour_id?: string; date: string; moulds_poured: number; moulds_scrapped?: number; lines: { part_no: string; cavities?: number; estimated_pieces?: number }[] };
export type PvaRow = {
  date: string;
  part_no: string;
  planned_moulds: number;
  planned_pieces: number;
  moulded: number | null;
  poured: number | null;
  est_pieces: number | null;
  gap_moulded: number | null;
  gap_poured: number | null;
};
/**
 * Planned moulds per day and part against moulds made (06) and poured (10). A pour of a pair pattern counts
 * its moulds for each part in it. null means the source isn't connected (not zero).
 */
export function mergePlanActual(planned: Pick<PlanLine, "date" | "part_no" | "moulds" | "cavities">[], moulded: Moulded[] | null, pours: Pour[] | null): PvaRow[] {
  const rows = new Map<string, PvaRow>();
  const row = (date: string, part: string) => {
    const k = `${date}|${keyOf(part)}`;
    let r = rows.get(k);
    if (!r) rows.set(k, (r = { date, part_no: part, planned_moulds: 0, planned_pieces: 0, moulded: moulded ? 0 : null, poured: pours ? 0 : null, est_pieces: pours ? 0 : null, gap_moulded: null, gap_poured: null }));
    return r;
  };
  for (const l of planned) {
    const r = row(l.date, l.part_no);
    r.planned_moulds += Number(l.moulds) || 0;
    r.planned_pieces += piecesOf(l);
  }
  for (const m of moulded ?? []) {
    if (!isDate(m.date) || !m.part_no) continue;
    const r = row(m.date, m.part_no);
    r.moulded = (r.moulded ?? 0) + (Number(m.moulds) || 0);
  }
  for (const p of pours ?? []) {
    if (!isDate(p.date)) continue;
    const seen = new Set<string>();
    for (const l of p.lines ?? []) {
      if (!l?.part_no) continue;
      const r = row(p.date, l.part_no);
      if (!seen.has(keyOf(l.part_no))) r.poured = (r.poured ?? 0) + (Number(p.moulds_poured) || 0);
      seen.add(keyOf(l.part_no));
      r.est_pieces = (r.est_pieces ?? 0) + (Number(l.estimated_pieces) || 0);
    }
  }
  return [...rows.values()]
    .map((r) => ({ ...r, gap_moulded: r.moulded === null ? null : r.moulded - r.planned_moulds, gap_poured: r.poured === null ? null : r.poured - r.planned_moulds }))
    .sort((a, b) => (a.date === b.date ? a.part_no.localeCompare(b.part_no, undefined, { numeric: true }) : a.date < b.date ? -1 : 1));
}

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);

// Customer & Order (Foundry OS app 01): the customer master, sales orders and their lines, approval and
// amendments (kit change control), delivery schedules, and the balance still to dispatch per line.
// Shared by the server function and the app. No imports.
//
// Owns: Customer ID (CU-####) and Order ID (SO-YYYY-####). Reads approved parts from Product & Engineering
// (02) and dispatched pieces from Finished Goods & Dispatch (17); both links are optional.
//
// Quantities are pieces ordered and pieces dispatched. Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "customers.view", label: "See customers", group: "Customers" },
  { key: "customers.edit", label: "Add and edit customers", group: "Customers" },
  { key: "orders.view", label: "See sales orders", group: "Sales orders" },
  { key: "orders.edit", label: "Enter, amend and import orders and delivery schedules", group: "Sales orders" },
  { key: "orders.approve", label: "Approve, reject, close and cancel orders", group: "Sales orders" },
];

export const ROLES = [
  { key: "manager", name: "Sales manager", permissions: ["customers.view", "customers.edit", "orders.view", "orders.edit", "orders.approve", "admin.audit"] },
  { key: "user", name: "Sales user", permissions: ["customers.view", "customers.edit", "orders.view", "orders.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["customers.view", "orders.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23). */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** "1": someone other than the person who entered or amended an order approves it. */
  four_eyes: "1",
  /** Amendment numbers: "numbers" (1, 2, 3…) or "letters" (A, B, C…). */
  rev_scheme: "numbers",
  payment_terms: "Advance, 30 days, 45 days, 60 days, 90 days",
  /** "1": every order line's part must be an approved part in Product & Engineering. */
  require_part_link: "0",
  /** Lines due within this many days show as "due soon". */
  due_soon_days: "7",
  currency: "INR",
  /** "1": historic entry for go-live data migration. Admins may enter an order with an earlier order date. */
  allow_backdate: "0",
};

export const LIMITS = { qty: 1_000_000, price: 100_000_000, lines: 200, contacts: 10, importRows: 1000, rangeDays: 92 };
export const PRIORITIES = ["urgent", "high", "normal"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_LABEL: Record<Priority, string> = { urgent: "Urgent", high: "High", normal: "Normal" };
export const CUSTOMER_STATUSES = ["active", "on_hold", "inactive"] as const;
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export const CUSTOMER_STATUS_LABEL: Record<CustomerStatus, string> = { active: "Active", on_hold: "On hold", inactive: "Inactive" };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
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
/** A money amount, at most 2 decimals; null when optional and empty. */
export function cleanMoney(v: unknown, label: string, optional = true): number | null {
  if (blank(v)) {
    if (optional) return null;
    throw bad(`${label} is required.`);
  }
  const n = Number(String(v).trim().replace(/,/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > LIMITS.price) throw bad(`${label} must be a number from 0 to ${LIMITS.price.toLocaleString("en")}.`);
  if (Math.round(n * 100) / 100 !== n) throw bad(`${label} can have at most 2 decimals.`);
  return n;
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
export function dayConfig(settings: Record<string, string | undefined>) {
  const h = Number(settings.day_start_hour);
  const tz = Number(settings.tz);
  return { startHour: Number.isInteger(h) && h >= 0 && h <= 23 ? h : 7, tz: Number.isInteger(tz) && tz >= -720 && tz <= 840 ? tz : 330 };
}
/** The production date an instant belongs to (07:00 start in India: 06:59 on 10 Dec is still 9 Dec). */
export function productionDate(atMs: number, tzMinutes = 330, startHour = 7): string {
  return new Date(atMs + tzMinutes * 60_000 - startHour * 3_600_000).toISOString().slice(0, 10);
}

// ---- identifiers ----
function nextSeq(prefix: string, existing: string[], width: number) {
  let max = 0;
  for (const id of existing) {
    if (!id?.startsWith(prefix)) continue;
    const n = Number(id.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return prefix + String(max + 1).padStart(width, "0");
}
/** CU-0001, CU-0002 … */
export const nextCustomerId = (existing: string[]) => nextSeq("CU-", existing, 4);
/** SO-2026-0001 … numbered per year of the order's production date. */
export const nextOrderId = (date: string, existing: string[]) => nextSeq(`SO-${date.slice(0, 4)}-`, existing, 4);

// ---- customers ----
export type Contact = { name: string; role: string; phone: string; email: string };
export type CustomerData = {
  code: string;
  name: string;
  tax_id: string;
  billing_address: string;
  shipping_address: string;
  contacts: Contact[];
  payment_terms: string;
  status: CustomerStatus;
  notes: string;
};
export function cleanCustomerCode(v: unknown): string {
  const s = str(v, 20).toUpperCase();
  if (!s) throw bad("Customer code is required.");
  if (!/^[A-Z0-9][A-Z0-9._-]*$/.test(s)) throw bad("Customer code can only use letters, digits and . _ -");
  return s;
}
/** GSTIN (India) when it looks like one, otherwise any tax ID of letters, digits, spaces and - / */
export function cleanTaxId(v: unknown): string {
  const s = str(v, 30).toUpperCase();
  if (!s) return "";
  if (!/^[A-Z0-9][A-Z0-9 /-]*$/.test(s)) throw bad("Tax ID can only use letters, digits, spaces and - /");
  if (/^\d{2}[A-Z]/.test(s) && s.length === 15 && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(s)) throw bad("That GSTIN isn't in the right format (e.g. 27ABCDE1234F1Z5).");
  return s;
}
export function cleanContacts(v: unknown): Contact[] {
  const out: Contact[] = [];
  for (const x of (Array.isArray(v) ? v : []).slice(0, LIMITS.contacts)) {
    const c = { name: str((x as Contact)?.name, 80), role: str((x as Contact)?.role, 60), phone: str((x as Contact)?.phone, 30), email: str((x as Contact)?.email, 120).toLowerCase() };
    if (!c.name && !c.phone && !c.email) continue;
    if (!c.name) throw bad("Every contact needs a name.");
    if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) throw bad(`${c.email} isn't a valid email address.`);
    if (c.phone && !/^[0-9+()\s-]{5,30}$/.test(c.phone)) throw bad(`${c.phone} isn't a valid phone number.`);
    out.push(c);
  }
  return out;
}
export function cleanCustomer(v: Record<string, unknown>, terms: string[] = []): CustomerData {
  const name = str(v.name, 120);
  if (!name) throw bad("Customer name is required.");
  const payment_terms = str(v.payment_terms, 60);
  if (payment_terms && terms.length && !terms.includes(payment_terms)) throw bad(`Payment terms must be one of: ${terms.join(", ")}.`);
  const status = (blank(v.status) ? "active" : String(v.status)) as CustomerStatus;
  if (!CUSTOMER_STATUSES.includes(status)) throw bad("Status must be active, on hold or inactive.");
  return {
    code: cleanCustomerCode(v.code),
    name,
    tax_id: cleanTaxId(v.tax_id),
    billing_address: str(v.billing_address, 500),
    shipping_address: str(v.shipping_address, 500),
    contacts: cleanContacts(v.contacts),
    payment_terms,
    status,
    notes: str(v.notes, 1000),
  };
}

// ---- order lines ----
export type OrderLine = { line: number; part_no: string; from_product: boolean; qty: number; price: number | null; due_date: string; priority: Priority };
export type OrderData = { customer_id: string; customer_name: string; po_no: string; po_date: string | null; notes: string; lines: OrderLine[] };
export const ORDER_FIELDS = ["customer_id", "customer_name", "po_no", "po_date", "notes", "lines"];
export const ORDER_JSON_FIELDS = ["lines"];
export const FIELD_LABELS: Record<string, string> = { customer_id: "Customer", customer_name: "Customer name", po_no: "Customer PO", po_date: "PO date", notes: "Notes", lines: "Lines" };

export function cleanPartNo(v: unknown): string {
  const s = str(v, 60).replace(/\s+/g, " ");
  if (!s) throw bad("Part number is required.");
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`Part number ${s} can only use letters, digits, spaces and . _ / -`);
  return s;
}
export function cleanPriority(v: unknown): Priority {
  const s = (blank(v) ? "normal" : String(v).trim().toLowerCase()) as Priority;
  if (!PRIORITIES.includes(s)) throw bad("Priority must be urgent, high or normal.");
  return s;
}

/**
 * Check order lines. A line keeps its number when it already had one on this order (so dispatches and
 * schedules stay attached through amendments); new lines get the next number after every number ever used.
 */
export function cleanLines(v: unknown, usedNumbers: number[] = []): OrderLine[] {
  const list = Array.isArray(v) ? v : [];
  if (!list.length) throw bad("Add at least one line.");
  if (list.length > LIMITS.lines) throw bad(`An order can have at most ${LIMITS.lines} lines.`);
  const used = new Set(usedNumbers);
  let next = Math.max(0, ...usedNumbers);
  const seen = new Set<number>();
  const out: OrderLine[] = [];
  list.forEach((x: Record<string, unknown>, i) => {
    const at = `Line ${i + 1}`;
    const part_no = cleanPartNo(x?.part_no);
    const qty = cleanInt(x?.qty, `${at}: quantity (pieces)`, 1, LIMITS.qty) as number;
    const price = cleanMoney(x?.price, `${at}: price`);
    const due_date = cleanDate(x?.due_date, `${at}: due date`);
    const priority = cleanPriority(x?.priority);
    const n = Number(x?.line);
    let line: number;
    if (Number.isInteger(n) && used.has(n) && !seen.has(n)) line = n;
    else line = ++next;
    seen.add(line);
    out.push({ line, part_no, from_product: x?.from_product === true, qty, price, due_date, priority });
  });
  return out.sort((a, b) => a.line - b.line);
}

export const orderValue = (lines: Pick<OrderLine, "qty" | "price">[]) => Math.round(lines.reduce((s, l) => s + l.qty * (l.price ?? 0), 0) * 100) / 100;

// ---- dispatched pieces and the balance ----
/**
 * Dispatches name the order and part, not the line. Pieces dispatched for a part are given to that part's
 * lines in due-date order, each up to its quantity; anything over the order goes on the last line (so an
 * over-dispatch shows instead of disappearing).
 */
export function allocateDispatched(lines: Pick<OrderLine, "line" | "part_no" | "qty" | "due_date">[], dispatchedByPart: Record<string, number>): Map<number, number> {
  const out = new Map<number, number>();
  const byPart = new Map<string, typeof lines>();
  for (const l of lines) {
    out.set(l.line, 0);
    const k = codeKey(l.part_no);
    byPart.set(k, [...(byPart.get(k) ?? []), l]);
  }
  for (const [k, ls] of byPart) {
    let left = Math.max(0, Math.trunc(Number(dispatchedByPart[k]) || 0));
    const sorted = [...ls].sort((a, b) => (a.due_date === b.due_date ? a.line - b.line : a.due_date.localeCompare(b.due_date)));
    sorted.forEach((l, i) => {
      const take = i === sorted.length - 1 ? left : Math.min(left, l.qty);
      out.set(l.line, take);
      left -= take;
    });
  }
  return out;
}
/** Pieces still to dispatch. When dispatches aren't known (Dispatch not connected) the whole quantity is still due. */
export const lineBalance = (qty: number, dispatched: number | null) => (dispatched === null ? qty : Math.max(0, qty - dispatched));

export type DueBucket = "overdue" | "due_soon" | "later";
export function dueBucket(due: string, today: string, soonDays: number): DueBucket {
  if (due < today) return "overdue";
  if (daysBetween(today, due) < Math.max(0, soonDays)) return "due_soon";
  return "later";
}

// ---- delivery schedules ----
export type ScheduleEntry = { date: string; qty: number };
/** A line's delivery schedule: each date once, pieces ≥ 1, and no more pieces than the line. */
export function cleanSchedule(v: unknown, lineQty: number): ScheduleEntry[] {
  const out: ScheduleEntry[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, 100)) {
    if (blank((x as ScheduleEntry)?.date) && blank((x as ScheduleEntry)?.qty)) continue;
    const date = cleanDate((x as ScheduleEntry)?.date, "Schedule date");
    const qty = cleanInt((x as ScheduleEntry)?.qty, `Pieces on ${date}`, 1, LIMITS.qty) as number;
    if (seen.has(date)) throw bad(`${date} is listed twice. Put its pieces on one row.`);
    seen.add(date);
    out.push({ date, qty });
  }
  const total = out.reduce((s, e) => s + e.qty, 0);
  if (total > lineQty) throw bad(`The schedule has ${total} pieces but the line is for ${lineQty}.`);
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
export const scheduledTotal = (s: ScheduleEntry[]) => s.reduce((t, e) => t + e.qty, 0);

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
/** Parse RFC 4180 CSV into rows of cells (quotes, doubled quotes, commas and line breaks inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let quoted = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"' && cur === "") quoted = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** Columns of the order import file. */
export const IMPORT_COLUMNS = ["customer", "po_no", "po_date", "part_no", "qty", "price", "due_date", "priority"] as const;
const HEADER_ALIASES: Record<string, (typeof IMPORT_COLUMNS)[number]> = {
  customer: "customer", customer_code: "customer", customer_id: "customer",
  po: "po_no", po_no: "po_no", po_number: "po_no", customer_po: "po_no",
  po_date: "po_date",
  part: "part_no", part_no: "part_no", part_number: "part_no",
  qty: "qty", quantity: "qty", pieces: "qty",
  price: "price", rate: "price", unit_price: "price",
  due: "due_date", due_date: "due_date",
  priority: "priority",
};
export type ImportLine = { row: number; part_no: string; qty: number; price: number | null; due_date: string; priority: Priority };
export type ImportOrder = { customer: string; po_no: string; po_date: string | null; lines: ImportLine[] };
/**
 * Turn an order CSV into draft orders: one order per customer and PO number (rows without a PO number make
 * one order per customer). Every row is checked; errors name the row number in the file (header = row 1).
 */
export function groupImport(table: string[][]): { orders: ImportOrder[]; errors: { row: number; error: string }[] } {
  const errors: { row: number; error: string }[] = [];
  if (table.length < 2) return { orders: [], errors: [{ row: 1, error: "The file needs a header row and at least one order line." }] };
  const head = table[0].map((h) => HEADER_ALIASES[h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")]);
  for (const need of ["customer", "part_no", "qty", "due_date"] as const) if (!head.includes(need)) errors.push({ row: 1, error: `Column "${need}" is missing.` });
  if (errors.length) return { orders: [], errors };
  if (table.length - 1 > LIMITS.importRows) return { orders: [], errors: [{ row: 1, error: `Import at most ${LIMITS.importRows} lines at a time.` }] };
  const orders = new Map<string, ImportOrder>();
  table.slice(1).forEach((cells, i) => {
    const row = i + 2;
    const get = (k: (typeof IMPORT_COLUMNS)[number]) => {
      const at = head.indexOf(k);
      return at >= 0 ? (cells[at] ?? "").trim() : "";
    };
    try {
      const customer = get("customer").toUpperCase();
      if (!customer) throw bad("Customer is required.");
      const po_no = str(get("po_no"), 60);
      const po_date = get("po_date") ? cleanDate(get("po_date"), "PO date") : null;
      const line: ImportLine = {
        row,
        part_no: cleanPartNo(get("part_no")),
        qty: cleanInt(get("qty"), "Quantity (pieces)", 1, LIMITS.qty) as number,
        price: cleanMoney(get("price"), "Price"),
        due_date: cleanDate(get("due_date"), "Due date"),
        priority: cleanPriority(get("priority")),
      };
      const key = `${customer}|${po_no.toUpperCase()}`;
      const o = orders.get(key) ?? { customer, po_no, po_date, lines: [] };
      if (!o.po_date && po_date) o.po_date = po_date;
      if (o.lines.length >= LIMITS.lines) throw bad(`An order can have at most ${LIMITS.lines} lines.`);
      o.lines.push(line);
      orders.set(key, o);
    } catch (e) {
      errors.push({ row, error: (e as Error).message });
    }
  });
  return { orders: [...orders.values()], errors };
}

export const parseList = (s: string | undefined) => [...new Set(String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean))].slice(0, 50);

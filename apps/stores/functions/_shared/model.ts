// Raw Material & Stores (Foundry OS app 05): suppliers, materials, purchase requests and orders, goods receipt,
// incoming inspection, material batches, issues to production, the stock ledger and reorder alerts.
// Shared by the server function and the app. No imports.
//
// Owns: GRN (GRN-YYYY-####), Issue (IS-YYYY-####) and material batches (<GRN>-<line>, e.g. GRN-2026-0001-1).
// Purchase requests (PRQ-YYYY-####) and purchase orders (PUR-YYYY-####) are internal to this app; "PO-YYYY-####"
// belongs to Production Planning's production orders, so purchase orders use PUR- to avoid a clash.
//
// Stock rules: only the accepted quantity of an inspected batch enters stock, and stock can never go negative.
// The stock ledger (one row per movement) is the only source of on-hand quantities.

export const PERMS = [
  { key: "stores.view", label: "See stock, batches, receipts, issues and purchasing", group: "Stores" },
  { key: "stores.edit", label: "Record receipts, inspections and issues; raise requests and orders; keep masters", group: "Stores" },
  { key: "stores.approve", label: "Approve requests and orders, correct stock counts, cancel issues", group: "Stores" },
];

export const ROLES = [
  { key: "manager", name: "Stores manager", permissions: ["stores.view", "stores.edit", "stores.approve", "admin.audit"] },
  { key: "user", name: "Storekeeper", permissions: ["stores.view", "stores.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["stores.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23): 7 means a day runs 07:00–07:00. */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** "1": someone else must approve a request or order that you raised. */
  four_eyes: "1",
  departments: "Melting, Moulding, Core shop, Maintenance, Fettling, Lab, Other",
  uoms: "kg, t, nos, L, m, bag",
  /** How much more than ordered a receipt may bring in, in percent of the order line (weighbridge differences). */
  grn_tolerance_pct: "5",
  /** "1": historic entry for go-live data migration. Admins may back-date purchase requests, purchase orders and
   *  the stock receipt at inspection (never before the record they depend on). */
  allow_backdate: "0",
};

export const CATEGORIES = ["scrap", "pig_iron", "ferro_alloys", "sand", "binder", "consumables", "spares"] as const;
export type Category = (typeof CATEGORIES)[number];
export const CATEGORY_LABEL: Record<Category, string> = {
  scrap: "Scrap",
  pig_iron: "Pig iron",
  ferro_alloys: "Ferro-alloys",
  sand: "Sand",
  binder: "Binder",
  consumables: "Consumables",
  spares: "Spares",
};

export const LIMITS = { qty: 10_000_000, rate: 100_000_000, rangeDays: 366, readRangeDays: 92, lines: 50 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";

/** Quantities keep three decimals (kg to the gram); this avoids floating-point dust in sums. */
export const round3 = (n: number) => Math.round((Number(n) || 0) * 1000) / 1000;

/** Material and supplier codes: letters, digits, spaces and . _ / - */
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

/** A quantity (up to 3 decimals). min is exclusive when positive is set. */
export function cleanQty(v: unknown, label: string, opts: { optional?: boolean; allowZero?: boolean; max?: number } = {}): number | null {
  if (blank(v)) {
    if (opts.optional) return null;
    throw bad(`${label} is required.`);
  }
  const n = Number(String(v).trim());
  if (!Number.isFinite(n)) throw bad(`${label} must be a number.`);
  if (n < 0 || (!opts.allowZero && n === 0)) throw bad(`${label} must be more than 0.`);
  if (n > (opts.max ?? LIMITS.qty)) throw bad(`${label} can't be above ${(opts.max ?? LIMITS.qty).toLocaleString("en")}.`);
  if (Math.abs(round3(n) - n) > 1e-9) throw bad(`${label} can have at most 3 decimals.`);
  return round3(n);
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

// ---- identifiers ----
/** Next yearly number: GRN-2026-0001, IS-2026-0002 … The year comes from the production date. */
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
/** A material batch is the receipt line it came in on: GRN-2026-0001-1, -2 … */
export const batchId = (grnId: string, line: number) => `${grnId}-${line}`;

// ---- masters ----
export type MaterialInput = { code: string; description: string; uom: string; category: Category; reorder_level: number; grade_code: string };
export function cleanMaterial(v: Record<string, unknown>, uoms: string[]): MaterialInput {
  const code = cleanCode(v.code, "Material code");
  const description = str(v.description, 200);
  if (!description) throw bad("Description is required.");
  const uom = str(v.uom, 12);
  if (!uom) throw bad("Unit of measure is required.");
  if (uoms.length && !uoms.includes(uom)) throw bad(`Unit must be one of: ${uoms.join(", ")}.`);
  const category = str(v.category, 20) as Category;
  if (!CATEGORIES.includes(category)) throw bad(`Category must be one of: ${CATEGORIES.map((c) => CATEGORY_LABEL[c]).join(", ")}.`);
  const reorder_level = cleanQty(v.reorder_level, "Reorder level", { optional: true, allowZero: true }) ?? 0;
  const grade_code = blank(v.grade_code) ? "" : cleanCode(v.grade_code, "Grade");
  return { code, description, uom, category, reorder_level, grade_code };
}

export type SupplierInput = { code: string; name: string; approved: boolean; materials: string[]; contact: string; phone: string; email: string; address: string; notes: string };
export function cleanSupplier(v: Record<string, unknown>): SupplierInput {
  const code = cleanCode(v.code, "Supplier code");
  const name = str(v.name, 120);
  if (!name) throw bad("Supplier name is required.");
  const list = Array.isArray(v.materials) ? v.materials : String(v.materials ?? "").split(",");
  const seen = new Set<string>();
  const materials: string[] = [];
  for (const m of list.slice(0, 200)) {
    if (blank(m)) continue;
    const c = cleanCode(m, "Material code");
    if (seen.has(codeKey(c))) continue;
    seen.add(codeKey(c));
    materials.push(c);
  }
  const email = str(v.email, 120);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw bad("Enter a valid email address or leave it empty.");
  return { code, name, approved: v.approved === true || v.approved === "1" || v.approved === 1, materials, contact: str(v.contact, 80), phone: str(v.phone, 40), email, address: str(v.address, 300), notes: str(v.notes, 1000) };
}

// ---- purchasing ----
export type PrStatus = "open" | "approved" | "rejected" | "ordered" | "closed";
export type PoStatus = "draft" | "approved" | "received" | "closed" | "cancelled";
export const PR_FLOW: Record<PrStatus, PrStatus[]> = { open: ["approved", "rejected"], approved: ["ordered", "closed"], rejected: [], ordered: ["closed"], closed: [] };
export const PO_FLOW: Record<PoStatus, PoStatus[]> = { draft: ["approved", "cancelled"], approved: ["received", "closed", "cancelled"], received: ["closed"], closed: [], cancelled: [] };
export const canMove = <S extends string>(flow: Record<S, S[]>, from: S, to: S) => (flow[from] ?? []).includes(to);

/** The four-eyes rule: with it on, the person who raised a record can't approve it. Returns the reason or null. */
export function fourEyesBlock(fourEyes: boolean, raisedBy: string | null | undefined, approver: string): string | null {
  if (fourEyes && raisedBy && raisedBy === approver) return "Someone else must approve what you raised (four-eyes rule in Settings).";
  return null;
}

export type PoLine = { line: number; material_code: string; qty: number; rate: number | null; pr_id: string | null };
/** Order lines: a material once per order, quantity > 0, optional rate and request. */
export function cleanPoLines(v: unknown): PoLine[] {
  const out: PoLine[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, LIMITS.lines)) {
    const r = (x ?? {}) as Record<string, unknown>;
    if (blank(r.material_code)) continue;
    const material_code = cleanCode(r.material_code, "Material code");
    if (seen.has(codeKey(material_code))) throw bad(`${material_code} is on the order twice. Put it on one line.`);
    seen.add(codeKey(material_code));
    const qty = cleanQty(r.qty, `Quantity of ${material_code}`) as number;
    const rate = cleanQty(r.rate, `Rate of ${material_code}`, { optional: true, allowZero: true, max: LIMITS.rate });
    const pr_id = blank(r.pr_id) ? null : str(r.pr_id, 20);
    out.push({ line: out.length + 1, material_code, qty, rate, pr_id });
  }
  if (!out.length) throw bad("Add at least one material to the order.");
  return out;
}

/** How much of each order line has come in, and what is left. Received counts the whole receipt (before inspection). */
export function poBalance(lines: PoLine[], receipts: { material_code: string; qty: number }[]) {
  return lines.map((l) => {
    const received = round3(receipts.filter((r) => codeKey(r.material_code) === codeKey(l.material_code)).reduce((s, r) => s + (Number(r.qty) || 0), 0));
    return { ...l, received, remaining: round3(Math.max(0, l.qty - received)) };
  });
}
export const poFullyReceived = (bal: { qty: number; received: number }[]) => bal.length > 0 && bal.every((l) => l.received >= l.qty - 1e-9);

/** A receipt may not bring in more than the order line's remainder plus the tolerance. */
export function checkReceipt(material: string, qty: number, line: { qty: number; received: number }, tolerancePct: number): void {
  const allowed = round3(line.qty * (1 + Math.max(0, tolerancePct) / 100) - line.received);
  if (qty > allowed + 1e-9) throw bad(`${material}: ${qty} is more than the order allows (${Math.max(0, allowed)} left including the ${tolerancePct}% tolerance).`);
}

// ---- incoming inspection ----
export type InspectionStatus = "pending" | "accepted" | "partial" | "rejected";
/** Accepted + rejected must equal what was received. Only the accepted quantity goes into stock. */
export function cleanInspection(received: number, acceptedIn: unknown, rejectedIn: unknown): { accepted: number; rejected: number; status: InspectionStatus } {
  const accepted = cleanQty(acceptedIn, "Accepted quantity", { allowZero: true }) as number;
  const rejected = blank(rejectedIn) ? round3(received - accepted) : (cleanQty(rejectedIn, "Rejected quantity", { allowZero: true }) as number);
  if (accepted > received + 1e-9) throw bad(`Accepted (${accepted}) can't be more than received (${received}).`);
  if (rejected < 0) throw bad("Rejected can't be below 0.");
  if (Math.abs(round3(accepted + rejected) - received) > 1e-9) throw bad(`Accepted + rejected must equal the ${received} received.`);
  return { accepted, rejected, status: rejected === 0 ? "accepted" : accepted === 0 ? "rejected" : "partial" };
}

// ---- the stock ledger ----
export type MoveKind = "receipt" | "issue" | "issue_cancel" | "adjust";
export type Move = { material_code: string; batch_id: string; qty: number; kind?: string; date?: string };

/** On hand per batch (key = batch id upper-case). */
export function batchBalances(moves: Move[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const mv of moves) {
    const k = codeKey(mv.batch_id);
    m.set(k, round3((m.get(k) ?? 0) + (Number(mv.qty) || 0)));
  }
  return m;
}
/** On hand per material (key = material code upper-case). */
export function materialBalances(moves: Move[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const mv of moves) {
    const k = codeKey(mv.material_code);
    m.set(k, round3((m.get(k) ?? 0) + (Number(mv.qty) || 0)));
  }
  return m;
}

/** Reorder: a material with a reorder level above 0 is flagged when its stock is at or below that level. */
export const belowReorder = (onHand: number, reorderLevel: number) => reorderLevel > 0 && onHand <= reorderLevel + 1e-9;

export type StockRow = { material_code: string; description: string; uom: string; category: string; on_hand: number; reorder_level: number; below_reorder: boolean };
export function stockRows(materials: { code: string; description: string; uom: string; category: string; reorder_level: number }[], moves: Move[]): StockRow[] {
  const bal = materialBalances(moves);
  return materials
    .map((m) => {
      const on_hand = bal.get(codeKey(m.code)) ?? 0;
      const reorder_level = Number(m.reorder_level) || 0;
      return { material_code: m.code, description: m.description, uom: m.uom, category: m.category, on_hand, reorder_level, below_reorder: belowReorder(on_hand, reorder_level) };
    })
    .sort((a, b) => a.material_code.localeCompare(b.material_code, undefined, { numeric: true }));
}

export type BatchStock = { batch_id: string; received_date: string; balance: number };
export type Draw = { batch_id: string; qty: number };

/** FIFO: take the oldest received batches first. Throws when there isn't enough stock (stock never goes negative). */
export function fifoPick(batches: BatchStock[], qty: number): Draw[] {
  const need = round3(qty);
  const sorted = batches.filter((b) => b.balance > 1e-9).sort((a, b) => a.received_date.localeCompare(b.received_date) || a.batch_id.localeCompare(b.batch_id, undefined, { numeric: true }));
  const total = round3(sorted.reduce((s, b) => s + b.balance, 0));
  if (need > total + 1e-9) throw bad(`Only ${total} in stock; can't issue ${need}.`);
  const out: Draw[] = [];
  let left = need;
  for (const b of sorted) {
    if (left <= 1e-9) break;
    const take = round3(Math.min(b.balance, left));
    out.push({ batch_id: b.batch_id, qty: take });
    left = round3(left - take);
  }
  return out;
}

/** Batches picked by hand: each must be in stock for this material, quantities add up to the issue. */
export function checkDraws(drawsIn: unknown, batches: BatchStock[], qty: number): Draw[] {
  const byKey = new Map(batches.map((b) => [codeKey(b.batch_id), b]));
  const out: Draw[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(drawsIn) ? drawsIn : []).slice(0, LIMITS.lines)) {
    const r = (x ?? {}) as Record<string, unknown>;
    if (blank(r.batch_id) || blank(r.qty) || Number(r.qty) === 0) continue;
    const k = codeKey(str(r.batch_id, 40));
    const b = byKey.get(k);
    if (!b) throw bad(`Batch ${str(r.batch_id, 40)} has no stock of this material.`);
    if (seen.has(k)) throw bad(`Batch ${b.batch_id} is listed twice.`);
    seen.add(k);
    const q = cleanQty(r.qty, `Quantity from ${b.batch_id}`) as number;
    if (q > b.balance + 1e-9) throw bad(`Batch ${b.batch_id} has only ${b.balance} left.`);
    out.push({ batch_id: b.batch_id, qty: q });
  }
  if (!out.length) throw bad("Pick the batches to issue from.");
  const sum = round3(out.reduce((s, d) => s + d.qty, 0));
  if (Math.abs(sum - round3(qty)) > 1e-9) throw bad(`The batches add up to ${sum}, but the issue is for ${round3(qty)}.`);
  return out;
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

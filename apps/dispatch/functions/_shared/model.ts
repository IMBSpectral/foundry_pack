// Finished Goods & Dispatch (Foundry OS app 17): FG lots received from quality-released pieces, FG stock by
// part, lot and location, stock adjustments with approval, dispatch notes with lot picking, packing lists, and
// dispatch-ready pieces against customer orders. Shared by the server function and the app. No imports.
//
// Owns: FG Lot ID (FG-YYYYMMDD-###) and Dispatch ID (DN-YYYY-####). Reads accepted pieces from Quality (14) and
// open order lines and customers from Customer & Order (01); both links are optional.
//
// Quantities: finished goods (pieces received into FG) and dispatched pieces are kept apart. A lot can never
// give out more pieces than it holds. Part numbers are identifiers and are never summed.

export const PERMS = [
  { key: "stock.view", label: "See finished goods stock", group: "Finished goods" },
  { key: "stock.edit", label: "Receive FG lots, move them and ask for stock adjustments", group: "Finished goods" },
  { key: "stock.approve", label: "Approve stock adjustments", group: "Finished goods" },
  { key: "dispatch.view", label: "See dispatch notes", group: "Dispatch" },
  { key: "dispatch.edit", label: "Make dispatch notes, pick lots and dispatch", group: "Dispatch" },
  { key: "dispatch.approve", label: "Cancel a dispatch already made", group: "Dispatch" },
];

export const ROLES = [
  { key: "manager", name: "Stores & dispatch manager", permissions: ["stock.view", "stock.edit", "stock.approve", "dispatch.view", "dispatch.edit", "dispatch.approve", "admin.audit"] },
  { key: "user", name: "Stores & dispatch user", permissions: ["stock.view", "stock.edit", "dispatch.view", "dispatch.edit"] },
  { key: "viewer", name: "Viewer", permissions: ["stock.view", "dispatch.view"] },
];

export const SETTINGS: Record<string, string> = {
  /** The plant's production day starts at this hour (0–23). */
  day_start_hour: "7",
  /** The plant's time zone as minutes ahead of UTC (330 = India). */
  tz: "330",
  /** "1": someone other than the person who asked for a stock adjustment approves it. */
  four_eyes: "1",
  locations: "FG store A, FG store B, Dispatch bay",
  adjust_reasons: "Count correction, Damaged in store, Found in store, Returned by customer, Other",
  transporters: "",
  /** "1": FG lots can only be received from Quality's accepted pieces (never typed). */
  require_quality_link: "0",
  /** "1": every dispatch line must be against an open order line from Customer & Order. */
  require_order_link: "0",
  /** "1": a dispatch line may send more pieces than the order line still needs. */
  allow_over_dispatch: "0",
  /** "1": an invoice number and date are needed before goods are dispatched. */
  require_invoice: "1",
  /** "1": historic entry for go-live data migration. Admins may back-date FG receipts (past the 31-day limit) and dispatch notes. */
  allow_backdate: "0",
};

export const LIMITS = { pieces: 1_000_000, lines: 50, picks: 50, rangeDays: 92, listDays: 366 };

class InputError extends Error {
  status = 400;
}
const bad = (m: string) => new InputError(m);
const str = (v: unknown, max = 200) => String(v ?? "").trim().slice(0, max);
const blank = (v: unknown) => v === undefined || v === null || String(v).trim() === "";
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
/** Part numbers, lot and order references: letters, digits, spaces and . _ / - */
export function cleanRef(v: unknown, label: string, optional = false): string {
  const s = str(v, 60).replace(/\s+/g, " ");
  if (!s) {
    if (optional) return "";
    throw bad(`${label} is required.`);
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(s)) throw bad(`${label} can only use letters, digits, spaces and . _ / -`);
  return s;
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
/** FG-20261210-001 … per production date of the receipt. */
export const nextFgLotId = (date: string, existing: string[]) => nextSeq(`FG-${date.replace(/-/g, "")}-`, existing, 3);
/** DN-2026-0001 … per year of the dispatch date. */
export const nextDispatchId = (date: string, existing: string[]) => nextSeq(`DN-${date.slice(0, 4)}-`, existing, 4);

// ---- receiving from Quality ----
/**
 * Accepted pieces of an inspection lot that can still come into FG. Quality's "taken" may or may not already
 * count this app's own receipts, so the larger of the two is used: never more out than was accepted.
 */
export function receivable(accepted: number, taken: number, ownReceived: number): number {
  const a = Math.max(0, Math.trunc(Number(accepted) || 0));
  const t = Math.max(0, Math.trunc(Number(taken) || 0), Math.trunc(Number(ownReceived) || 0));
  return Math.max(0, a - t);
}

// ---- lot stock ----
export type LotMoves = { received: number; adjusted: number; dispatched: number; reserved: number };
export type LotStock = LotMoves & { on_hand: number; available: number };
/**
 * on_hand = received + approved adjustments − dispatched (pieces physically in FG).
 * available = on_hand − pieces picked on dispatch notes not dispatched yet (reserved).
 */
export function lotStock(m: LotMoves): LotStock {
  const on_hand = m.received + m.adjusted - m.dispatched;
  return { ...m, on_hand, available: on_hand - m.reserved };
}

export type PickLot = { fg_lot_id: string; part_no: string; date: string; available: number };
export type Pick = { fg_lot_id: string; pieces: number };
/** First in, first out: the oldest lots of the part first. short = pieces that couldn't be found. */
export function fifoPick(lots: PickLot[], partNo: string, pieces: number): { picks: Pick[]; short: number } {
  const want = codeKey(partNo);
  let left = Math.max(0, Math.trunc(Number(pieces) || 0));
  const picks: Pick[] = [];
  const sorted = lots.filter((l) => codeKey(l.part_no) === want && l.available > 0).sort((a, b) => (a.date === b.date ? a.fg_lot_id.localeCompare(b.fg_lot_id) : a.date.localeCompare(b.date)));
  for (const l of sorted) {
    if (!left) break;
    const take = Math.min(left, l.available);
    picks.push({ fg_lot_id: l.fg_lot_id, pieces: take });
    left -= take;
  }
  return { picks, short: left };
}

/**
 * Check the lots picked for a dispatch line: each lot once, of the line's part, no more than it has available,
 * and the picks add up to the line's pieces. `available` must already include this line's own earlier picks.
 */
export function cleanPicks(v: unknown, partNo: string, pieces: number, available: Map<string, { part_no: string; available: number }>): Pick[] {
  const out: Pick[] = [];
  const seen = new Set<string>();
  for (const x of (Array.isArray(v) ? v : []).slice(0, LIMITS.picks)) {
    if (blank((x as Pick)?.fg_lot_id) && blank((x as Pick)?.pieces)) continue;
    const id = codeKey(cleanRef((x as Pick)?.fg_lot_id, "FG lot"));
    const n = cleanInt((x as Pick)?.pieces, `Pieces from ${id}`, 1, LIMITS.pieces) as number;
    if (seen.has(id)) throw bad(`${id} is picked twice. Put its pieces on one row.`);
    seen.add(id);
    const lot = available.get(id);
    if (!lot) throw bad(`There is no FG lot ${id} in stock.`);
    if (codeKey(lot.part_no) !== codeKey(partNo)) throw bad(`${id} holds ${lot.part_no}, not ${partNo}.`);
    if (n > lot.available) throw bad(`${id} has only ${Math.max(0, lot.available)} piece(s) available.`);
    out.push({ fg_lot_id: id, pieces: n });
  }
  const total = out.reduce((s, p) => s + p.pieces, 0);
  if (total !== pieces) throw bad(`The lots picked add up to ${total} piece(s), but the line is for ${pieces}.`);
  return out;
}

/**
 * Pieces an order line can still take on dispatch notes. Customer & Order's dispatched count may lag behind
 * this app's own dispatches, so the larger is used; draft notes against the line count as well.
 */
export function orderLineRoom(qty: number, customerDispatched: number | null, ownDispatched: number, ownDraft: number): number {
  return qty - Math.max(customerDispatched ?? 0, ownDispatched) - ownDraft;
}

/** Adjustments: a whole number of pieces, + found / − lost, never zero. */
export function cleanDelta(v: unknown): number {
  const n = cleanInt(v, "Pieces (+ or −)", -LIMITS.pieces, LIMITS.pieces) as number;
  if (n === 0) throw bad("Pieces can't be zero.");
  return n;
}

// ---- dispatch-ready vs ordered ----
export type OpenLine = { order_id: string; line: number; customer_id: string; customer_name: string; part_no: string; qty: number; due_date: string; balance: number };
export type ReadyRow = { customer_id: string; customer_name: string; part_no: string; lines: number; balance: number; next_due: string; fg_available: number; ready: number };
/**
 * Per customer and part: pieces still ordered and FG pieces available for that part. The same FG stock can
 * serve several customers, so `ready` (= the smaller of the two) is per row, not a total to add up.
 */
export function readyVsOrdered(lines: OpenLine[], availableByPart: Map<string, number>): ReadyRow[] {
  const m = new Map<string, ReadyRow>();
  for (const l of lines) {
    if (!(l.balance > 0)) continue;
    const k = `${l.customer_id}|${codeKey(l.part_no)}`;
    const r = m.get(k) ?? { customer_id: l.customer_id, customer_name: l.customer_name, part_no: l.part_no, lines: 0, balance: 0, next_due: l.due_date, fg_available: availableByPart.get(codeKey(l.part_no)) ?? 0, ready: 0 };
    r.lines++;
    r.balance += l.balance;
    if (l.due_date < r.next_due) r.next_due = l.due_date;
    m.set(k, r);
  }
  return [...m.values()]
    .map((r) => ({ ...r, ready: Math.max(0, Math.min(r.balance, r.fg_available)) }))
    .sort((a, b) => a.customer_name.localeCompare(b.customer_name) || a.next_due.localeCompare(b.next_due) || a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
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

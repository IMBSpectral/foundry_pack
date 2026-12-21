// Finished Goods & Dispatch (Foundry OS app 17). Accounts, roles, audit, suite sign-in, the read API, EC2 and
// the local copy of customers come from the shared kit (functions/_kit).
//
// Optional links (the app works without them):
// - Quality (14): QUALITY_URL, QUALITY_READ_KEY, QUALITY_ANON_KEY → accepted pieces to receive (read "accepted_available").
//   Without it, FG lots are typed (unless Settings say they must come from Quality).
// - Customer & Order (01): CUSTOMER_URL, CUSTOMER_READ_KEY, CUSTOMER_ANON_KEY → customers (read "customers") and
//   open order lines (read "open_orders"). Without it, customers and orders are typed.
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  addDays,
  cleanDate,
  cleanDelta,
  cleanInt,
  cleanPicks,
  cleanRef,
  codeKey,
  dayConfig,
  daysBetween,
  LIMITS,
  lotStock,
  nextDispatchId,
  nextFgLotId,
  orderLineRoom,
  parseList,
  PERMS,
  productionDate,
  readyVsOrdered,
  receivable,
  ROLES,
  SETTINGS,
  type LotMoves,
  type OpenLine,
  type Pick,
} from "./_shared/model.ts";
import { canBackdate, historicDate, backdateOn } from "./_shared/historic.ts";

/** Customers from Customer & Order. */
const CUSTOMERS: MasterSpec = { prefix: "CUSTOMER", name: "customers", table: "customer_refs", refOf: (r) => String(r.customer_id ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const linked = (prefix: string) => !!process.env[`${prefix}_URL`] && !!process.env[`${prefix}_READ_KEY`];

// ---- links ----
type QualityRow = { inspection_id: string; lot_id: string; part_no: string; accepted: number; taken: number; released_date: string | null };
/** Accepted pieces from Quality. rows is null when Quality isn't connected. */
async function qualityAccepted(): Promise<{ rows: QualityRow[] | null; error: string | null }> {
  if (!linked("QUALITY")) return { rows: null, error: null };
  try {
    const list = await readModule<Row[]>("QUALITY", "accepted_available");
    return {
      rows: (Array.isArray(list) ? list : []).map((r) => ({ inspection_id: String(r.inspection_id ?? ""), lot_id: String(r.lot_id ?? ""), part_no: String(r.part_no ?? ""), accepted: Number(r.accepted) || 0, taken: Number(r.taken) || 0, released_date: /^\d{4}-\d{2}-\d{2}$/.test(String(r.released_date ?? "")) ? String(r.released_date) : null })).filter((r) => r.inspection_id && r.part_no),
      error: null,
    };
  } catch (e: any) {
    return { rows: [], error: String(e?.message ?? e).slice(0, 300) };
  }
}
type OrderRow = OpenLine & { dispatched: number | null; priority: string };
/** Open order lines from Customer & Order. lines is null when it isn't connected. */
async function openOrders(): Promise<{ lines: OrderRow[] | null; error: string | null }> {
  if (!linked("CUSTOMER")) return { lines: null, error: null };
  try {
    const list = await readModule<Row[]>("CUSTOMER", "open_orders");
    return {
      lines: (Array.isArray(list) ? list : []).map((r) => ({
        order_id: String(r.order_id ?? ""),
        line: Number(r.line) || 0,
        customer_id: String(r.customer_id ?? ""),
        customer_name: String(r.customer_name ?? ""),
        part_no: String(r.part_no ?? ""),
        qty: Number(r.qty) || 0,
        due_date: String(r.due_date ?? ""),
        dispatched: r.dispatched === null || r.dispatched === undefined ? null : Number(r.dispatched) || 0,
        balance: Number(r.balance) || 0,
        priority: String(r.priority ?? "normal"),
      })),
      error: null,
    };
  } catch (e: any) {
    return { lines: [], error: String(e?.message ?? e).slice(0, 300) };
  }
}

// ---- stock ----
type Exclude = { dispatch_id: string; line_no?: number };
async function stockOf(db: Db, exclude?: Exclude) {
  const [lots, adjs, picks] = await Promise.all([all(db, "fg_lots", "?status=eq.ok"), all(db, "stock_adjustments", "?status=eq.approved"), all(db, "dispatch_picks")]);
  const moves = new Map<string, LotMoves>();
  for (const l of lots) moves.set(codeKey(l.fg_lot_id), { received: Number(l.received) || 0, adjusted: 0, dispatched: 0, reserved: 0 });
  for (const a of adjs) {
    const m = moves.get(codeKey(a.fg_lot_id));
    if (m) m.adjusted += Number(a.delta) || 0;
  }
  for (const p of picks) {
    const m = moves.get(codeKey(p.fg_lot_id));
    if (!m || p.status === "cancelled") continue;
    if (p.status === "draft" && exclude && p.dispatch_id === exclude.dispatch_id && (exclude.line_no === undefined || Number(p.line_no) === exclude.line_no)) continue;
    if (p.status === "dispatched") m.dispatched += Number(p.pieces) || 0;
    else m.reserved += Number(p.pieces) || 0;
  }
  return lots.map((l) => lotOut(l, lotStock(moves.get(codeKey(l.fg_lot_id))!)));
}
function lotOut(r: Row, s: ReturnType<typeof lotStock>) {
  return {
    fg_lot_id: r.fg_lot_id as string,
    date: r.date as string,
    part_no: r.part_no as string,
    inspection_id: (r.inspection_id || null) as string | null,
    casting_lot_id: (r.casting_lot_id || null) as string | null,
    from_quality: Number(r.from_quality) === 1,
    location: (r.location ?? "") as string,
    bin: (r.bin ?? "") as string,
    notes: (r.notes ?? "") as string,
    status: (r.status ?? "ok") as "ok" | "cancelled",
    ...s,
    created_by: (r.created_by ?? "") as string,
    created_at: r.created_at ?? null,
  };
}
type Lot = ReturnType<typeof lotOut>;
const byLot = (a: Lot, b: Lot) => (a.date === b.date ? a.fg_lot_id.localeCompare(b.fg_lot_id) : a.date.localeCompare(b.date));

function partTotals(lots: Lot[]) {
  const m = new Map<string, { part_no: string; lots: number; on_hand: number; reserved: number; available: number }>();
  for (const l of lots) {
    if (l.on_hand <= 0 && l.reserved <= 0) continue;
    const k = codeKey(l.part_no);
    const t = m.get(k) ?? { part_no: l.part_no, lots: 0, on_hand: 0, reserved: 0, available: 0 };
    t.lots++;
    t.on_hand += l.on_hand;
    t.reserved += l.reserved;
    t.available += Math.max(0, l.available);
    m.set(k, t);
  }
  return [...m.values()].sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
}

async function mustLot(db: Db, id: unknown) {
  const r = ((await db("GET", "fg_lots", `?fg_lot_id=eq.${q(codeKey(cleanRef(id, "FG lot")))}`)) as Row[])[0];
  if (!r) throw fail(404, `There is no FG lot ${text(id, 40)}.`);
  return r;
}
async function ownReceived(db: Db, inspectionId: string) {
  return (await all(db, "fg_lots", `?inspection_id=eq.${q(inspectionId)}&status=eq.ok`)).reduce((s, r) => s + (Number(r.received) || 0), 0);
}
async function logEvent(c: Ctx, fgLotId: string, kind: string, note: string) {
  await c.db("POST", "fg_events", "", { fg_lot_id: fgLotId, kind, note, by_name: c.me.name, at: now() });
}

// ---- dispatch notes ----
async function findDn(db: Db, id: unknown) {
  return ((await db("GET", "dispatches", `?dispatch_id=eq.${q(codeKey(text(id, 40)))}`)) as Row[])[0] ?? null;
}
async function mustDn(db: Db, id: unknown) {
  const r = await findDn(db, id);
  if (!r) throw fail(404, `There is no dispatch note ${text(id, 40)}.`);
  return r;
}
const assertDraft = (r: Row) => {
  if (r.status !== "draft") throw fail(400, `${r.dispatch_id} is ${r.status === "dispatched" ? "already dispatched" : "cancelled"}; its lines can't change.`);
};
function dnOut(r: Row, lines: Row[], picks: Row[]) {
  const ls = lines
    .filter((l) => l.dispatch_id === r.dispatch_id)
    .map((l) => ({
      line_no: Number(l.line_no),
      order_id: (l.order_id || null) as string | null,
      order_line: l.order_line === null || l.order_line === undefined ? null : Number(l.order_line),
      from_order: Number(l.from_order) === 1,
      part_no: l.part_no as string,
      pieces: Number(l.pieces) || 0,
      notes: (l.notes ?? "") as string,
      picks: picks.filter((p) => p.dispatch_id === r.dispatch_id && Number(p.line_no) === Number(l.line_no)).map((p) => ({ fg_lot_id: p.fg_lot_id as string, pieces: Number(p.pieces) || 0 })),
    }))
    .sort((a, b) => a.line_no - b.line_no);
  return {
    dispatch_id: r.dispatch_id as string,
    date: r.date as string,
    status: r.status as "draft" | "dispatched" | "cancelled",
    customer_id: (r.customer_id || null) as string | null,
    customer_name: r.customer_name as string,
    from_customer: Number(r.from_customer) === 1,
    ship_to: (r.ship_to ?? "") as string,
    vehicle_no: (r.vehicle_no ?? "") as string,
    lr_no: (r.lr_no ?? "") as string,
    transporter: (r.transporter ?? "") as string,
    invoice_no: (r.invoice_no ?? "") as string,
    invoice_date: (r.invoice_date || null) as string | null,
    notes: (r.notes ?? "") as string,
    dispatched_at: r.dispatched_at ?? null,
    dispatched_by: (r.dispatched_by ?? "") as string,
    cancel_note: (r.cancel_note ?? "") as string,
    cancelled_at: r.cancelled_at ?? null,
    cancelled_by: (r.cancelled_by ?? "") as string,
    lines: ls,
    pieces: ls.reduce((s, l) => s + l.pieces, 0),
    created_by: (r.created_by ?? "") as string,
    updated_at: r.updated_at ?? null,
  };
}
type Dn = ReturnType<typeof dnOut>;
async function dnsWhere(db: Db, query: string) {
  const dns = await all(db, "dispatches", query);
  if (!dns.length) return [] as Dn[];
  const ids = new Set(dns.map((d) => d.dispatch_id));
  // Lines and picks of the notes found (by the notes' dates, then matched by id).
  const dates = dns.map((d) => String(d.date)).sort();
  const range = `?date=gte.${q(dates[0])}&date=lte.${q(dates[dates.length - 1])}`;
  const [lines, picks] = await Promise.all([all(db, "dispatch_lines", range), all(db, "dispatch_picks", range)]);
  return dns.map((d) => dnOut(d, lines.filter((l) => ids.has(l.dispatch_id)), picks.filter((p) => ids.has(p.dispatch_id))));
}
async function dnFull(db: Db, r: Row) {
  const f = `?dispatch_id=eq.${q(r.dispatch_id)}`;
  const [lines, picks] = await Promise.all([all(db, "dispatch_lines", f), all(db, "dispatch_picks", f)]);
  return dnOut(r, lines, picks);
}

/** Pieces of an order line on this app's notes: dispatched, and still on drafts (leaving out one note's line). */
async function ownOnOrder(db: Db, orderId: string, orderLine: number | null, skip?: Exclude) {
  const rows = (await all(db, "dispatch_lines", `?order_id=eq.${q(orderId)}`)).filter((l) => (orderLine === null ? true : Number(l.order_line) === orderLine));
  let dispatched = 0;
  let draft = 0;
  for (const l of rows) {
    if (l.status === "dispatched") dispatched += Number(l.pieces) || 0;
    else if (l.status === "draft" && !(skip && l.dispatch_id === skip.dispatch_id && Number(l.line_no) === skip.line_no)) draft += Number(l.pieces) || 0;
  }
  return { dispatched, draft };
}

function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number = LIMITS.listDays) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}

const listOf = (c: Ctx | SysCtx, k: string) => parseList(c.settings[k]);
function cleanLocation(c: Ctx, v: unknown) {
  const loc = text(v, 60);
  const locs = listOf(c, "locations");
  if (!loc) throw fail(400, "Location is required.");
  if (locs.length && !locs.includes(loc)) throw fail(400, `Location must be one of: ${locs.join(", ")}.`);
  return loc;
}
function cleanTransport(c: Ctx, b: Row) {
  const invoice_date = b.invoice_date ? cleanDate(b.invoice_date, "Invoice date") : null;
  return {
    ship_to: text(b.ship_to, 500),
    vehicle_no: text(b.vehicle_no, 20).toUpperCase(),
    lr_no: text(b.lr_no, 40),
    transporter: text(b.transporter, 80),
    invoice_no: text(b.invoice_no, 40),
    invoice_date,
    notes: text(b.notes, 1000),
  };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** Today: stock on hand and ready, Quality's accepted pieces waiting to come in, drafts and adjustments waiting. */
  async overview(c) {
    c.need("stock.view");
    const today = todayOf(c.settings);
    const [lots, quality, drafts, pending, todayLines, ownLots] = await Promise.all([
      stockOf(c.db),
      qualityAccepted(),
      c.can("dispatch.view") ? dnsWhere(c.db, "?status=eq.draft") : Promise.resolve([] as Dn[]),
      all(c.db, "stock_adjustments", "?status=eq.pending"),
      all(c.db, "dispatch_lines", `?date=eq.${q(today)}&status=eq.dispatched`),
      all(c.db, "fg_lots", "?status=eq.ok"),
    ]);
    const own = new Map<string, number>();
    for (const l of ownLots) if (l.inspection_id) own.set(codeKey(l.inspection_id), (own.get(codeKey(l.inspection_id)) ?? 0) + (Number(l.received) || 0));
    const waiting = (quality.rows ?? []).map((r) => ({ ...r, own_received: own.get(codeKey(r.inspection_id)) ?? 0, receivable: receivable(r.accepted, r.taken, own.get(codeKey(r.inspection_id)) ?? 0) })).filter((r) => r.receivable > 0);
    const receivedToday = lots.filter((l) => l.date === today);
    return {
      today,
      qualityState: { connected: quality.rows !== null, error: quality.error },
      stats: {
        on_hand: lots.reduce((s, l) => s + Math.max(0, l.on_hand), 0),
        ready: lots.reduce((s, l) => s + Math.max(0, l.available), 0),
        received_today: receivedToday.reduce((s, l) => s + l.received, 0),
        dispatched_today: todayLines.reduce((s, l) => s + (Number(l.pieces) || 0), 0),
        dns_today: new Set(todayLines.map((l) => l.dispatch_id)).size,
        pending_adjustments: pending.length,
        waiting_from_quality: quality.rows === null ? null : waiting.reduce((s, r) => s + r.receivable, 0),
      },
      waiting,
      drafts: drafts.sort((a, b) => a.dispatch_id.localeCompare(b.dispatch_id)),
      parts: partTotals(lots),
    };
  },

  async options(c) {
    c.need("stock.view");
    const { items, state } = await readMaster(c.db, CUSTOMERS);
    return {
      locations: listOf(c, "locations"),
      reasons: listOf(c, "adjust_reasons"),
      transporters: listOf(c, "transporters"),
      customers: items.map((x) => ({ customer_id: String(x.customer_id ?? ""), code: String(x.code ?? ""), name: String(x.name ?? ""), status: String(x.status ?? "") })).filter((x) => x.customer_id && x.status !== "inactive").sort((a, b) => a.name.localeCompare(b.name)),
      customersState: state,
      qualityConnected: linked("QUALITY"),
      requireQualityLink: c.settings.require_quality_link === "1",
      requireOrderLink: c.settings.require_order_link === "1",
      allowOverDispatch: c.settings.allow_over_dispatch === "1",
      requireInvoice: c.settings.require_invoice === "1",
    };
  },

  async "customers.sync"(c) {
    c.need("dispatch.edit");
    return { state: await syncMaster(c.db, CUSTOMERS) };
  },

  /** Quality's accepted pieces with what can still come into FG. */
  async "quality.list"(c) {
    c.need("stock.view");
    const quality = await qualityAccepted();
    if (quality.rows === null) return { connected: false, error: null, rows: [] };
    const lots = await all(c.db, "fg_lots", "?status=eq.ok");
    const own = new Map<string, number>();
    for (const l of lots) if (l.inspection_id) own.set(codeKey(l.inspection_id), (own.get(codeKey(l.inspection_id)) ?? 0) + (Number(l.received) || 0));
    return { connected: true, error: quality.error, rows: quality.rows.map((r) => ({ ...r, own_received: own.get(codeKey(r.inspection_id)) ?? 0, receivable: receivable(r.accepted, r.taken, own.get(codeKey(r.inspection_id)) ?? 0) })) };
  },

  /** Receive an FG lot: from Quality's accepted pieces, or typed when Quality isn't connected. */
  async "fg.receive"(c, b) {
    c.need("stock.edit");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date, "Receipt date") : today;
    if (date > today) throw fail(400, "The receipt date can't be in the future.");
    const historic = daysBetween(date, today) > 31;
    if (historic && !canBackdate(c.settings, c.isAdmin)) throw fail(400, "The receipt date can be at most 31 days back.");
    const pieces = cleanInt(b.pieces, "Pieces received", 1, LIMITS.pieces) as number;
    const location = cleanLocation(c, b.location);
    const bin = text(b.bin, 30);
    const notes = text(b.notes, 500);
    let row: Row;
    if (linked("QUALITY")) {
      const inspection_id = cleanRef(b.inspection_id, "Inspection lot");
      const quality = await qualityAccepted();
      if (quality.error) throw fail(400, `Quality couldn't be reached, so the accepted pieces can't be checked: ${quality.error}`);
      const hit = quality.rows!.find((r) => codeKey(r.inspection_id) === codeKey(inspection_id));
      if (!hit) throw fail(400, `${inspection_id} has no accepted pieces waiting in Quality.`);
      // Historic entry: a receipt can't be dated before Quality released the pieces.
      if (backdateOn(c.settings) && hit.released_date && date < hit.released_date) throw fail(400, `The receipt date can't be before ${hit.inspection_id} was released (${hit.released_date}).`);
      const room = receivable(hit.accepted, hit.taken, await ownReceived(c.db, hit.inspection_id));
      if (pieces > room) throw fail(400, `${hit.inspection_id} has only ${room} accepted piece(s) left to receive (accepted ${hit.accepted}, already taken ${Math.max(hit.taken, hit.accepted - room)}).`);
      row = { part_no: hit.part_no, part_key: codeKey(hit.part_no), inspection_id: hit.inspection_id, casting_lot_id: hit.lot_id || null, from_quality: 1 };
    } else {
      if (c.settings.require_quality_link === "1") throw fail(400, "Quality isn't connected, and Settings say FG lots must come from Quality's accepted pieces.");
      const part_no = cleanRef(b.part_no, "Part number");
      const inspection_id = cleanRef(b.inspection_id, "Inspection lot", true);
      row = { part_no, part_key: codeKey(part_no), inspection_id: inspection_id || null, casting_lot_id: cleanRef(b.casting_lot_id, "Casting lot", true) || null, from_quality: 0 };
    }
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "fg_lots", `?date=eq.${q(date)}`)).map((r) => String(r.fg_lot_id));
      const fg_lot_id = nextFgLotId(date, ids);
      try {
        await c.db("POST", "fg_lots", "", { ...row, fg_lot_id, date, received: pieces, location, bin, notes, status: "ok", created_at: now(), created_by: c.me.name, updated_at: now(), updated_by: c.me.name });
        await c.audit("fg.receive", fg_lot_id, { ...row, pieces, location, bin, date, ...(historic ? { backdated: true, entered_on: today } : {}) });
        return { fg_lot_id };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  async "fg.move"(c, b) {
    c.need("stock.edit");
    const r = await mustLot(c.db, b.fg_lot_id);
    if (r.status !== "ok") throw fail(400, "This lot's receipt was cancelled.");
    const location = cleanLocation(c, b.location);
    const bin = text(b.bin, 30);
    if (location === (r.location ?? "") && bin === (r.bin ?? "")) return { ok: true };
    await c.db("PATCH", "fg_lots", `?id=eq.${q(r.id)}`, { location, bin, updated_at: now(), updated_by: c.me.name });
    const note = `${r.location || "—"}${r.bin ? ` / ${r.bin}` : ""} → ${location}${bin ? ` / ${bin}` : ""}`;
    await logEvent(c, r.fg_lot_id, "move", note);
    await c.audit("fg.move", r.fg_lot_id, { location, bin, was: { location: r.location, bin: r.bin } });
    return { ok: true };
  },

  /** Cancel a receipt made by mistake: only while nothing has been picked or adjusted on the lot. */
  async "fg.cancel"(c, b) {
    c.need("stock.approve");
    const r = await mustLot(c.db, b.fg_lot_id);
    if (r.status !== "ok") return { ok: true };
    const note = required(b.note, "A reason", 300);
    const picks = (await all(c.db, "dispatch_picks", `?fg_lot_id=eq.${q(r.fg_lot_id)}`)).filter((p) => p.status !== "cancelled");
    if (picks.length) throw fail(400, "Pieces of this lot are on dispatch notes, so the receipt can't be cancelled.");
    const adjs = (await all(c.db, "stock_adjustments", `?fg_lot_id=eq.${q(r.fg_lot_id)}`)).filter((a) => a.status !== "rejected");
    if (adjs.length) throw fail(400, "This lot has stock adjustments, so the receipt can't be cancelled.");
    await c.db("PATCH", "fg_lots", `?id=eq.${q(r.id)}`, { status: "cancelled", cancel_note: note, updated_at: now(), updated_by: c.me.name });
    await logEvent(c, r.fg_lot_id, "cancel", note);
    await c.audit("fg.cancel", r.fg_lot_id, { note, received: r.received, inspection_id: r.inspection_id });
    return { ok: true };
  },

  /** FG stock by lot (and by part), with filters. */
  async "stock.list"(c, b) {
    c.need("stock.view");
    const part = codeKey(text(b.part, 60));
    const location = text(b.location, 60);
    const all_ = b.show_empty === true;
    const lots = (await stockOf(c.db)).filter((l) => (!part || codeKey(l.part_no) === part) && (!location || l.location === location) && (all_ || l.on_hand > 0 || l.reserved > 0)).sort(byLot);
    return { lots, parts: partTotals(lots) };
  },

  async "lots.get"(c, b) {
    c.need("stock.view");
    const r = await mustLot(c.db, b.fg_lot_id);
    const f = `?fg_lot_id=eq.${q(r.fg_lot_id)}`;
    const [stock, adjs, picks, events] = await Promise.all([stockOf(c.db), all(c.db, "stock_adjustments", f), all(c.db, "dispatch_picks", f), all(c.db, "fg_events", f)]);
    const lot = stock.find((l) => l.fg_lot_id === r.fg_lot_id) ?? lotOut(r, lotStock({ received: Number(r.received) || 0, adjusted: 0, dispatched: 0, reserved: 0 }));
    return {
      lot: { ...lot, status: r.status, cancel_note: r.cancel_note ?? "" },
      adjustments: adjs.map(adjOut).sort((a, b) => b.requested_at.localeCompare(a.requested_at)),
      picks: picks.map((p) => ({ dispatch_id: p.dispatch_id as string, line_no: Number(p.line_no), pieces: Number(p.pieces) || 0, status: p.status as string, date: p.date as string })).sort((a, b) => b.dispatch_id.localeCompare(a.dispatch_id)),
      events: events.map((e) => ({ id: e.id, kind: e.kind, note: e.note ?? "", by: e.by_name ?? "", at: e.at })).sort((a, b) => b.at.localeCompare(a.at)),
      fourEyes: c.settings.four_eyes === "1",
    };
  },

  // ---- stock adjustments ----
  async "adjust.request"(c, b) {
    c.need("stock.edit");
    const r = await mustLot(c.db, b.fg_lot_id);
    if (r.status !== "ok") throw fail(400, "This lot's receipt was cancelled.");
    const delta = cleanDelta(b.delta);
    const reasons = listOf(c, "adjust_reasons");
    const reason = text(b.reason, 60);
    if (!reason || (reasons.length && !reasons.includes(reason))) throw fail(400, `Reason must be one of: ${reasons.join(", ")}.`);
    const note = required(b.note, "A note on what was found", 500);
    if (delta < 0) {
      const lot = (await stockOf(c.db)).find((l) => l.fg_lot_id === r.fg_lot_id);
      if (!lot || -delta > lot.available) throw fail(400, `${r.fg_lot_id} has only ${Math.max(0, lot?.available ?? 0)} piece(s) available to take off.`);
    }
    await c.db("POST", "stock_adjustments", "", { fg_lot_id: r.fg_lot_id, part_no: r.part_no, delta, reason, note, status: "pending", requested_by_uid: c.me.uid, requested_by: c.me.name, requested_at: now() });
    await c.audit("adjust.request", r.fg_lot_id, { delta, reason, note });
    return { ok: true };
  },

  async "adjust.list"(c, b) {
    c.need("stock.view");
    const status = text(b.status, 20) || "pending";
    if (!["pending", "approved", "rejected"].includes(status)) throw fail(400, "Unknown status.");
    const rows = await all(c.db, "stock_adjustments", `?status=eq.${q(status)}&order=requested_at.desc`);
    return { adjustments: rows.slice(0, 500).map(adjOut), fourEyes: c.settings.four_eyes === "1" };
  },

  async "adjust.approve"(c, b) {
    c.need("stock.approve");
    const a = ((await c.db("GET", "stock_adjustments", `?id=eq.${q(b.id)}`)) as Row[])[0];
    if (!a) throw fail(404, "That adjustment doesn't exist any more.");
    if (a.status !== "pending") throw fail(400, "This adjustment has already been decided.");
    if (c.settings.four_eyes === "1" && a.requested_by_uid === c.me.uid) throw fail(403, "Someone else must approve an adjustment you asked for (four-eyes rule in Settings).");
    const lot = (await stockOf(c.db)).find((l) => l.fg_lot_id === a.fg_lot_id);
    if (!lot) throw fail(400, `${a.fg_lot_id} isn't in stock any more.`);
    const delta = Number(a.delta) || 0;
    if (delta < 0 && -delta > lot.available) throw fail(400, `${a.fg_lot_id} has only ${Math.max(0, lot.available)} piece(s) available now. Reject this adjustment and ask again.`);
    await c.db("PATCH", "stock_adjustments", `?id=eq.${q(a.id)}`, { status: "approved", decided_by: c.me.name, decided_at: now(), decision_note: text(b.note, 300) });
    await c.audit("adjust.approve", a.fg_lot_id, { delta, reason: a.reason, requested_by: a.requested_by });
    return { ok: true };
  },

  async "adjust.reject"(c, b) {
    c.need("stock.approve");
    const a = ((await c.db("GET", "stock_adjustments", `?id=eq.${q(b.id)}`)) as Row[])[0];
    if (!a) throw fail(404, "That adjustment doesn't exist any more.");
    if (a.status !== "pending") throw fail(400, "This adjustment has already been decided.");
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "stock_adjustments", `?id=eq.${q(a.id)}`, { status: "rejected", decided_by: c.me.name, decided_at: now(), decision_note: note });
    await c.audit("adjust.reject", a.fg_lot_id, { delta: a.delta, note });
    return { ok: true };
  },

  // ---- dispatch notes ----
  async "dispatch.list"(c, b) {
    c.need("dispatch.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const status = text(b.status, 20);
    const cust = codeKey(text(b.customer, 120));
    const part = codeKey(text(b.part, 60));
    const dns = (await dnsWhere(c.db, `?date=gte.${q(from)}&date=lte.${q(to)}`)).filter(
      (d) =>
        (!status || d.status === status) &&
        (!cust || codeKey(d.customer_id ?? "") === cust || codeKey(d.customer_name).includes(cust)) &&
        (!part || d.lines.some((l) => codeKey(l.part_no) === part)),
    );
    return { from, to, dispatches: dns.sort((a, b) => b.dispatch_id.localeCompare(a.dispatch_id, undefined, { numeric: true })) };
  },

  async "dispatch.get"(c, b) {
    c.need("dispatch.view");
    const r = await mustDn(c.db, b.dispatch_id);
    const dn = await dnFull(c.db, r);
    const ids = new Set(dn.lines.flatMap((l) => l.picks.map((p) => p.fg_lot_id)));
    const lots = (await all(c.db, "fg_lots")).filter((l) => ids.has(l.fg_lot_id)).map((l) => ({ fg_lot_id: l.fg_lot_id as string, date: l.date as string, inspection_id: (l.inspection_id || null) as string | null, casting_lot_id: (l.casting_lot_id || null) as string | null, location: (l.location ?? "") as string, bin: (l.bin ?? "") as string }));
    return { dispatch: dn, lots };
  },

  /** A new dispatch note (draft). The customer comes from Customer & Order when it's connected. */
  async "dispatch.create"(c, b) {
    c.need("dispatch.edit");
    const today = todayOf(c.settings);
    const { date, backdated } = historicDate(b.date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Dispatch date" });
    const cust = await resolveCustomer(c, b);
    const t = cleanTransport(c, b);
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "dispatches", `?dispatch_id=like.${q(`DN-${date.slice(0, 4)}-%`)}`)).map((r) => String(r.dispatch_id));
      const dispatch_id = nextDispatchId(date, ids);
      try {
        await c.db("POST", "dispatches", "", { dispatch_id, date, status: "draft", ...cust, ...t, created_at: now(), created_by: c.me.name, updated_at: now(), updated_by: c.me.name });
        await c.audit("dispatch.create", dispatch_id, { ...cust, ...t, ...(backdated ? { date, backdated: true, entered_on: today } : {}) });
        return { dispatch_id };
      } catch (e) {
        if (tries >= 3) throw e;
      }
    }
  },

  /** Header: customer (draft only), vehicle, LR / transporter, invoice. Transport and invoice can be completed after dispatch. */
  async "dispatch.update"(c, b) {
    c.need("dispatch.edit");
    const r = await mustDn(c.db, b.dispatch_id);
    if (r.status === "cancelled") throw fail(400, `${r.dispatch_id} is cancelled.`);
    const t = cleanTransport(c, b);
    const patch: Row = { ...t };
    if (r.status === "draft") {
      const cust = await resolveCustomer(c, b);
      if (cust.customer_id !== (r.customer_id || null)) {
        const lines = await all(c.db, "dispatch_lines", `?dispatch_id=eq.${q(r.dispatch_id)}`);
        if (lines.some((l) => Number(l.from_order) === 1)) throw fail(400, "The note has order lines of this customer. Remove them before changing the customer.");
      }
      Object.assign(patch, cust);
    }
    await c.db("PATCH", "dispatches", `?id=eq.${q(r.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("dispatch.update", r.dispatch_id, patch);
    return { ok: true };
  },

  /** What a line can be made from: this customer's open order lines (with room left) and lots in stock. */
  async "line.options"(c, b) {
    c.need("dispatch.view");
    const r = await mustDn(c.db, b.dispatch_id);
    const lineNo = b.line_no ? (cleanInt(b.line_no, "Line", 1, 1000) as number) : undefined;
    const [orders, lots, mine] = await Promise.all([openOrders(), stockOf(c.db, lineNo ? { dispatch_id: r.dispatch_id, line_no: lineNo } : undefined), all(c.db, "dispatch_lines")]);
    let lines: (OrderRow & { room: number })[] = [];
    if (orders.lines) {
      const forCustomer = orders.lines.filter((l) => !r.customer_id || l.customer_id === r.customer_id);
      lines = forCustomer.map((l) => {
        let dispatched = 0;
        let draft = 0;
        for (const m of mine) {
          if (m.order_id !== l.order_id || Number(m.order_line) !== l.line) continue;
          if (m.status === "dispatched") dispatched += Number(m.pieces) || 0;
          else if (m.status === "draft" && !(m.dispatch_id === r.dispatch_id && Number(m.line_no) === lineNo)) draft += Number(m.pieces) || 0;
        }
        return { ...l, room: orderLineRoom(l.qty, l.dispatched, dispatched, draft) };
      });
    }
    return {
      ordersState: { connected: orders.lines !== null, error: orders.error },
      orders: lines.sort((a, b) => a.due_date.localeCompare(b.due_date) || a.order_id.localeCompare(b.order_id) || a.line - b.line),
      lots: lots.filter((l) => l.available > 0).sort(byLot).map((l) => ({ fg_lot_id: l.fg_lot_id, part_no: l.part_no, date: l.date, available: l.available, location: l.location, bin: l.bin, inspection_id: l.inspection_id })),
    };
  },

  /** Add or change a line of a draft note: the order line (or a typed part), pieces and the FG lots picked. */
  async "line.save"(c, b) {
    c.need("dispatch.edit");
    const r = await mustDn(c.db, b.dispatch_id);
    assertDraft(r);
    const existing = await all(c.db, "dispatch_lines", `?dispatch_id=eq.${q(r.dispatch_id)}`);
    const lineNo = b.line_no ? (cleanInt(b.line_no, "Line", 1, 1000) as number) : null;
    const ex = lineNo ? existing.find((l) => Number(l.line_no) === lineNo) : null;
    if (lineNo && !ex) throw fail(404, `${r.dispatch_id} has no line ${lineNo}.`);
    if (!ex && existing.length >= LIMITS.lines) throw fail(400, `A dispatch note can have at most ${LIMITS.lines} lines.`);
    const pieces = cleanInt(b.pieces, "Pieces", 1, LIMITS.pieces) as number;
    const no = ex ? Number(ex.line_no) : Math.max(0, ...existing.map((l) => Number(l.line_no))) + 1;

    let order: { order_id: string | null; order_line: number | null; from_order: number; part_no: string };
    const orderId = cleanRef(b.order_id, "Order", true);
    let orderCheck: Row | null = null;
    if (orderId && linked("CUSTOMER")) {
      const orderLine = cleanInt(b.order_line, "Order line", 1, 100_000) as number;
      const oo = await openOrders();
      if (oo.error) throw fail(400, `Customer & Order couldn't be reached, so the order line can't be checked: ${oo.error}`);
      const hit = oo.lines!.find((l) => codeKey(l.order_id) === codeKey(orderId) && l.line === orderLine);
      if (!hit) throw fail(400, `${orderId} line ${orderLine} isn't an open order line in Customer & Order.`);
      if (r.customer_id && hit.customer_id !== r.customer_id) throw fail(400, `${hit.order_id} is an order of ${hit.customer_name}, not ${r.customer_name}.`);
      const own = await ownOnOrder(c.db, hit.order_id, hit.line, { dispatch_id: r.dispatch_id, line_no: no });
      const room = orderLineRoom(hit.qty, hit.dispatched, own.dispatched, own.draft);
      if (pieces > room && c.settings.allow_over_dispatch !== "1") throw fail(400, `${hit.order_id} line ${hit.line} needs only ${Math.max(0, room)} more piece(s) (ordered ${hit.qty}).`);
      order = { order_id: hit.order_id, order_line: hit.line, from_order: 1, part_no: hit.part_no };
      orderCheck = { qty: hit.qty, room };
    } else {
      if (c.settings.require_order_link === "1") throw fail(400, linked("CUSTOMER") ? "Pick an open order line." : "Customer & Order isn't connected, and Settings say dispatches must be against its order lines.");
      order = { order_id: orderId || null, order_line: cleanInt(b.order_line, "Order line", 1, 100_000, true), from_order: 0, part_no: cleanRef(b.part_no, "Part number") };
    }

    const stock = await stockOf(c.db, { dispatch_id: r.dispatch_id, line_no: no });
    const avail = new Map(stock.map((l) => [codeKey(l.fg_lot_id), { part_no: l.part_no, available: l.available }]));
    const picks: Pick[] = cleanPicks(b.picks, order.part_no, pieces, avail);
    const fields = { ...order, part_key: codeKey(order.part_no), pieces, notes: text(b.notes, 300) };
    if (ex) await c.db("PATCH", "dispatch_lines", `?id=eq.${q(ex.id)}`, fields);
    else await c.db("POST", "dispatch_lines", "", { ...fields, dispatch_id: r.dispatch_id, line_no: no, date: r.date, status: "draft" });
    for (const p of await all(c.db, "dispatch_picks", `?dispatch_id=eq.${q(r.dispatch_id)}`)) if (Number(p.line_no) === no) await c.db("DELETE", "dispatch_picks", `?id=eq.${q(p.id)}`);
    for (const p of picks) await c.db("POST", "dispatch_picks", "", { dispatch_id: r.dispatch_id, line_no: no, fg_lot_id: p.fg_lot_id, part_no: order.part_no, pieces: p.pieces, status: "draft", date: r.date });
    await c.db("PATCH", "dispatches", `?id=eq.${q(r.id)}`, { updated_at: now(), updated_by: c.me.name });
    await c.audit(ex ? "line.update" : "line.create", `${r.dispatch_id}/${no}`, { ...order, pieces, picks, order_check: orderCheck });
    return { line_no: no };
  },

  async "line.remove"(c, b) {
    c.need("dispatch.edit");
    const r = await mustDn(c.db, b.dispatch_id);
    assertDraft(r);
    const no = cleanInt(b.line_no, "Line", 1, 1000) as number;
    const f = `?dispatch_id=eq.${q(r.dispatch_id)}`;
    const line = (await all(c.db, "dispatch_lines", f)).find((l) => Number(l.line_no) === no);
    if (!line) throw fail(404, `${r.dispatch_id} has no line ${no}.`);
    for (const p of await all(c.db, "dispatch_picks", f)) if (Number(p.line_no) === no) await c.db("DELETE", "dispatch_picks", `?id=eq.${q(p.id)}`);
    await c.db("DELETE", "dispatch_lines", `?id=eq.${q(line.id)}`);
    await c.audit("line.remove", `${r.dispatch_id}/${no}`, { part_no: line.part_no, pieces: line.pieces, order_id: line.order_id });
    return { ok: true };
  },

  /** Dispatch: the picked pieces leave FG stock. The note takes today's production date. */
  async "dispatch.confirm"(c, b) {
    c.need("dispatch.edit");
    const r = await mustDn(c.db, b.dispatch_id);
    assertDraft(r);
    const dn = await dnFull(c.db, r);
    if (!dn.lines.length) throw fail(400, "Add at least one line before dispatching.");
    if (!dn.vehicle_no) throw fail(400, "Enter the vehicle number before dispatching.");
    if (c.settings.require_invoice === "1" && (!dn.invoice_no || !dn.invoice_date)) throw fail(400, "Enter the invoice number and date before dispatching (Settings).");
    for (const l of dn.lines) if (l.picks.reduce((s, p) => s + p.pieces, 0) !== l.pieces) throw fail(400, `Line ${l.line_no}: the lots picked don't add up to ${l.pieces} pieces. Edit the line.`);
    const stock = await stockOf(c.db);
    const short = stock.filter((l) => l.available < 0 && dn.lines.some((x) => x.picks.some((p) => p.fg_lot_id === l.fg_lot_id)));
    if (short.length) throw fail(400, `Not enough pieces left in ${short.map((l) => `${l.fg_lot_id} (${l.on_hand} on hand, ${l.reserved} picked)`).join(", ")}. Pick other lots.`);
    // Order lines: check again that they still need these pieces (skipped when Customer & Order can't be reached).
    let orderCheck = "not linked";
    if (linked("CUSTOMER") && dn.lines.some((l) => l.from_order) && c.settings.allow_over_dispatch !== "1") {
      const oo = await openOrders();
      if (oo.error) orderCheck = `skipped: ${oo.error}`;
      else {
        orderCheck = "ok";
        for (const l of dn.lines.filter((x) => x.from_order)) {
          const hit = oo.lines!.find((o) => o.order_id === l.order_id && o.line === l.order_line);
          const own = await ownOnOrder(c.db, l.order_id!, l.order_line, { dispatch_id: dn.dispatch_id, line_no: l.line_no });
          const room = hit ? orderLineRoom(hit.qty, hit.dispatched, own.dispatched, own.draft) : 0;
          if (l.pieces > room) throw fail(400, `${l.order_id} line ${l.order_line} needs only ${Math.max(0, room)} more piece(s) now. Change line ${l.line_no}.`);
        }
      }
    }
    // Historic entry: an Admin may confirm with an earlier date, never before the note or any FG lot it picks.
    const today = todayOf(c.settings);
    const pickedIds = new Set(dn.lines.flatMap((l) => l.picks.map((p) => p.fg_lot_id)));
    const latestLot = (await all(c.db, "fg_lots")).filter((l) => pickedIds.has(l.fg_lot_id)).map((l) => String(l.date)).sort().pop() ?? null;
    const notBefore = [String(r.date ?? ""), latestLot ?? ""].sort().pop() || null;
    const { date, backdated } = historicDate(b.date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Dispatch date", notBefore, notBeforeLabel: "the note or the FG lots it picks" });
    const f = `?dispatch_id=eq.${q(r.dispatch_id)}`;
    await c.db("PATCH", "dispatches", `?id=eq.${q(r.id)}`, { status: "dispatched", date, dispatched_at: now(), dispatched_by: c.me.name, updated_at: now(), updated_by: c.me.name });
    await c.db("PATCH", "dispatch_lines", f, { status: "dispatched", date });
    await c.db("PATCH", "dispatch_picks", f, { status: "dispatched", date });
    await c.audit("dispatch.confirm", r.dispatch_id, { date, pieces: dn.pieces, lines: dn.lines.map((l) => ({ part_no: l.part_no, pieces: l.pieces, order_id: l.order_id, order_line: l.order_line, picks: l.picks })), vehicle_no: dn.vehicle_no, invoice_no: dn.invoice_no, order_check: orderCheck, ...(backdated ? { backdated: true, entered_on: today } : {}) });
    return { ok: true, date };
  },

  /** Cancel: a draft releases its picked lots; a dispatched note (approvers only) puts its pieces back into FG. */
  async "dispatch.cancel"(c, b) {
    const r = await mustDn(c.db, b.dispatch_id);
    if (r.status === "cancelled") return { ok: true };
    if (r.status === "dispatched") c.need("dispatch.approve");
    else c.need("dispatch.edit");
    const note = required(b.note, "A reason", 300);
    const f = `?dispatch_id=eq.${q(r.dispatch_id)}`;
    await c.db("PATCH", "dispatches", `?id=eq.${q(r.id)}`, { status: "cancelled", cancel_note: note, cancelled_at: now(), cancelled_by: c.me.name, updated_at: now(), updated_by: c.me.name });
    await c.db("PATCH", "dispatch_lines", f, { status: "cancelled" });
    await c.db("PATCH", "dispatch_picks", f, { status: "cancelled" });
    await c.audit("dispatch.cancel", r.dispatch_id, { note, was: r.status });
    return { ok: true };
  },

  /** Dispatch-ready FG pieces against what each customer still has on order. */
  async "ready.list"(c) {
    c.need("stock.view");
    const [orders, lots] = await Promise.all([openOrders(), stockOf(c.db)]);
    const byPart = new Map<string, number>();
    for (const l of lots) byPart.set(codeKey(l.part_no), (byPart.get(codeKey(l.part_no)) ?? 0) + Math.max(0, l.available));
    return { ordersState: { connected: orders.lines !== null, error: orders.error }, rows: orders.lines ? readyVsOrdered(orders.lines, byPart) : [], parts: partTotals(lots) };
  },
};

function adjOut(a: Row) {
  return {
    id: a.id as string,
    fg_lot_id: a.fg_lot_id as string,
    part_no: a.part_no as string,
    delta: Number(a.delta) || 0,
    reason: a.reason as string,
    note: (a.note ?? "") as string,
    status: a.status as "pending" | "approved" | "rejected",
    requested_by_uid: (a.requested_by_uid ?? "") as string,
    requested_by: (a.requested_by ?? "") as string,
    requested_at: (a.requested_at ?? "") as string,
    decided_by: (a.decided_by ?? "") as string,
    decided_at: a.decided_at ?? null,
    decision_note: (a.decision_note ?? "") as string,
  };
}

/** The note's customer: from Customer & Order when connected, otherwise typed. */
async function resolveCustomer(c: Ctx, b: Row) {
  if (linked("CUSTOMER")) {
    const id = text(b.customer_id, 30).toUpperCase();
    if (!id) throw fail(400, "Pick the customer.");
    const { items, state } = await readMaster(c.db, CUSTOMERS, 60_000);
    const hit = items.find((x) => masterKey(String(x.customer_id ?? "")) === masterKey(id));
    if (!hit) throw fail(400, `${id} isn't a customer in Customer & Order.${state.error ? " (Customer & Order couldn't be reached just now.)" : ""}`);
    if (hit.status === "inactive") throw fail(400, `${hit.name} is inactive in Customer & Order.`);
    return { customer_id: String(hit.customer_id), customer_name: String(hit.name ?? hit.customer_id), from_customer: 1 };
  }
  const name = required(b.customer_name, "Customer name", 120);
  return { customer_id: cleanRef(b.customer_id, "Customer ID", true).toUpperCase() || null, customer_name: name, from_customer: 0 };
}

// ---- read API v1: FG stock and dispatches, for Customer & Order, WIP and analytics ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /**
   * FG lots with pieces in stock. pieces = on hand; available = on hand less pieces picked on draft dispatch notes;
   * received = pieces received into the lot (what Quality counts as taken, and WIP as the FG stage's pieces in).
   * adjusted, dispatched, reserved and on_hand are the separate authoritative inventory movements.
   * Keep pieces/available compatible with v1 consumers; the signed on_hand value enables discrepancy checks.
   * include_empty=1 also lists lots with nothing left that were received in the last 366 days, so Quality and WIP
   * still see lots that have been dispatched in full.
   */
  async fg_stock(c, p) {
    const part = codeKey(text(p.get("part_no"), 60));
    const since = p.get("include_empty") === "1" ? addDays(todayOf(c.settings), -365) : null;
    return (await stockOf(c.db))
      .filter((l) => (l.on_hand > 0 || (since !== null && l.date >= since)) && (!part || codeKey(l.part_no) === part))
      .sort(byLot)
      .map((l) => ({ fg_lot_id: l.fg_lot_id, part_no: l.part_no, pieces: Math.max(0, l.on_hand), available: Math.max(0, l.available), received: l.received, adjusted: l.adjusted, dispatched: l.dispatched, reserved: l.reserved, on_hand: l.on_hand, inspection_id: l.inspection_id }));
  },
  /** One row per line of each dispatch note dispatched between from and to (production dates, at most 92 days). */
  async dispatches(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.rangeDays);
    const dns = await dnsWhere(c.db, `?date=gte.${q(from)}&date=lte.${q(to)}&status=eq.dispatched`);
    return dns
      .sort((a, b) => (a.date === b.date ? a.dispatch_id.localeCompare(b.dispatch_id) : a.date.localeCompare(b.date)))
      .flatMap((d) => d.lines.map((l) => ({ dispatch_id: d.dispatch_id, date: d.date, customer_id: d.customer_id, order_id: l.order_id, order_line: l.order_line, part_no: l.part_no, pieces: l.pieces, vehicle: d.vehicle_no, invoice_no: d.invoice_no, lots: l.picks.map((p) => ({ fg_lot_id: p.fg_lot_id, pieces: p.pieces })) })));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [lots, todayLines, pending, drafts] = await Promise.all([
    stockOf(c.db),
    all(c.db, "dispatch_lines", `?date=eq.${q(date)}&status=eq.dispatched`),
    all(c.db, "stock_adjustments", "?status=eq.pending"),
    all(c.db, "dispatches", "?status=eq.draft"),
  ]);
  const ready = lots.reduce((s, l) => s + Math.max(0, l.available), 0);
  const onHand = lots.reduce((s, l) => s + Math.max(0, l.on_hand), 0);
  const dispatched = todayLines.reduce((s, l) => s + (Number(l.pieces) || 0), 0);
  const dns = new Set(todayLines.map((l) => l.dispatch_id)).size;
  const old = drafts.filter((d) => String(d.date) < addDays(date, -2));
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  if (pending.length) alerts.push({ text: `${pending.length} stock adjustment(s) waiting for approval`, level: "info" });
  for (const d of old.slice(0, 5)) alerts.push({ text: `Dispatch note ${d.dispatch_id} (${d.customer_name}) is still a draft since ${d.date}`, level: "warn" });
  const negative = lots.filter((l) => l.available < 0);
  for (const l of negative.slice(0, 5)) alerts.push({ text: `${l.fg_lot_id} has more pieces picked than it holds`, level: "bad" });
  return {
    asOf: now(),
    kpis: [
      { label: "Dispatch-ready pieces", value: ready },
      { label: "FG pieces on hand", value: onHand },
      { label: "Pieces dispatched today", value: dispatched },
      { label: "Dispatch notes today", value: dns },
      { label: "Adjustments waiting", value: pending.length, tone: pending.length ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
    facts: { date, dispatch_ready_pieces: ready, dispatched_pieces_today: dispatched },
  };
}

export default serve({
  id: "dispatch",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["fg_lots", "fg_events", "stock_adjustments", "dispatches", "dispatch_lines", "dispatch_picks", "customer_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (["four_eyes", "require_quality_link", "require_order_link", "allow_over_dispatch", "require_invoice", "allow_backdate"].includes(key)) return v === "1" ? "1" : "0";
    if (key === "locations" || key === "adjust_reasons") {
      const l = parseList(v);
      if (!l.length) throw fail(400, key === "locations" ? "Keep at least one location." : "Keep at least one adjustment reason.");
      return l.join(", ");
    }
    if (key === "transporters") return parseList(v).join(", ");
    return text(v, 200);
  },
  actions,
  read,
  ec2,
  async cron(c) {
    return { customers: await syncMaster(c.db, CUSTOMERS).catch((e) => ({ error: String(e?.message ?? e) })) };
  },
});

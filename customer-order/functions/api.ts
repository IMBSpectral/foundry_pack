// Customer & Order (Foundry OS app 01). Accounts, roles, audit, suite sign-in, the read API, EC2, change
// control (order approval and amendments) and the local copy of approved parts come from the shared kit.
//
// Optional links (the app works without them):
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → approved parts (read "parts").
// - Finished Goods & Dispatch (17): DISPATCH_URL, DISPATCH_READ_KEY, DISPATCH_ANON_KEY → dispatched pieces
//   (read "dispatches", from/to). Without it, dispatched pieces show as "not connected" and the whole line is due.
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import { approve, createRecord, dataOf, discard, history, propose, reject, type RevSpec } from "./_kit/revisions.ts";
import {
  addDays,
  allocateDispatched,
  cleanCustomer,
  cleanDate,
  cleanInt,
  cleanLines,
  cleanSchedule,
  codeKey,
  dayConfig,
  daysBetween,
  dueBucket,
  groupImport,
  lineBalance,
  LIMITS,
  nextCustomerId,
  nextOrderId,
  ORDER_FIELDS,
  ORDER_JSON_FIELDS,
  orderValue,
  parseCsv,
  parseList,
  PERMS,
  productionDate,
  ROLES,
  scheduledTotal,
  SETTINGS,
  type CustomerData,
  type OrderData,
  type OrderLine,
  type ScheduleEntry,
} from "./_shared/model.ts";
import { backdateOn, historicDate } from "./_shared/historic.ts";

const SPEC: RevSpec = { table: "orders", revTable: "order_revisions", keyCol: "order_key", refCol: "order_id", fields: ORDER_FIELDS, jsonFields: ORDER_JSON_FIELDS, auditPrefix: "orders" };
/** Approved parts from Product & Engineering. */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", params: { status: "approved" }, table: "part_refs", refOf: (r) => String(r.part_no ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const parseJson = <T>(s: unknown, fallback: T): T => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return (v ?? fallback) as T;
  } catch {
    return fallback;
  }
};
const soonDays = (s: Record<string, string>) => {
  const n = Number(s.due_soon_days);
  return Number.isInteger(n) && n >= 0 && n <= 90 ? n : 7;
};

// ---- customers ----
function customerOut(r: Row) {
  return {
    customer_id: r.customer_id as string,
    code: r.code as string,
    name: r.name as string,
    tax_id: (r.tax_id ?? "") as string,
    billing_address: (r.billing_address ?? "") as string,
    shipping_address: (r.shipping_address ?? "") as string,
    contacts: parseJson(r.contacts, [] as CustomerData["contacts"]),
    payment_terms: (r.payment_terms ?? "") as string,
    status: (r.status ?? "active") as CustomerData["status"],
    notes: (r.notes ?? "") as string,
    updated_at: r.updated_at ?? null,
    updated_by: (r.updated_by ?? "") as string,
  };
}
async function findCustomer(db: Db, ref: unknown) {
  const s = text(ref, 30).toUpperCase();
  if (!s) return null;
  const byId = ((await db("GET", "customers", `?customer_id=eq.${q(s)}`)) as Row[])[0];
  return byId ?? ((await db("GET", "customers", `?code=eq.${q(s)}`)) as Row[])[0] ?? null;
}
async function mustCustomer(db: Db, ref: unknown) {
  const r = await findCustomer(db, ref);
  if (!r) throw fail(404, `There is no customer ${text(ref, 30)}.`);
  return r;
}

// ---- dispatched pieces from Finished Goods & Dispatch ----
const META = "__meta__";
type DispatchState = { connected: boolean; known: boolean; syncedAt: string | null; error: string | null };
async function dispatchCache(db: Db): Promise<{ byKey: Map<string, number>; state: DispatchState; triedAt: string | null }> {
  const rows = await all(db, "order_dispatched");
  const meta = rows.find((r) => r.ref_key === META);
  const m = parseJson(meta?.data, {} as { error?: string | null; tried_at?: string });
  const connected = !!process.env.DISPATCH_URL && !!process.env.DISPATCH_READ_KEY;
  const byKey = new Map<string, number>();
  for (const r of rows) if (r.ref_key !== META) byKey.set(r.ref_key, Number(r.pieces) || 0);
  return { byKey, state: { connected, known: connected && !!meta?.synced_at, syncedAt: meta?.synced_at ?? null, error: m.error ?? null }, triedAt: m.tried_at ?? null };
}
/** Fetch dispatches since the oldest open order (in 92-day pieces) and keep pieces per order and part. */
async function syncDispatched(db: Db, settings: Record<string, string>): Promise<DispatchState> {
  const cache = await dispatchCache(db);
  if (!cache.state.connected) return cache.state;
  const today = todayOf(settings);
  const open = (await all(db, "orders", "?status=eq.approved")) as Row[];
  let from = open.reduce((m, o) => (o.order_date && o.order_date < m ? o.order_date : m), addDays(today, -30));
  if (from < addDays(today, -730)) from = addDays(today, -730);
  const at = now();
  const metaRow = ((await db("GET", "order_dispatched", `?ref_key=eq.${META}`)) as Row[])[0];
  const writeMeta = async (patch: Row) => {
    if (metaRow) await db("PATCH", "order_dispatched", `?id=eq.${q(metaRow.id)}`, patch);
    else await db("POST", "order_dispatched", "", { ref_key: META, pieces: 0, ...patch });
  };
  const sums = new Map<string, { order_id: string; part_no: string; pieces: number }>();
  try {
    for (let start = from; start <= today; start = addDays(start, 92)) {
      const end = addDays(start, 91) < today ? addDays(start, 91) : today;
      const list = await readModule<Row[]>("DISPATCH", "dispatches", { from: start, to: end });
      for (const d of Array.isArray(list) ? list : []) {
        const order_id = text(d.order_id, 40);
        const part_no = text(d.part_no, 60);
        const pieces = Math.trunc(Number(d.pieces) || 0);
        if (!order_id || !part_no || pieces <= 0) continue;
        // Dispatch names the order line when the note was made from an open order; older rows only the part.
        const line = Math.trunc(Number(d.order_line) || 0);
        const k = `${codeKey(order_id)}|${codeKey(part_no)}${line > 0 ? `|${line}` : ""}`;
        const s = sums.get(k) ?? { order_id, part_no, pieces: 0 };
        s.pieces += pieces;
        sums.set(k, s);
      }
    }
  } catch (e: any) {
    const error = String(e?.message ?? e).slice(0, 300);
    await writeMeta({ data: JSON.stringify({ error, tried_at: at }) });
    return { ...cache.state, error };
  }
  const rows = (await all(db, "order_dispatched")).filter((r) => r.ref_key !== META);
  const have = new Map(rows.map((r) => [r.ref_key as string, r]));
  for (const [k, s] of sums) {
    const ex = have.get(k);
    if (!ex) await db("POST", "order_dispatched", "", { ref_key: k, order_id: s.order_id, part_no: s.part_no, pieces: s.pieces, synced_at: at });
    else if (Number(ex.pieces) !== s.pieces) await db("PATCH", "order_dispatched", `?id=eq.${q(ex.id)}`, { pieces: s.pieces, synced_at: at });
  }
  // A dispatch that was cancelled: its pieces come off orders that were inside the window fetched.
  const inWindow = new Set(open.map((o) => codeKey(o.order_id)));
  for (const [k, ex] of have) if (!sums.has(k) && inWindow.has(k.split("|")[0]) && Number(ex.pieces) !== 0) await db("PATCH", "order_dispatched", `?id=eq.${q(ex.id)}`, { pieces: 0, synced_at: at });
  await writeMeta({ data: JSON.stringify({ error: null, tried_at: at }), synced_at: at });
  return { connected: true, known: true, syncedAt: at, error: null };
}
/** Refresh the dispatched pieces when the copy is older than 5 minutes. Never fails the page. */
async function freshDispatched(db: Db, settings: Record<string, string>) {
  const c = await dispatchCache(db);
  if (c.state.connected && (!c.triedAt || Date.now() - Date.parse(c.triedAt) > 5 * 60_000)) {
    await syncDispatched(db, settings).catch(() => null);
    return dispatchCache(db);
  }
  return c;
}

// ---- orders ----
type Cache = Awaited<ReturnType<typeof dispatchCache>>;
function linesOut(orderId: string, lines: OrderLine[], cache: Cache, schedules: Map<string, ScheduleEntry[]>, today: string, soon: number) {
  const ok = codeKey(orderId);
  const byPart: Record<string, number> = {};
  for (const l of lines) byPart[codeKey(l.part_no)] = cache.byKey.get(`${ok}|${codeKey(l.part_no)}`) ?? 0;
  // Pieces dispatched against a named line count on that line; pieces without a line are shared out by due date.
  const exact = new Map(lines.map((l) => [l.line, cache.byKey.get(`${ok}|${codeKey(l.part_no)}|${l.line}`) ?? 0]));
  const alloc = cache.state.known ? allocateDispatched(lines.map((l) => ({ ...l, qty: Math.max(0, l.qty - (exact.get(l.line) ?? 0)) })), byPart) : null;
  return lines.map((l) => {
    const dispatched = alloc ? (alloc.get(l.line) ?? 0) + (exact.get(l.line) ?? 0) : null;
    const balance = lineBalance(l.qty, dispatched);
    const schedule = schedules.get(`${ok}|${l.line}`) ?? [];
    return { ...l, dispatched, balance, schedule, scheduled: scheduledTotal(schedule), bucket: balance > 0 ? dueBucket(l.due_date, today, soon) : null };
  });
}
function orderOut(r: Row, cache: Cache, schedules: Map<string, ScheduleEntry[]>, today: string, soon: number) {
  const d = dataOf(SPEC, r) as unknown as OrderData;
  const lines = linesOut(r.order_id, Array.isArray(d.lines) ? d.lines : [], cache, schedules, today, soon);
  const status = r.status as "draft" | "approved" | "closed" | "cancelled";
  const balance = lines.reduce((s, l) => s + l.balance, 0);
  return {
    order_id: r.order_id as string,
    order_date: r.order_date as string,
    customer_id: d.customer_id,
    customer_name: d.customer_name ?? "",
    po_no: d.po_no ?? "",
    po_date: d.po_date ?? null,
    notes: d.notes ?? "",
    lines,
    status,
    rev: (r.rev ?? "") as string,
    pending_rev: (r.pending_rev ?? "") as string,
    approved_at: r.approved_at ?? null,
    close_note: (r.close_note ?? "") as string,
    closed_at: r.closed_at ?? null,
    closed_by: (r.closed_by ?? "") as string,
    value: orderValue(lines),
    pieces_ordered: lines.reduce((s, l) => s + l.qty, 0),
    pieces_balance: balance,
    dispatch_known: cache.state.known,
    open: status === "approved" && balance > 0,
    complete: status === "approved" && cache.state.known && balance === 0,
    created_by: (r.created_by ?? "") as string,
    updated_at: r.updated_at ?? null,
    updated_by: (r.updated_by ?? "") as string,
  };
}
type Order = ReturnType<typeof orderOut>;

async function scheduleMap(db: Db, orderKey?: string) {
  const rows = await all(db, "order_schedules", orderKey ? `?order_key=eq.${q(orderKey)}` : "");
  return new Map(rows.map((r) => [`${r.order_key}|${Number(r.line)}`, parseJson(r.entries, [] as ScheduleEntry[])]));
}
async function findOrder(db: Db, id: unknown) {
  return ((await db("GET", "orders", `?order_key=eq.${q(codeKey(text(id, 40)))}`)) as Row[])[0] ?? null;
}
async function mustOrder(db: Db, id: unknown) {
  const r = await findOrder(db, id);
  if (!r) throw fail(404, `There is no order ${text(id, 40)}.`);
  return r;
}

/** Every line number this order has ever used (so a removed line's number is never given to a new line). */
async function usedLineNumbers(db: Db, r: Row | null) {
  if (!r) return [];
  const nums = new Set<number>();
  for (const l of parseJson(r.lines, [] as OrderLine[])) nums.add(Number(l.line));
  for (const v of (await db("GET", "order_revisions", `?ekey=eq.${q(r.order_key)}`)) as Row[]) for (const l of parseJson<{ lines?: OrderLine[] }>(v.snapshot, {}).lines ?? []) nums.add(Number(l.line));
  return [...nums].filter((n) => Number.isInteger(n) && n > 0);
}

/** Order data from a form: the customer from the master, the lines checked against approved parts. */
async function cleanOrder(c: Ctx, b: Row, existing: Row | null): Promise<OrderData> {
  const cust = await mustCustomer(c.db, b.customer_id);
  if (cust.status === "inactive" && cust.customer_id !== existing?.customer_id) throw fail(400, `${cust.name} is inactive. Make them active before taking orders.`);
  const lines = cleanLines(b.lines, await usedLineNumbers(c.db, existing));
  const { items, state } = await readMaster(c.db, PARTS, 60_000);
  const parts = new Map(items.map((p) => [masterKey(String(p.part_no ?? "")), p]));
  const missing: string[] = [];
  for (const l of lines) {
    const p = parts.get(masterKey(l.part_no));
    if (p && (p.status === undefined || p.status === "approved")) {
      l.part_no = String(p.part_no);
      l.from_product = true;
    } else {
      l.from_product = false;
      missing.push(l.part_no);
    }
  }
  if (missing.length && c.settings.require_part_link === "1")
    throw fail(400, state.connected ? `Not approved in Product & Engineering: ${[...new Set(missing)].join(", ")}.${state.error ? " (Product & Engineering couldn't be reached just now.)" : ""}` : "Product & Engineering isn't connected, and Settings say parts must come from it.");
  const po_date = b.po_date ? cleanDate(b.po_date, "PO date") : null;
  return { customer_id: cust.customer_id, customer_name: cust.name, po_no: text(b.po_no, 60), po_date, notes: text(b.notes, 1000), lines };
}

/** An amendment can't take a line below what has been dispatched or below its delivery schedule. */
async function checkAgainstProgress(c: Ctx, r: Row, d: OrderData) {
  const cache = await dispatchCache(c.db);
  const sched = await scheduleMap(c.db, r.order_key);
  const before = linesOut(r.order_id, parseJson(r.lines, [] as OrderLine[]), cache, sched, todayOf(c.settings), 0);
  const after = new Map(d.lines.map((l) => [l.line, l]));
  for (const l of before) {
    const n = after.get(l.line);
    if (!n) {
      if (l.dispatched) throw fail(400, `Line ${l.line} (${l.part_no}) has ${l.dispatched} pieces dispatched, so it can't be removed.`);
      continue;
    }
    if (codeKey(n.part_no) !== codeKey(l.part_no) && l.dispatched) throw fail(400, `Line ${l.line} has pieces dispatched, so its part can't change. Add a new line instead.`);
    if (l.dispatched !== null && n.qty < l.dispatched) throw fail(400, `Line ${l.line} (${l.part_no}): ${l.dispatched} pieces are already dispatched, so the quantity can't be below that.`);
  }
  for (const l of d.lines) {
    const s = scheduledTotal(sched.get(`${r.order_key}|${l.line}`) ?? []);
    if (s > l.qty) throw fail(400, `Line ${l.line} (${l.part_no}) has ${s} pieces scheduled. Change its delivery schedule before cutting it to ${l.qty}.`);
  }
}

async function createOrder(c: Ctx, d: OrderData, note: string, orderDate?: unknown) {
  const today = todayOf(c.settings);
  // Historic entry (go-live migration): an Admin may give an earlier order date; the SO number takes that date's year.
  const { date, backdated } = historicDate(orderDate, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Order date" });
  for (let tries = 0; ; tries++) {
    const ids = (await all(c.db, "orders", `?order_id=like.${q(`SO-${date.slice(0, 4)}-%`)}`)).map((r) => String(r.order_id));
    const order_id = nextOrderId(date, ids);
    try {
      await createRecord(c, SPEC, codeKey(order_id), order_id, d as unknown as Row, { order_id, order_date: date, created_by: c.me.name }, note);
      if (backdated) await c.audit("orders.backdated", order_id, { order_date: date, entered_on: today });
      return order_id;
    } catch (e) {
      if (tries >= 3) throw e; // someone else took the same number: try the next one
    }
  }
}

function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays = 366) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : addDays(to, -30);
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}

async function allOrders(db: Db, settings: Record<string, string>, cache: Cache, query = "") {
  const sched = await scheduleMap(db);
  const today = todayOf(settings);
  const soon = soonDays(settings);
  return (await all(db, "orders", query)).map((r) => orderOut(r, cache, sched, today, soon));
}
const byOrderId = (a: { order_id: string }, b: { order_id: string }) => b.order_id.localeCompare(a.order_id, undefined, { numeric: true });

/** Open lines (approved orders with pieces still to dispatch), soonest due first. */
function openLines(orders: Order[]) {
  return orders
    .filter((o) => o.status === "approved")
    .flatMap((o) => o.lines.filter((l) => l.balance > 0).map((l) => ({ ...l, order_id: o.order_id, customer_id: o.customer_id, customer_name: o.customer_name, po_no: o.po_no })))
    .sort((a, b) => (a.due_date === b.due_date ? a.order_id.localeCompare(b.order_id) || a.line - b.line : a.due_date.localeCompare(b.due_date)));
}

const termsOf = (c: Ctx) => parseList(c.settings.payment_terms);

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** The overview: open orders, overdue and due-soon lines, orders waiting for approval. */
  async overview(c) {
    c.need("orders.view");
    const cache = await freshDispatched(c.db, c.settings);
    const orders = await allOrders(c.db, c.settings, cache, "").then((l) => l.filter((o) => o.status === "draft" || o.status === "approved"));
    const lines = openLines(orders);
    const customers = await all(c.db, "customers");
    const today = todayOf(c.settings);
    return {
      today,
      soonDays: soonDays(c.settings),
      dispatchState: cache.state,
      stats: {
        customers_active: customers.filter((x) => x.status === "active").length,
        orders_open: orders.filter((o) => o.open).length,
        waiting_approval: orders.filter((o) => o.pending_rev).length,
        lines_overdue: lines.filter((l) => l.bucket === "overdue").length,
        pieces_overdue: lines.filter((l) => l.bucket === "overdue").reduce((s, l) => s + l.balance, 0),
        pieces_due_soon: lines.filter((l) => l.bucket === "due_soon").reduce((s, l) => s + l.balance, 0),
        pieces_open: lines.reduce((s, l) => s + l.balance, 0),
      },
      waiting: orders.filter((o) => o.pending_rev).sort(byOrderId),
      urgent: lines.filter((l) => l.bucket !== "later").slice(0, 100),
    };
  },

  /** What the forms offer: customers, approved parts, payment terms. */
  async options(c) {
    c.need("orders.view");
    const [{ items, state }, customers] = await Promise.all([readMaster(c.db, PARTS), all(c.db, "customers")]);
    return {
      customers: customers
        .map(customerOut)
        .filter((x) => x.status !== "inactive")
        .map((x) => ({ customer_id: x.customer_id, code: x.code, name: x.name, status: x.status }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      parts: items
        .filter((p) => p.part_no && (p.status === undefined || p.status === "approved"))
        .map((p) => ({ part_no: String(p.part_no), description: String(p.description ?? ""), rev: String(p.rev ?? "") }))
        .sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true })),
      partsState: state,
      requirePartLink: c.settings.require_part_link === "1",
      paymentTerms: termsOf(c),
    };
  },

  async "parts.sync"(c) {
    c.need("orders.edit");
    return { state: await syncMaster(c.db, PARTS) };
  },
  async "dispatch.sync"(c) {
    c.need("orders.view");
    return { state: await syncDispatched(c.db, c.settings) };
  },

  // ---- customers ----
  /** Name-only entry from the sales order form. The customer master remains the owner. */
  async "customers.quick_create"(c, b) {
    c.need("customers.edit");
    const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 120) throw fail(400, "Enter a customer name of 1 to 120 characters.");
    const nameKey = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
    const option = (r: Row) => {
      const { customer_id, code, name, status } = customerOut(r);
      return { customer_id, code, name, status };
    };
    for (let tries = 0; ; tries++) {
      const rows = await all(c.db, "customers");
      const matches = rows.filter((r) => nameKey(r.name) === nameKey(name));
      if (matches.length > 1) throw fail(400, "More than one customer has this name. Select the correct customer by its code.");
      if (matches.length === 1) {
        const customer = option(matches[0]);
        if (customer.status === "inactive") throw fail(400, "This customer already exists but is inactive. Reactivate it in Customers before using it.");
        return { customer, created: false };
      }
      const customer_id = nextCustomerId(rows.map((r) => String(r.customer_id)));
      const usedCodes = new Set(rows.map((r) => String(r.code).toUpperCase()));
      let code = customer_id;
      for (let suffix = 1; usedCodes.has(code); suffix++) code = `${customer_id}-${suffix}`;
      const d = cleanCustomer({ code, name, status: "active" }, termsOf(c));
      const row = { ...d, contacts: JSON.stringify(d.contacts), customer_id, created_at: now(), created_by: c.me.name, updated_at: now(), updated_by: c.me.name };
      try {
        await c.db("POST", "customers", "", row);
      } catch (e) {
        if (tries >= 3) throw e;
        continue;
      }
      await c.audit("customers.create", customer_id, { code: d.code, name: d.name, source: "order_form" });
      return { customer: option(row), created: true };
    }
  },

  async "customers.list"(c) {
    c.need("customers.view");
    const cache = await dispatchCache(c.db);
    const orders = c.can("orders.view") ? await allOrders(c.db, c.settings, cache, "?status=eq.approved") : [];
    const open = new Map<string, { orders: number; pieces: number }>();
    for (const o of orders.filter((x) => x.open)) {
      const t = open.get(o.customer_id) ?? { orders: 0, pieces: 0 };
      t.orders++;
      t.pieces += o.pieces_balance;
      open.set(o.customer_id, t);
    }
    return {
      customers: (await all(c.db, "customers"))
        .map(customerOut)
        .map((x) => ({ ...x, open_orders: open.get(x.customer_id)?.orders ?? 0, open_pieces: open.get(x.customer_id)?.pieces ?? 0 }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      paymentTerms: termsOf(c),
    };
  },

  async "customers.get"(c, b) {
    c.need("customers.view");
    const r = await mustCustomer(c.db, b.customer_id);
    const cache = await dispatchCache(c.db);
    const orders = c.can("orders.view") ? (await allOrders(c.db, c.settings, cache, `?customer_id=eq.${q(r.customer_id)}`)).sort(byOrderId) : [];
    return { customer: customerOut(r), orders, dispatchState: cache.state, paymentTerms: termsOf(c) };
  },

  async "customers.save"(c, b) {
    c.need("customers.edit");
    const d = cleanCustomer((b.data ?? {}) as Row, termsOf(c));
    const row = { ...d, contacts: JSON.stringify(d.contacts) };
    const dup = ((await c.db("GET", "customers", `?code=eq.${q(d.code)}`)) as Row[])[0];
    if (b.customer_id) {
      const ex = await mustCustomer(c.db, b.customer_id);
      if (dup && dup.id !== ex.id) throw fail(400, `Code ${d.code} is already used by ${dup.name}.`);
      await c.db("PATCH", "customers", `?id=eq.${q(ex.id)}`, { ...row, updated_at: now(), updated_by: c.me.name });
      const changed = Object.keys(d).filter((k) => JSON.stringify((customerOut(ex) as Row)[k]) !== JSON.stringify((d as Row)[k]));
      await c.audit("customers.update", ex.customer_id, { changed, status: d.status });
      return { customer_id: ex.customer_id };
    }
    if (dup) throw fail(400, `Code ${d.code} is already used by ${dup.name}.`);
    for (let tries = 0; ; tries++) {
      const customer_id = nextCustomerId((await all(c.db, "customers")).map((r) => String(r.customer_id)));
      try {
        await c.db("POST", "customers", "", { ...row, customer_id, created_at: now(), created_by: c.me.name, updated_at: now(), updated_by: c.me.name });
        await c.audit("customers.create", customer_id, { code: d.code, name: d.name });
        return { customer_id };
      } catch (e) {
        if (tries >= 3) throw e;
      }
    }
  },

  // ---- orders ----
  async "orders.list"(c, b) {
    c.need("orders.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const cache = await freshDispatched(c.db, c.settings);
    const status = text(b.status, 20);
    const cust = text(b.customer_id, 30).toUpperCase();
    const part = codeKey(text(b.part, 60));
    let orders = await allOrders(c.db, c.settings, cache, `?order_date=gte.${q(from)}&order_date=lte.${q(to)}`);
    orders = orders.filter(
      (o) =>
        (!status || (status === "open" ? o.open : status === "waiting" ? !!o.pending_rev : status === "complete" ? o.complete : o.status === status)) &&
        (!cust || o.customer_id === cust) &&
        (!part || o.lines.some((l) => codeKey(l.part_no) === part)),
    );
    return { from, to, orders: orders.sort(byOrderId), dispatchState: cache.state };
  },

  async "orders.get"(c, b) {
    c.need("orders.view");
    const r = await mustOrder(c.db, b.order_id);
    const cache = await freshDispatched(c.db, c.settings);
    const order = orderOut(r, cache, await scheduleMap(c.db, r.order_key), todayOf(c.settings), soonDays(c.settings));
    const cust = await findCustomer(c.db, order.customer_id);
    return { order, customer: cust ? customerOut(cust) : null, revisions: await history(c.db, SPEC, r.order_key), fourEyes: c.settings.four_eyes === "1", dispatchState: cache.state };
  },

  /** A new order is a draft until approved. */
  async "orders.create"(c, b) {
    c.need("orders.edit");
    const d = await cleanOrder(c, b, null);
    const order_id = await createOrder(c, d, text(b.note, 300) || "New order", b.order_date);
    return { order_id };
  },

  /** Edit a draft, or propose an amendment to an approved order (it waits for approval; history is kept). */
  async "orders.propose"(c, b) {
    c.need("orders.edit");
    const r = await mustOrder(c.db, b.order_id);
    if (r.status !== "draft" && r.status !== "approved") throw fail(400, `Order ${r.order_id} is ${r.status} and can't be changed.`);
    const d = await cleanOrder(c, b, r);
    if (r.status === "approved") {
      if (!text(b.note, 300)) throw fail(400, "Say why the order is amended (e.g. customer PO amendment 2).");
      await checkAgainstProgress(c, r, d);
    }
    return propose(c, SPEC, r, d as unknown as Row, text(b.note, 300));
  },

  async "orders.approve"(c, b) {
    c.need("orders.approve");
    const r = await mustOrder(c.db, b.order_id);
    return approve(c, SPEC, r, text(b.note, 300), async (snap) => {
      const d = snap as unknown as OrderData;
      const cust = await mustCustomer(c.db, d.customer_id);
      if (cust.status !== "active") throw fail(400, `${cust.name} is ${cust.status === "on_hold" ? "on hold" : "inactive"}. Orders for them can't be approved.`);
      if (!Array.isArray(d.lines) || !d.lines.length) throw fail(400, "The order has no lines.");
      if (r.status === "approved") await checkAgainstProgress(c, r, d);
    });
  },

  async "orders.reject"(c, b) {
    c.need("orders.approve");
    await reject(c, SPEC, await mustOrder(c.db, b.order_id), text(b.note, 300));
    return { ok: true };
  },

  async "orders.discard"(c, b) {
    c.need("orders.edit");
    const r = await mustOrder(c.db, b.order_id);
    if (!r.rev) throw fail(400, "This order has never been approved. Cancel it instead.");
    await discard(c, SPEC, r, "orders.approve");
    return { ok: true };
  },

  /** Close an approved order (fully delivered, or short-closed with a reason). */
  async "orders.close"(c, b) {
    c.need("orders.approve");
    const r = await mustOrder(c.db, b.order_id);
    if (r.status !== "approved") throw fail(400, "Only an approved order can be closed.");
    if (r.pending_rev) throw fail(400, "An amendment is waiting. Approve, reject or discard it first.");
    const cache = await dispatchCache(c.db);
    const o = orderOut(r, cache, new Map(), todayOf(c.settings), 0);
    const note = text(b.note, 300);
    if (!o.complete && !note) throw fail(400, `${o.pieces_balance} piece(s) are still to dispatch${o.dispatch_known ? "" : " as far as this app knows (Dispatch isn't connected)"}. Say why the order is closed short.`);
    await c.db("PATCH", "orders", `?id=eq.${q(r.id)}`, { status: "closed", close_note: note, closed_at: now(), closed_by: c.me.name, updated_at: now(), updated_by: c.me.name });
    await c.audit("orders.close", r.order_id, { note, balance: o.pieces_balance, dispatch_known: o.dispatch_known });
    return { ok: true };
  },

  async "orders.reopen"(c, b) {
    c.need("orders.approve");
    const r = await mustOrder(c.db, b.order_id);
    if (r.status !== "closed") throw fail(400, "Only a closed order can be reopened.");
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "orders", `?id=eq.${q(r.id)}`, { status: "approved", updated_at: now(), updated_by: c.me.name });
    await c.audit("orders.reopen", r.order_id, { note, was_closed_by: r.closed_by });
    return { ok: true };
  },

  /** Cancel: a draft by anyone who enters orders; an approved order only by an approver, with a reason. */
  async "orders.cancel"(c, b) {
    const r = await mustOrder(c.db, b.order_id);
    if (r.status === "cancelled") return { ok: true };
    if (r.status === "closed") throw fail(400, "A closed order can't be cancelled.");
    const note = required(b.note, "A reason", 300);
    if (r.status === "approved") {
      c.need("orders.approve");
      const cache = await dispatchCache(c.db);
      const o = orderOut(r, cache, new Map(), todayOf(c.settings), 0);
      if (o.lines.some((l) => l.dispatched)) throw fail(400, "Pieces have been dispatched against this order, so it can't be cancelled. Close it instead.");
    } else c.need("orders.edit");
    const draft = ((await c.db("GET", "order_revisions", `?ekey=eq.${q(r.order_key)}&status=eq.draft`)) as Row[])[0];
    if (draft) await c.db("PATCH", "order_revisions", `?id=eq.${q(draft.id)}`, { status: "rejected", decided_by: c.me.uid, decided_by_name: c.me.name, decided_at: now(), decision_note: `Order cancelled: ${note}` });
    await c.db("PATCH", "orders", `?id=eq.${q(r.id)}`, { status: "cancelled", pending_rev: "", close_note: note, closed_at: now(), closed_by: c.me.name, updated_at: now(), updated_by: c.me.name });
    await c.audit("orders.cancel", r.order_id, { note, was: r.status });
    return { ok: true };
  },

  /** Split a line into delivery dates. The total can't be more than the line's pieces. */
  async "schedule.save"(c, b) {
    c.need("orders.edit");
    const r = await mustOrder(c.db, b.order_id);
    if (r.status !== "draft" && r.status !== "approved") throw fail(400, `Order ${r.order_id} is ${r.status}.`);
    const lineNo = cleanInt(b.line, "Line", 1, 100_000) as number;
    const line = parseJson(r.lines, [] as OrderLine[]).find((l) => l.line === lineNo);
    if (!line) throw fail(404, `Order ${r.order_id} has no line ${lineNo}.`);
    const entries = cleanSchedule(b.entries, line.qty);
    const ex = ((await c.db("GET", "order_schedules", `?order_key=eq.${q(r.order_key)}&line=eq.${lineNo}`)) as Row[])[0];
    if (ex) await c.db("PATCH", "order_schedules", `?id=eq.${q(ex.id)}`, { entries: JSON.stringify(entries), updated_at: now(), updated_by: c.me.name });
    else await c.db("POST", "order_schedules", "", { order_key: r.order_key, order_id: r.order_id, line: lineNo, entries: JSON.stringify(entries), updated_at: now(), updated_by: c.me.name });
    await c.audit("schedule.save", `${r.order_id}/${lineNo}`, { entries, was: ex ? parseJson(ex.entries, []) : [] });
    return { ok: true };
  },

  /** Lines still to dispatch with their due state (overdue, due soon, later). */
  async "due.list"(c, b) {
    c.need("orders.view");
    const cache = await freshDispatched(c.db, c.settings);
    const lines = openLines(await allOrders(c.db, c.settings, cache, "?status=eq.approved"));
    const bucket = text(b.bucket, 20);
    return { today: todayOf(c.settings), soonDays: soonDays(c.settings), dispatchState: cache.state, lines: bucket ? lines.filter((l) => l.bucket === bucket) : lines };
  },

  /** Import orders from CSV as drafts. dry_run checks the file and shows what would be made. */
  async "orders.import"(c, b) {
    c.need("orders.edit");
    const csv = String(b.csv ?? "");
    if (csv.length > 1_000_000) throw fail(400, "The file is too big (1 MB at most).");
    const { orders, errors } = groupImport(parseCsv(csv));
    const customers = (await all(c.db, "customers")).map(customerOut);
    const plan: { customer_id: string; customer_name: string; po_no: string; po_date: string | null; lines: number; pieces: number; rows: number[] }[] = [];
    const ready: OrderData[] = [];
    const { items } = await readMaster(c.db, PARTS, 60_000);
    const parts = new Map(items.filter((p) => p.status === undefined || p.status === "approved").map((p) => [masterKey(String(p.part_no ?? "")), String(p.part_no)]));
    for (const o of orders) {
      const cust = customers.find((x) => x.customer_id === o.customer || x.code === o.customer);
      const rows = o.lines.map((l) => l.row);
      if (!cust) {
        errors.push({ row: rows[0], error: `There is no customer ${o.customer}.` });
        continue;
      }
      if (cust.status === "inactive") {
        errors.push({ row: rows[0], error: `${cust.name} is inactive.` });
        continue;
      }
      const lines: OrderLine[] = o.lines.map((l, i) => ({ line: i + 1, part_no: parts.get(masterKey(l.part_no)) ?? l.part_no, from_product: parts.has(masterKey(l.part_no)), qty: l.qty, price: l.price, due_date: l.due_date, priority: l.priority }));
      const missing = o.lines.filter((l) => !parts.has(masterKey(l.part_no)));
      if (missing.length && c.settings.require_part_link === "1") {
        for (const l of missing) errors.push({ row: l.row, error: `${l.part_no} isn't an approved part in Product & Engineering.` });
        continue;
      }
      plan.push({ customer_id: cust.customer_id, customer_name: cust.name, po_no: o.po_no, po_date: o.po_date, lines: lines.length, pieces: lines.reduce((s, l) => s + l.qty, 0), rows });
      ready.push({ customer_id: cust.customer_id, customer_name: cust.name, po_no: o.po_no, po_date: o.po_date, notes: "Imported from CSV", lines });
    }
    errors.sort((a, b) => a.row - b.row);
    if (b.dry_run || errors.length) return { created: [], plan, errors };
    const created: string[] = [];
    for (const d of ready) created.push(await createOrder(c, d, "Imported from CSV"));
    await c.audit("orders.import", `${created.length} order(s)`, { created });
    return { created, plan, errors: [] };
  },
};

// ---- read API v1: customers and open order lines, for Planning, Dispatch and analytics ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  async customers(c) {
    return (await all(c.db, "customers")).map((r) => ({ customer_id: r.customer_id, code: r.code, name: r.name, status: r.status })).sort((a, b) => String(a.customer_id).localeCompare(String(b.customer_id)));
  },
  /**
   * Lines of approved orders with pieces still to dispatch. dispatched is null when Dispatch isn't connected
   * (then balance is the whole quantity). Optional filters: customer_id, part_no.
   */
  async open_orders(c, p) {
    // Planning import needs outstanding quantities from a successful live dispatch sync.
    if (p.get("fresh_balance") === "1") {
      const state = await syncDispatched(c.db, c.settings);
      if (!state.connected || !state.known || state.error) throw fail(409, "Dispatch balance could not be verified. Retry before importing demand.");
    }
    const cache = await dispatchCache(c.db);
    const cust = text(p.get("customer_id"), 30).toUpperCase();
    const part = codeKey(text(p.get("part_no"), 60));
    return openLines(await allOrders(c.db, c.settings, cache, "?status=eq.approved"))
      .filter((l) => (!cust || l.customer_id === cust) && (!part || codeKey(l.part_no) === part))
      .map((l) => ({ order_id: l.order_id, line: l.line, customer_id: l.customer_id, customer_name: l.customer_name, part_no: l.part_no, qty: l.qty, due_date: l.due_date, dispatched: l.dispatched, balance: l.balance, priority: l.priority }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const cache = await dispatchCache(c.db);
  const orders = await allOrders(c.db, c.settings, cache, "").then((l) => l.filter((o) => o.status === "draft" || o.status === "approved"));
  const lines = openLines(orders);
  const due7 = lines.filter((l) => l.due_date >= date && l.due_date <= addDays(date, 6)).reduce((s, l) => s + l.balance, 0);
  const overdue = lines.filter((l) => l.due_date < date);
  const overduePieces = overdue.reduce((s, l) => s + l.balance, 0);
  const waiting = orders.filter((o) => o.pending_rev).length;
  const open = orders.filter((o) => o.open).length;
  const hint = cache.state.known ? undefined : "Dispatch isn't connected: ordered pieces, nothing deducted for dispatches";
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const l of overdue.slice(0, 5)) alerts.push({ text: `${l.order_id} line ${l.line} (${l.part_no}, ${l.customer_name}): ${l.balance} pcs overdue since ${l.due_date}`, level: "bad" });
  if (overdue.length > 5) alerts.push({ text: `${overdue.length - 5} more overdue order line(s)`, level: "bad" });
  if (waiting) alerts.push({ text: `${waiting} order(s) waiting for approval`, level: "info" });
  if (cache.state.connected && cache.state.error) alerts.push({ text: `Dispatched pieces couldn't be fetched from Dispatch: ${cache.state.error}`, level: "warn" });
  return {
    asOf: now(),
    kpis: [
      { label: "Open customer orders", value: open },
      { label: "Pieces due in 7 days", value: due7, hint },
      { label: "Overdue pieces", value: overduePieces, tone: overduePieces ? ("bad" as const) : ("good" as const), hint },
      { label: "Orders waiting for approval", value: waiting, tone: waiting ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
    facts: { date, customer_orders_open: open, order_pieces_due_7d: due7 },
  };
}

export default serve({
  id: "customer-order",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["customers", "orders", "order_revisions", "order_schedules", "order_dispatched", "part_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "four_eyes" || key === "require_part_link" || key === "allow_backdate") return v === "1" ? "1" : "0";
    if (key === "rev_scheme") {
      if (v !== "letters" && v !== "numbers") throw fail(400, "Amendments are numbered with letters or numbers.");
      return v;
    }
    if (key === "due_soon_days") return String(cleanInt(v, "Due soon (days)", 0, 90));
    if (key === "payment_terms") {
      const l = parseList(v);
      if (!l.length) throw fail(400, "Keep at least one payment term.");
      return l.join(", ");
    }
    if (key === "currency") {
      const s = v.toUpperCase();
      if (!/^[A-Z]{3}$/.test(s)) throw fail(400, "Currency is a 3-letter code such as INR or USD.");
      return s;
    }
    return text(v, 200);
  },
  actions,
  read,
  ec2,
  async cron(c) {
    const [dispatch, parts] = await Promise.all([syncDispatched(c.db, c.settings).catch((e) => ({ error: String(e?.message ?? e) })), syncMaster(c.db, PARTS).catch((e) => ({ error: String(e?.message ?? e) }))]);
    return { dispatch, parts, limits: LIMITS.rangeDays };
  },
});

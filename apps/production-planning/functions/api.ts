// Production Planning (Foundry OS app 04). Accounts, roles, audit, suite sign-in, the read API, EC2,
// change control (plan approval) and the local copies of parts and patterns come from the shared kit (functions/_kit).
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import { approve, createRecord, dataOf, discard, history, propose, reject, type RevSpec } from "./_kit/revisions.ts";
import {
  addDays,
  capacityFrom,
  capacityLoad,
  cleanCavities,
  cleanDate,
  cleanDemand,
  cleanPartNo,
  cleanPlanLines,
  cleanPriority,
  cleanQty,
  compareOrders,
  CAPACITY_KEYS,
  daysBetween,
  formatOrderId,
  isOverdue,
  keyOf,
  layoutsForPart,
  mergePlanActual,
  mouldsNeeded,
  nextOrderSeq,
  parseDemandCsv,
  parseList,
  PERMS,
  PLAN_FIELDS,
  PLAN_JSON_FIELDS,
  planIdFor,
  PRIORITIES,
  ROLES,
  SETTINGS,
  todayFor,
  weekDays,
  weekStart,
  type Layout,
  type Moulded,
  type PartInfo,
  type PlanData,
  type PlanLine,
  type Pour,
} from "./_shared/model.ts";

const SPEC: RevSpec = { table: "plans", revTable: "plan_revisions", keyCol: "plan_key", refCol: "plan_id", fields: PLAN_FIELDS, jsonFields: PLAN_JSON_FIELDS, auditPrefix: "plans" };
/** Approved parts from Product & Engineering (env PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY). */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", params: { status: "approved" }, table: "part_refs", refOf: (r) => String(r.part_no ?? "") };
/** Approved layouts from Pattern & Tooling (env PATTERN_URL, PATTERN_READ_KEY, PATTERN_ANON_KEY). */
const PATTERNS: MasterSpec = { prefix: "PATTERN", name: "patterns", table: "pattern_refs", refOf: (r) => String(r.pattern_code ?? "") };
/** Moulding (06) and Pouring (10) are read live, with a short timeout. */
const LIVE_TIMEOUT_MS = 5000;
const MAX_RANGE_DAYS = 62;

const now = () => new Date().toISOString();

// ---------------- links ----------------
type LiveState = { connected: boolean; error: string | null };
async function live<T>(prefix: string, name: string, params: Record<string, string>): Promise<{ data: T | null; state: LiveState }> {
  if (!process.env[`${prefix}_URL`] || !process.env[`${prefix}_READ_KEY`]) return { data: null, state: { connected: false, error: null } };
  try {
    const data = await Promise.race([
      readModule<T>(prefix, name, params),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("No answer within 5 seconds.")), LIVE_TIMEOUT_MS)),
    ]);
    return { data: data ?? null, state: { connected: true, error: null } };
  } catch (e: any) {
    return { data: null, state: { connected: true, error: String(e?.message ?? e).slice(0, 300) } };
  }
}

/** Parts by upper-case part number: weight, grade and route. */
async function partsMap(db: Db, maxAgeMs?: number) {
  const { items, state } = await readMaster(db, PARTS, maxAgeMs);
  const map: Record<string, PartInfo & { part_no: string; description: string; rev: string; net_wt: number | null; route: { op: string; outsourced: boolean; note: string }[] }> = {};
  for (const p of items) {
    map[masterKey(String(p.part_no))] = {
      part_no: String(p.part_no),
      description: String(p.description ?? ""),
      rev: String(p.rev ?? ""),
      material_code: p.material_code ?? null,
      net_wt: p.net_wt ?? null,
      gross_wt: p.gross_wt ?? null,
      route: Array.isArray(p.route) ? p.route : [],
    };
  }
  return { map, state };
}

// Stable source identifier: the sales module owns order ID and line number.
// Never guess which unrelated manual demand was meant to satisfy a sales line.
async function salesDemandPreview(db: Db) {
  const linked = await readModule<Row[]>("CUSTOMER", "open_orders", { fresh_balance: "1" });
  if (!Array.isArray(linked)) throw fail(409, "Customer & Order is not connected.");
  const existing = await all(db, "demand");
  const production = await all(db, "orders");
  const byId = new Map(existing.map(d => [String(d.id), d]));
  const lines = linked.flatMap(r => {
    if (!/^SO-[A-Z0-9-]+$/i.test(String(r.order_id)) || !Number.isSafeInteger(Number(r.line)) || Number(r.line) <= 0 || !Number.isSafeInteger(Number(r.balance)) || Number(r.balance) <= 0 || r.dispatched == null) return [];
    const id = "sales-" + String(r.order_id).toUpperCase() + "-" + Number(r.line);
    const d = cleanDemand({customer:r.customer_name, part_no:r.part_no, qty:r.balance, due_date:r.due_date, note: `${r.order_id} · line ${r.line} · approved sales order`});
    const old = byId.get(id);
    const similar = (o: Row) => String(o.customer ?? "").trim().toLowerCase() === d.customer.toLowerCase() && keyOf(o.part_no) === keyOf(d.part_no) && o.status !== "cancelled" && o.status !== "closed";
    const changed = old && (old.source !== "sales" || keyOf(old.part_no) !== keyOf(d.part_no) || Number(old.qty) !== d.qty || old.due_date !== d.due_date || old.customer !== d.customer);
    const overlap = !old && (existing.some(o => o.source !== "sales" && similar(o)) || production.some(o => !o.demand_id && similar(o)));
    const state = old ? (changed || old.status === "cancelled" ? "review" : "imported") : overlap ? "review" : "ready";
    const reason = changed ? "Sales line or outstanding quantity changed. Review original demand/order; not overwritten." : old?.status === "cancelled" ? "Previously cancelled. Review before planning." : old ? "Already imported (" + old.status + ")" : overlap ? "Similar manual demand or production order exists. Review to avoid double planning." : "";
    return [{ id, order_id:String(r.order_id), line:Number(r.line), ...d, priority:r.priority, state, reason }];
  });
  const current = new Set(lines.map(x=>x.id));
  const prior = existing.filter(d=>d.source==="sales" && !current.has(String(d.id)) && d.status!=="cancelled").map(d=>({id:String(d.id), status:d.status, note:d.note, reason:"Source line is no longer outstanding/approved. Review existing demand or production order."}));
  return {lines, prior};
}

// ---------------- orders ----------------
function orderOut(r: Row, today: string) {
  const cavities = Number(r.cavities) || 0;
  return {
    order_id: r.order_id as string,
    customer: (r.customer ?? "") as string,
    part_no: r.part_no as string,
    qty: Number(r.qty) || 0,
    due_date: r.due_date as string,
    priority: r.priority as string,
    sort_order: Number(r.sort_order) || 0,
    pattern_code: (r.pattern_code ?? "") as string,
    cavities: cavities || null,
    moulds_needed: cavities ? mouldsNeeded(Number(r.qty) || 0, cavities) : null,
    status: r.status as string,
    overdue: isOverdue({ status: r.status, due_date: r.due_date }, today),
    demand_id: r.demand_id ?? null,
    note: (r.note ?? "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
    updated_by: r.updated_by ?? "",
  };
}
type OrderOut = ReturnType<typeof orderOut>;

async function findOrder(db: Db, id: unknown) {
  return ((await db("GET", "orders", `?order_key=eq.${q(keyOf(text(id, 40)))}`)) as Row[])[0] ?? null;
}
async function mustOrder(db: Db, id: unknown) {
  const r = await findOrder(db, id);
  if (!r) throw fail(404, `There is no production order ${text(id, 40)}.`);
  return r;
}

/** The part must be approved in Product & Engineering when it is connected. */
async function checkPart(db: Db, partNo: string) {
  const { map, state } = await partsMap(db, 60_000);
  if (!state.connected) return;
  if (!map[masterKey(partNo)]) throw fail(400, `${partNo} is not an approved part in Product & Engineering.${state.error ? " (Product & Engineering couldn't be reached just now; this is from the last copy.)" : ""}`);
}

/** Pattern and cavities: from Pattern & Tooling's approved layouts when connected, typed in otherwise. */
async function resolvePattern(db: Db, partNo: string, patternIn: unknown, cavitiesIn: unknown) {
  const code = text(patternIn, 40);
  if (!code) return { pattern_code: "", cavities: null as number | null };
  const { items, state } = await readMaster(db, PATTERNS, 60_000);
  if (!state.connected) return { pattern_code: code, cavities: cleanCavities(cavitiesIn) };
  const lay = layoutsForPart(items as Layout[], partNo).find((l) => masterKey(l.pattern_code) === masterKey(code));
  if (!lay) throw fail(400, `${code} is not an approved layout for ${partNo} in Pattern & Tooling.${state.error ? " (Pattern & Tooling couldn't be reached just now; this is from the last copy.)" : ""}`);
  return { pattern_code: lay.pattern_code, cavities: cleanCavities(lay.cavities) };
}

// ---------------- plans ----------------
type PlanRow = Row;
const approvedLines = (r: PlanRow | null): PlanLine[] => (r && r.status === "approved" ? ((dataOf(SPEC, r).lines as PlanLine[]) ?? []) : []);
async function findPlan(db: Db, ws: string) {
  return ((await db("GET", "plans", `?plan_key=eq.${q(keyOf(planIdFor(ws)))}`)) as Row[])[0] ?? null;
}
const weekOf = (v: unknown) => weekStart(cleanDate(v, "Week"));

/** Every plan's lines as the plant will see them: approved ones, and "latest" (a waiting draft wins). */
async function allPlanLines(db: Db) {
  const plans = await all(db, "plans");
  const drafts = (await all(db, "plan_revisions", "?status=eq.draft")) as Row[];
  const draftBy = new Map(drafts.map((d) => [d.ekey, d]));
  const approved: (PlanLine & { plan_key: string })[] = [];
  const latest: (PlanLine & { plan_key: string })[] = [];
  for (const p of plans) {
    const a = approvedLines(p);
    approved.push(...a.map((l) => ({ ...l, plan_key: p.plan_key })));
    const d = draftBy.get(p.plan_key);
    let lines = a;
    if (d) {
      try {
        lines = (JSON.parse(d.snapshot)?.lines as PlanLine[]) ?? [];
      } catch {}
    }
    latest.push(...lines.map((l) => ({ ...l, plan_key: p.plan_key })));
  }
  return { plans, approved, latest };
}

/** Draft lines from the app, filled in with each order's part, pattern and cavities. */
async function buildLines(c: Ctx, raw: unknown, days: string[]): Promise<PlanLine[]> {
  const clean = cleanPlanLines(raw, days, parseList(c.settings.shifts));
  const orders = new Map((await all(c.db, "orders")).map((o) => [o.order_key, o]));
  return clean.map((l) => {
    const o = orders.get(keyOf(l.order_id));
    if (!o) throw fail(400, `There is no production order ${l.order_id}.`);
    if (o.status === "cancelled") throw fail(400, `${o.order_id} is cancelled. Take it out of the schedule.`);
    if (!o.pattern_code || !(Number(o.cavities) > 0)) throw fail(400, `${o.order_id} has no pattern yet. Choose its pattern before scheduling it.`);
    return { ...l, order_id: o.order_id, part_no: o.part_no, pattern_code: o.pattern_code, cavities: Number(o.cavities) };
  });
}

async function checkApprovable(c: Ctx, d: Row) {
  const lines = (d.lines ?? []) as PlanLine[];
  const orders = new Map((await all(c.db, "orders")).map((o) => [o.order_key, o]));
  const bad = [...new Set(lines.filter((l) => orders.get(keyOf(l.order_id))?.status === "cancelled" || !orders.get(keyOf(l.order_id))).map((l) => l.order_id))];
  if (bad.length) throw fail(400, `Take these cancelled or missing orders out of the schedule first: ${bad.join(", ")}.`);
}

const planSummary = (r: PlanRow | null) =>
  r
    ? { plan_id: r.plan_id as string, week_start: r.week_start as string, status: r.status as string, rev: (r.rev ?? "") as string, pending_rev: (r.pending_rev ?? "") as string, approved_at: r.approved_at ?? null, updated_at: r.updated_at ?? null, updated_by: r.updated_by ?? "" }
    : null;

// ---------------- actions ----------------
const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  async summary(c) {
    c.need("plan.view");
    const today = todayFor(c.settings);
    return {
      today,
      priorities: PRIORITIES,
      shifts: parseList(c.settings.shifts),
      capacity: capacityFrom(c.settings),
      links: {
        product: !!process.env.PRODUCT_URL,
        pattern: !!process.env.PATTERN_URL,
        moulding: !!process.env.MOULDING_URL,
        pouring: !!process.env.POURING_URL,
      },
    };
  },

  // ---- masters ----
  async "masters.sync"(c) {
    c.need("plan.view");
    const [parts, patterns] = await Promise.all([syncMaster(c.db, PARTS), syncMaster(c.db, PATTERNS)]);
    return { parts, patterns };
  },

  /** What the order form needs for one part: the part (with route) and the approved layouts that make it. */
  async "part.options"(c, b) {
    c.need("plan.view");
    const partNo = text(b.part_no, 60);
    const [{ map, state: partsState }, { items, state: patternsState }] = await Promise.all([partsMap(c.db), readMaster(c.db, PATTERNS)]);
    const part = partNo ? (map[masterKey(partNo)] ?? null) : null;
    const layouts = partNo
      ? layoutsForPart(items as Layout[], partNo).map((l) => ({ pattern_code: l.pattern_code, description: l.description ?? "", cavities: l.cavities, total_cavities: l.total_cavities ?? null, pair_group_id: l.pair_group_id ?? null, condition: l.condition ?? "" }))
      : [];
    return { part, layouts, parts: Object.values(map).map((p) => ({ part_no: p.part_no, description: p.description })), partsState, patternsState };
  },

  // ---- demand ----
  async "demand.list"(c, b) {
    c.need("plan.view");
    const status = text(b.status, 20) || "open";
    const rows = (await all(c.db, "demand")).filter((d) => status === "all" || d.status === status);
    const today = todayFor(c.settings);
    return {
      demand: rows
        .map((d) => ({ id: d.id, customer: d.customer, part_no: d.part_no, qty: Number(d.qty), due_date: d.due_date, note: d.note ?? "", status: d.status, order_id: d.order_id ?? null, source: d.source ?? "manual", overdue: d.status === "open" && d.due_date < today, created_at: d.created_at }))
        .sort((a, b) => (a.due_date === b.due_date ? a.customer.localeCompare(b.customer) : a.due_date < b.due_date ? -1 : 1)),
    };
  },

  // Import approved, still-outstanding sales order lines without retyping. Sales remains
  // the owner of the commercial record; planning retains control of production quantities.
  async "demand.sales_preview"(c, b) {
    c.need("demand.edit");
    return await salesDemandPreview(c.db);
  },

  async "demand.sales_import"(c, b) {
    c.need("demand.edit");
    if (!Array.isArray(b.ids) || b.ids.length > 200 || b.ids.some((x: unknown) => typeof x !== "string")) throw fail(400, "Select up to 200 sales lines.");
    const selected = new Set<string>(b.ids);
    const preview = await salesDemandPreview(c.db);
    const eligible = preview.lines.filter(r => r.state === "ready" && selected.has(r.id));
    let added = 0;
    const at = now();
    for (const r of eligible) {
      const d = cleanDemand({ customer: r.customer, part_no: r.part_no, qty: r.qty, due_date: r.due_date, note: r.note });
      try {
        await c.db("POST", "demand", "", { id: r.id, ...d, part_key: keyOf(d.part_no), status: "open", source: "sales", created_at: at, created_by: c.me.name, updated_at: at, updated_by: c.me.name });
        await c.audit("demand.sales_import", r.order_id + " / " + r.line, { ...d, source_order: r.order_id, source_line: r.line });
        added++;
      } catch (e) {
        // Stable primary key makes double-clicks / concurrent imports idempotent.
        const have = (await c.db("GET", "demand", `?id=eq.${q(r.id)}`)) as Row[];
        if (!have.length || have[0].source !== "sales") throw e;
      }
    }
    return { added, skipped: selected.size - added };
  },

  async "demand.create"(c, b) {
    c.need("demand.edit");
    const d = cleanDemand(b);
    const at = now();
    const [row] = (await c.db("POST", "demand", "", { ...d, part_key: keyOf(d.part_no), status: "open", source: "manual", created_at: at, created_by: c.me.name, updated_at: at, updated_by: c.me.name })) as Row[];
    await c.audit("demand.create", `${d.customer} ${d.part_no}`, d);
    return { id: row?.id };
  },

  async "demand.update"(c, b) {
    c.need("demand.edit");
    const r = ((await c.db("GET", "demand", `?id=eq.${q(b.id)}`)) as Row[])[0];
    if (!r) throw fail(404, "That demand line doesn't exist.");
    if (r.status !== "open") throw fail(400, "Only open demand can be changed.");
    const d = cleanDemand(b);
    await c.db("PATCH", "demand", `?id=eq.${q(r.id)}`, { ...d, part_key: keyOf(d.part_no), updated_at: now(), updated_by: c.me.name });
    await c.audit("demand.update", `${d.customer} ${d.part_no}`, d);
    return { ok: true };
  },

  async "demand.cancel"(c, b) {
    c.need("demand.edit");
    const r = ((await c.db("GET", "demand", `?id=eq.${q(b.id)}`)) as Row[])[0];
    if (!r) throw fail(404, "That demand line doesn't exist.");
    if (r.status !== "open") throw fail(400, "Only open demand can be cancelled.");
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "demand", `?id=eq.${q(r.id)}`, { status: "cancelled", note: [r.note, `Cancelled: ${note}`].filter(Boolean).join(" · ").slice(0, 600), updated_at: now(), updated_by: c.me.name });
    await c.audit("demand.cancel", `${r.customer} ${r.part_no}`, { note });
    return { ok: true };
  },

  /** CSV import. Parsed and checked here; with `dry` nothing is saved. */
  async "demand.import"(c, b) {
    c.need("demand.edit");
    const csv = String(b.csv ?? "");
    if (csv.length > 1_000_000) throw fail(400, "The file is too big (1 MB at most).");
    const { rows, errors } = parseDemandCsv(csv);
    if (b.dry) return { rows, errors };
    if (errors.length && !b.skipErrors) throw fail(400, `${errors.length} row(s) have problems. Fix them or import only the good rows.`);
    if (!rows.length) throw fail(400, "There are no rows to import.");
    const at = now();
    for (const d of rows) await c.db("POST", "demand", "", { ...d, part_key: keyOf(d.part_no), status: "open", source: "csv", created_at: at, created_by: c.me.name, updated_at: at, updated_by: c.me.name });
    await c.audit("demand.import", `${rows.length} rows`, { rows: rows.length, skipped: errors.length });
    return { added: rows.length, skipped: errors.length };
  },

  // ---- orders ----
  async "orders.list"(c, b) {
    c.need("plan.view");
    const today = todayFor(c.settings);
    const status = text(b.status, 20) || "open";
    const { approved, latest } = await allPlanLines(c.db);
    const sum = (ls: PlanLine[], id: string) => ls.filter((l) => keyOf(l.order_id) === keyOf(id)).reduce((s, l) => s + (Number(l.moulds) || 0), 0);
    const rows = (await all(c.db, "orders"))
      .filter((o) => status === "all" || o.status === status || (status === "overdue" && isOverdue(o as { status: string; due_date: string }, today)))
      .map((o) => {
        const out = orderOut(o, today);
        const mine = approved.filter((l) => keyOf(l.order_id) === o.order_key);
        const last = mine.reduce((m, l) => (l.date > m ? l.date : m), "");
        const planned = sum(approved, o.order_id);
        const latestSum = sum(latest, o.order_id);
        return { ...out, planned_moulds: planned, planned_incl_drafts: latestSum, remaining_moulds: out.moulds_needed === null ? null : Math.max(0, out.moulds_needed - latestSum), last_planned: last || null, late_in_plan: !!last && last > out.due_date };
      })
      .sort(compareOrders);
    return { orders: rows, today };
  },

  async "orders.get"(c, b) {
    c.need("plan.view");
    const r = await mustOrder(c.db, b.order_id);
    const today = todayFor(c.settings);
    const { plans, approved, latest } = await allPlanLines(c.db);
    const planIds = new Map(plans.map((p) => [p.plan_key, p.plan_id]));
    const mine = (ls: (PlanLine & { plan_key: string })[]) => ls.filter((l) => keyOf(l.order_id) === r.order_key).map((l) => ({ ...l, plan_id: planIds.get(l.plan_key) ?? "" }));
    const { map, state } = await partsMap(c.db);
    const demand = r.demand_id ? (((await c.db("GET", "demand", `?id=eq.${q(r.demand_id)}`)) as Row[])[0] ?? null) : null;
    return {
      order: orderOut(r, today),
      part: map[masterKey(r.part_no)] ?? null,
      partsState: state,
      approvedLines: mine(approved),
      draftLines: mine(latest),
      demand: demand ? { id: demand.id, customer: demand.customer, qty: Number(demand.qty), due_date: demand.due_date } : null,
    };
  },

  async "orders.create"(c, b) {
    c.need("orders.edit");
    const part_no = cleanPartNo(b.part_no);
    const qty = cleanQty(b.qty);
    const due_date = cleanDate(b.due_date, "Due date");
    const priority = cleanPriority(b.priority);
    const customer = text(b.customer, 80);
    const note = text(b.note, 300);
    await checkPart(c.db, part_no);
    const pat = await resolvePattern(c.db, part_no, b.pattern_code, b.cavities);
    let demand: Row | null = null;
    if (b.demand_id) {
      demand = ((await c.db("GET", "demand", `?id=eq.${q(b.demand_id)}`)) as Row[])[0] ?? null;
      if (!demand) throw fail(404, "That demand line doesn't exist.");
      if (demand.status !== "open") throw fail(400, "That demand line already has an order or was cancelled.");
    }
    const today = todayFor(c.settings);
    const year = Number(today.slice(0, 4));
    const existing = (await all(c.db, "orders")).map((o) => String(o.order_id));
    let seq = nextOrderSeq(existing, year);
    let order_id = formatOrderId(year, seq);
    const at = now();
    // Two people saving at once: the unique index on order_key refuses the second; try the next number.
    for (let tries = 0; ; tries++) {
      try {
        await c.db("POST", "orders", "", { order_id, order_key: keyOf(order_id), year, seq, customer: customer || demand?.customer || "", part_no, part_key: keyOf(part_no), qty, due_date, priority, sort_order: 0, ...pat, demand_id: demand?.id ?? null, status: "open", note, created_at: at, created_by: c.me.name, updated_at: at, updated_by: c.me.name });
        break;
      } catch (e) {
        if (tries >= 3) throw e;
        seq += 1;
        order_id = formatOrderId(year, seq);
      }
    }
    if (demand) await c.db("PATCH", "demand", `?id=eq.${q(demand.id)}`, { status: "ordered", order_id, updated_at: at, updated_by: c.me.name });
    await c.audit("orders.create", order_id, { part_no, qty, due_date, priority, ...pat, demand_id: demand?.id ?? null });
    return { order_id };
  },

  async "orders.update"(c, b) {
    c.need("orders.edit");
    const r = await mustOrder(c.db, b.order_id);
    if (r.status !== "open") throw fail(400, "Only open orders can be changed. Reopen it first.");
    const qty = cleanQty(b.qty);
    const due_date = cleanDate(b.due_date, "Due date");
    const priority = cleanPriority(b.priority);
    const pat = await resolvePattern(c.db, r.part_no, b.pattern_code, b.cavities);
    const patch = { customer: text(b.customer, 80), qty, due_date, priority, ...pat, note: text(b.note, 300) };
    await c.db("PATCH", "orders", `?id=eq.${q(r.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("orders.update", r.order_id, patch);
    return { ok: true };
  },

  /** Priority management: urgent / high / normal and the order within a priority. */
  async "orders.priority"(c, b) {
    c.need("orders.edit");
    const r = await mustOrder(c.db, b.order_id);
    const priority = cleanPriority(b.priority);
    const so = Number(b.sort_order ?? r.sort_order ?? 0);
    if (!Number.isInteger(so) || so < -9999 || so > 9999) throw fail(400, "Sort order must be a whole number from -9999 to 9999.");
    await c.db("PATCH", "orders", `?id=eq.${q(r.id)}`, { priority, sort_order: so, updated_at: now(), updated_by: c.me.name });
    await c.audit("orders.priority", r.order_id, { priority, sort_order: so });
    return { ok: true };
  },

  /** Done, cancelled or reopened. A cancelled order sends its demand back to open. */
  async "orders.status"(c, b) {
    c.need("orders.edit");
    const r = await mustOrder(c.db, b.order_id);
    const status = String(b.status ?? "");
    if (!["open", "done", "cancelled"].includes(status)) throw fail(400, "Status must be open, done or cancelled.");
    if (status === r.status) return { ok: true };
    if (r.status === "cancelled") throw fail(400, "A cancelled order can't be reopened. Make a new one.");
    const note = status === "cancelled" ? required(b.note, "A reason", 300) : text(b.note, 300);
    const at = now();
    await c.db("PATCH", "orders", `?id=eq.${q(r.id)}`, { status, closed_at: status === "open" ? null : at, note: note ? [r.note, `${status === "open" ? "Reopened" : status === "done" ? "Done" : "Cancelled"}: ${note}`].filter(Boolean).join(" · ").slice(0, 600) : r.note, updated_at: at, updated_by: c.me.name });
    if (status === "cancelled" && r.demand_id) await c.db("PATCH", "demand", `?id=eq.${q(r.demand_id)}&status=eq.ordered`, { status: "open", order_id: null, updated_at: at, updated_by: c.me.name });
    await c.audit("orders.status", r.order_id, { from: r.status, to: status, note });
    return { ok: true };
  },

  // ---- plans ----
  async "plans.get"(c, b) {
    c.need("plan.view");
    const ws = weekOf(b.week || todayFor(c.settings));
    const days = weekDays(ws);
    const today = todayFor(c.settings);
    const r = await findPlan(c.db, ws);
    const { latest } = await allPlanLines(c.db);
    const key = keyOf(planIdFor(ws));
    const elsewhere = latest.filter((l) => l.plan_key !== key);
    const { map, state: partsState } = await partsMap(c.db);
    const orders = (await all(c.db, "orders"))
      .map((o) => orderOut(o, today))
      .map((o) => ({ ...o, planned_elsewhere: elsewhere.filter((l) => keyOf(l.order_id) === keyOf(o.order_id)).reduce((s, l) => s + (Number(l.moulds) || 0), 0) }))
      .sort(compareOrders);
    const parts = Object.fromEntries(Object.entries(map).map(([k, p]) => [k, { gross_wt: p.gross_wt ?? null, material_code: p.material_code ?? null, description: p.description }]));
    return {
      week_start: ws,
      days,
      today,
      plan: planSummary(r),
      approved: r && r.status === "approved" ? (dataOf(SPEC, r) as unknown as PlanData) : null,
      current: r ? (dataOf(SPEC, r) as unknown as PlanData) : null,
      revisions: r ? await history(c.db, SPEC, r.plan_key) : [],
      orders,
      parts,
      partsState,
      capacity: capacityFrom(c.settings),
      shifts: parseList(c.settings.shifts),
      fourEyes: c.settings.four_eyes === "1",
    };
  },

  /** Save the week's draft. A new plan starts as revision 1 waiting for approval; an approved plan gets a draft revision. */
  async "plans.save"(c, b) {
    c.need("plan.edit");
    const ws = weekOf(b.week);
    const days = weekDays(ws);
    const data: PlanData = { lines: await buildLines(c, b.lines, days), remarks: text(b.remarks, 1000) };
    const note = text(b.note, 300);
    const r = await findPlan(c.db, ws);
    const planId = planIdFor(ws);
    if (!r) {
      const { rev } = await createRecord(c, SPEC, keyOf(planId), planId, data as unknown as Row, { week_start: ws }, note || "New plan");
      return { plan_id: planId, rev };
    }
    return { plan_id: planId, ...(await propose(c, SPEC, r, data as unknown as Row, note)) };
  },

  async "plans.approve"(c, b) {
    c.need("plan.approve");
    const r = await findPlan(c.db, weekOf(b.week));
    if (!r) throw fail(404, "There is no plan for that week.");
    return approve(c, SPEC, r, text(b.note, 300), (d) => checkApprovable(c, d));
  },

  async "plans.reject"(c, b) {
    c.need("plan.approve");
    const r = await findPlan(c.db, weekOf(b.week));
    if (!r) throw fail(404, "There is no plan for that week.");
    await reject(c, SPEC, r, text(b.note, 300));
    return { ok: true };
  },

  async "plans.discard"(c, b) {
    c.need("plan.edit");
    const r = await findPlan(c.db, weekOf(b.week));
    if (!r) throw fail(404, "There is no plan for that week.");
    await discard(c, SPEC, r, "plan.approve");
    return { ok: true };
  },

  // ---- plan vs actual ----
  async "pva.get"(c, b) {
    c.need("plan.view");
    const from = cleanDate(b.from, "From");
    const to = cleanDate(b.to, "To");
    if (to < from) throw fail(400, "To must be on or after From.");
    if (daysBetween(from, to) > MAX_RANGE_DAYS) throw fail(400, `Pick at most ${MAX_RANGE_DAYS} days.`);
    const planned = await approvedInRange(c.db, from, to);
    const [moulding, pouring] = await Promise.all([live<Moulded[]>("MOULDING", "moulds_by_day_part", { from, to }), live<Pour[]>("POURING", "pours", { from, to })]);
    const moulded = Array.isArray(moulding.data) ? moulding.data : null;
    const pours = Array.isArray(pouring.data) ? pouring.data : null;
    return { from, to, rows: mergePlanActual(planned, moulded, pours), moulding: moulding.state, pouring: pouring.state };
  },
};

async function approvedInRange(db: Db, from: string, to: string): Promise<PlanLine[]> {
  const lo = weekStart(from);
  return (await all(db, "plans"))
    .filter((p) => p.status === "approved" && p.week_start >= lo && p.week_start <= to)
    .flatMap((p) => approvedLines(p))
    .filter((l) => l.date >= from && l.date <= to);
}

// ---- read API v1: the approved plan and open orders, for other modules ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Approved plan lines between from and to (default: today), with the order's current priority. */
  async plan(c, p) {
    const today = todayFor(c.settings);
    const from = p.get("from") || today;
    const to = p.get("to") || from;
    cleanDate(from, "from");
    cleanDate(to, "to");
    if (to < from) throw fail(400, "to must be on or after from.");
    if (daysBetween(from, to) > 400) throw fail(400, "Ask for at most 400 days.");
    const prio = new Map((await all(c.db, "orders")).map((o) => [o.order_key, o.priority]));
    const plans = new Map((await all(c.db, "plans")).filter((x) => x.status === "approved").map((x) => [x.week_start, x]));
    const lines = await approvedInRange(c.db, from, to);
    return lines.map((l) => {
      const plan = plans.get(weekStart(l.date));
      return {
        date: l.date,
        order_id: l.order_id,
        part_no: l.part_no,
        pattern_code: l.pattern_code,
        planned_moulds: l.moulds,
        planned_pieces: l.moulds * l.cavities,
        priority: prio.get(keyOf(l.order_id)) ?? "normal",
        shift: l.shift,
        line: l.line,
        furnace: l.furnace,
        team: l.team,
        plan_id: plan?.plan_id ?? planIdFor(weekStart(l.date)),
        plan_rev: plan?.rev ?? "",
      };
    });
  },
  /** Open production orders, most urgent first. */
  async orders(c) {
    const today = todayFor(c.settings);
    return (await all(c.db, "orders"))
      .filter((o) => o.status === "open")
      .map((o) => orderOut(o, today))
      .sort(compareOrders)
      .map((o) => ({ order_id: o.order_id, customer: o.customer, part_no: o.part_no, qty: o.qty, due_date: o.due_date, priority: o.priority, sort_order: o.sort_order, pattern_code: o.pattern_code, cavities: o.cavities, moulds_needed: o.moulds_needed, overdue: o.overdue }));
  },
};

async function ec2(c: SysCtx) {
  const today = todayFor(c.settings);
  const orders = (await all(c.db, "orders")).map((o) => orderOut(o, today));
  const open = orders.filter((o) => o.status === "open");
  const overdue = open.filter((o) => o.overdue).sort((a, b) => (a.due_date < b.due_date ? -1 : 1));
  const plans = await all(c.db, "plans");
  const todayPlan = plans.find((p) => p.week_start === weekStart(today)) ?? null;
  const horizon = addDays(today, 13);
  const upcoming = plans.filter((p) => p.status === "approved" && p.week_start >= weekStart(today) && p.week_start <= horizon).flatMap((p) => approvedLines(p));
  const plannedToday = upcoming.filter((l) => l.date === today).reduce((s, l) => s + (Number(l.moulds) || 0), 0);
  const approvedToday = !!todayPlan && todayPlan.status === "approved";
  let parts: Record<string, PartInfo> = {};
  try {
    parts = (await partsMap(c.db, 6 * 60 * 60_000)).map;
  } catch {}
  const days: string[] = [];
  for (let d = today; d <= horizon; d = addDays(d, 1)) days.push(d);
  const load = capacityLoad(upcoming, parts, capacityFrom(c.settings), days);
  const waiting = (await all(c.db, "plan_revisions", "?status=eq.draft")).length;

  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const o of overdue.slice(0, 5)) alerts.push({ text: `Order ${o.order_id} (${o.part_no}) was due ${o.due_date}`, level: "bad" });
  if (overdue.length > 5) alerts.push({ text: `${overdue.length - 5} more overdue order(s)`, level: "bad" });
  for (const d of load.filter((x) => x.overMoulds || x.overFurnace).slice(0, 5)) {
    const what = [d.overMoulds ? `moulding ${d.moulds}/${d.mouldCap} moulds` : "", d.overFurnace ? `furnace ${d.kg}/${d.kgCap} kg` : ""].filter(Boolean).join(", ");
    alerts.push({ text: `Over capacity on ${d.date}: ${what}`, level: "warn" });
  }
  if (!approvedToday) alerts.push({ text: `This week's plan (${planIdFor(weekStart(today))}) isn't approved`, level: "warn" });
  if (waiting) alerts.push({ text: `${waiting} plan change(s) waiting for approval`, level: "info" });
  return {
    asOf: now(),
    kpis: [
      { label: "Planned moulds today", value: plannedToday },
      { label: "Open orders", value: open.length },
      { label: "Overdue orders", value: overdue.length, tone: overdue.length ? ("bad" as const) : ("good" as const) },
      { label: "Today's plan approved", value: approvedToday ? 1 : 0, tone: approvedToday ? ("good" as const) : ("warn" as const) },
    ],
    alerts,
    facts: { date: today, planned_moulds_today: plannedToday, orders_open: open.length, orders_overdue: overdue.length },
  };
}

export default serve({
  id: "production-planning",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["demand", "orders", "plans", "plan_revisions", "part_refs", "pattern_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "rev_scheme") {
      if (v !== "letters" && v !== "numbers") throw fail(400, "Revisions are letters or numbers.");
      return v;
    }
    if (key === "four_eyes") return v === "1" ? "1" : "0";
    if (key === "day_start_hour") {
      const n = Number(v);
      if (v === "" || !Number.isInteger(n) || n < 0 || n > 23) throw fail(400, "The production day starts at a whole hour from 0 to 23.");
      return String(n);
    }
    if (key === "tz") {
      const n = Number(v);
      if (v === "" || !Number.isInteger(n) || n < -720 || n > 840) throw fail(400, "Time zone is whole minutes from UTC, from -720 to 840 (e.g. 330 for UTC+5:30).");
      return String(n);
    }
    if ((CAPACITY_KEYS as readonly string[]).includes(key)) {
      if (v === "") return "";
      const n = Number(v);
      const max = key === "hours_per_day" ? 24 : key === "heats_per_day" ? 200 : 1_000_000;
      if (!Number.isFinite(n) || n <= 0 || n > max) throw fail(400, `Capacity values must be numbers above 0${key === "hours_per_day" ? " and at most 24 hours" : ""}, or empty.`);
      return String(n);
    }
    if (key === "shifts") {
      const l = parseList(v);
      if (l.length > 6 || l.some((s) => s.length > 10)) throw fail(400, "Up to 6 shifts, each name at most 10 characters.");
      return l.join(",");
    }
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

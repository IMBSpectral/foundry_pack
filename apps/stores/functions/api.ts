// Raw Material & Stores (Foundry OS app 05). Accounts, roles, audit, suite sign-in, the read API, EC2 and the
// local copy of grades come from the shared kit (functions/_kit).
//
// Optional link (the app works without it):
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → grades (read "materials").
//   Without it a material's grade is typed.
import { all, fail, q, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  batchBalances,
  batchId,
  canMove,
  CATEGORIES,
  checkDraws,
  checkReceipt,
  cleanCode,
  cleanDate,
  cleanInspection,
  cleanInt,
  cleanMaterial,
  cleanPoLines,
  cleanQty,
  cleanSupplier,
  codeKey,
  dayConfig,
  daysBetween,
  fifoPick,
  fourEyesBlock,
  LIMITS,
  nextYearId,
  parseList,
  PERMS,
  PO_FLOW,
  poBalance,
  poFullyReceived,
  PR_FLOW,
  productionDate,
  ROLES,
  round3,
  SETTINGS,
  stockRows,
  type BatchStock,
  type Draw,
  type PoLine,
  type PoStatus,
  type PrStatus,
} from "./_shared/model.ts";
import { backdateOn, historicDate } from "./_shared/historic.ts";

/** Grades from Product & Engineering. */
const GRADES: MasterSpec = { prefix: "PRODUCT", name: "materials", table: "grade_refs", refOf: (r) => String(r.code ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const parseJson = <T>(s: unknown, dflt: T): T => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return (v ?? dflt) as T;
  } catch {
    return dflt;
  }
};
const byCode = (a: string, b: string) => String(a).localeCompare(String(b), undefined, { numeric: true });

// ---- shapes ----
const materialOut = (r: Row) => ({
  id: r.id as string,
  code: r.code as string,
  description: (r.description ?? "") as string,
  uom: (r.uom ?? "") as string,
  category: (r.category ?? "") as string,
  reorder_level: Number(r.reorder_level) || 0,
  grade_code: (r.grade_code ?? "") as string,
  active: Number(r.active) !== 0,
});
type Material = ReturnType<typeof materialOut>;
const supplierOut = (r: Row) => ({
  id: r.id as string,
  code: r.code as string,
  name: (r.name ?? "") as string,
  approved: Number(r.approved) === 1,
  materials: parseJson<string[]>(r.materials, []),
  contact: (r.contact ?? "") as string,
  phone: (r.phone ?? "") as string,
  email: (r.email ?? "") as string,
  address: (r.address ?? "") as string,
  notes: (r.notes ?? "") as string,
  active: Number(r.active) !== 0,
});
const prOut = (r: Row) => ({
  id: r.id as string,
  pr_id: r.pr_id as string,
  date: r.date as string,
  material_code: r.material_code as string,
  qty: Number(r.qty) || 0,
  needed_by: (r.needed_by ?? "") as string,
  department: (r.department ?? "") as string,
  reason: (r.reason ?? "") as string,
  status: r.status as PrStatus,
  po_id: (r.po_id || null) as string | null,
  raised_by: (r.raised_by ?? "") as string,
  raised_by_name: (r.raised_by_name ?? "") as string,
  decided_by: (r.decided_by ?? "") as string,
  decided_at: (r.decided_at || null) as string | null,
  decision_note: (r.decision_note ?? "") as string,
});
const poOut = (r: Row) => ({
  id: r.id as string,
  po_id: r.po_id as string,
  date: r.date as string,
  supplier_code: r.supplier_code as string,
  supplier_name: (r.supplier_name ?? "") as string,
  expected_date: (r.expected_date ?? "") as string,
  lines: parseJson<PoLine[]>(r.lines, []),
  notes: (r.notes ?? "") as string,
  status: r.status as PoStatus,
  raised_by: (r.raised_by ?? "") as string,
  raised_by_name: (r.raised_by_name ?? "") as string,
  approved_by_name: (r.approved_by_name ?? "") as string,
  approved_at: (r.approved_at || null) as string | null,
  status_note: (r.status_note ?? "") as string,
});
const grnOut = (r: Row) => ({
  id: r.id as string,
  grn_id: r.grn_id as string,
  date: r.date as string,
  po_id: r.po_id as string,
  supplier_code: r.supplier_code as string,
  supplier_name: (r.supplier_name ?? "") as string,
  vehicle: (r.vehicle ?? "") as string,
  challan_no: (r.challan_no ?? "") as string,
  invoice_no: (r.invoice_no ?? "") as string,
  notes: (r.notes ?? "") as string,
  received_by: (r.received_by_name ?? "") as string,
  created_at: r.created_at ?? null,
});
const batchOut = (r: Row, balance?: number) => ({
  id: r.id as string,
  batch_id: r.batch_id as string,
  grn_id: r.grn_id as string,
  date: r.date as string,
  po_id: (r.po_id ?? "") as string,
  supplier_code: (r.supplier_code ?? "") as string,
  supplier_lot: (r.supplier_lot ?? "") as string,
  material_code: r.material_code as string,
  uom: (r.uom ?? "") as string,
  received_qty: Number(r.received_qty) || 0,
  inspection: r.inspection as "pending" | "accepted" | "partial" | "rejected",
  accepted_qty: num(r.accepted_qty),
  rejected_qty: num(r.rejected_qty),
  inspection_note: (r.inspection_note ?? "") as string,
  cert_ref: (r.cert_ref ?? "") as string,
  inspected_by: (r.inspected_by ?? "") as string,
  inspected_at: (r.inspected_at || null) as string | null,
  balance: balance ?? 0,
});
const issueOut = (r: Row) => ({
  id: r.id as string,
  issue_id: r.issue_id as string,
  date: r.date as string,
  material_code: r.material_code as string,
  qty: Number(r.qty) || 0,
  uom: (r.uom ?? "") as string,
  issued_to: r.issued_to as string,
  ref: (r.ref ?? "") as string,
  notes: (r.notes ?? "") as string,
  draws: parseJson<Draw[]>(r.draws, []),
  status: (r.status ?? "issued") as "issued" | "cancelled",
  issued_by: (r.issued_by_name ?? "") as string,
  cancel_note: (r.cancel_note ?? "") as string,
  cancelled_by: (r.cancelled_by ?? "") as string,
  created_at: r.created_at ?? null,
});
const moveOut = (r: Row) => ({
  id: r.id as string,
  at: r.at as string,
  date: r.date as string,
  kind: r.kind as string,
  material_code: r.material_code as string,
  batch_id: r.batch_id as string,
  qty: Number(r.qty) || 0,
  ref: (r.ref ?? "") as string,
  note: (r.note ?? "") as string,
  by: (r.by_name ?? "") as string,
});

// ---- lookups ----
async function one(db: Db, table: string, query: string) {
  return ((await db("GET", table, query)) as Row[])[0] ?? null;
}
async function must(db: Db, table: string, field: string, value: unknown, what: string) {
  const r = await one(db, table, `?${field}=eq.${q(value)}`);
  if (!r) throw fail(404, `${what} ${text(value, 40)} doesn't exist.`);
  return r;
}
async function mustMaterial(db: Db, code: unknown) {
  const r = await one(db, "materials", `?code_key=eq.${q(codeKey(cleanCode(code, "Material code")))}`);
  if (!r) throw fail(404, `Material ${text(code, 40)} isn't in the material master.`);
  return r;
}
async function materialsMap(db: Db) {
  return new Map((await all(db, "materials")).map((r) => [r.code_key as string, materialOut(r)]));
}

function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays = LIMITS.rangeDays) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}
/** A record's production date: today by default, never in the future. */
function recordDate(v: unknown, today: string) {
  const d = v ? cleanDate(v) : today;
  if (d > today) throw fail(400, "The date can't be in the future.");
  return d;
}

/** Insert a row under the next yearly ID (GRN-YYYY-####…), retrying when someone else took the same number. */
async function insertWithId(db: Db, table: string, field: string, prefix: string, date: string, row: Row): Promise<string> {
  const y = date.slice(0, 4);
  for (let tries = 0; ; tries++) {
    const last = (await db("GET", table, `?date=gte.${y}-01-01&date=lte.${y}-12-31&order=${field}.desc&limit=20`)) as Row[];
    const id = nextYearId(prefix, date, last.map((r) => String(r[field])));
    try {
      await db("POST", table, "", { ...row, [field]: id, date });
      return id;
    } catch (e) {
      if (tries >= 3) throw e;
    }
  }
}

/** Movements of one material (or every material), with batch balances. */
async function movesOf(db: Db, materialKey?: string) {
  return all(db, "stock_moves", materialKey ? `?material_key=eq.${q(materialKey)}` : "");
}
/** Batches of a material that have stock, oldest first, for issuing. */
async function batchStock(db: Db, materialKey: string): Promise<BatchStock[]> {
  const [batches, moves] = await Promise.all([all(db, "batches", `?material_key=eq.${q(materialKey)}`), movesOf(db, materialKey)]);
  const bal = batchBalances(moves.map((m) => ({ material_code: m.material_code, batch_id: m.batch_id, qty: Number(m.qty) })));
  return batches
    .map((b) => ({ batch_id: String(b.batch_id), received_date: String(b.date), balance: bal.get(codeKey(b.batch_id)) ?? 0, supplier_lot: String(b.supplier_lot ?? ""), supplier_code: String(b.supplier_code ?? "") }))
    .filter((b) => b.balance > 1e-9)
    .sort((a, b) => a.received_date.localeCompare(b.received_date) || byCode(a.batch_id, b.batch_id));
}
async function addMove(c: Ctx, m: { date: string; kind: string; material_code: string; batch_id: string; qty: number; ref: string; note?: string }) {
  await c.db("POST", "stock_moves", "", { ...m, material_key: codeKey(m.material_code), qty: round3(m.qty), note: m.note ?? "", at: now(), by_uid: c.me.uid, by_name: c.me.name });
}

const deptsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.departments);
const uomsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.uoms);
const tolOf = (c: { settings: Record<string, string> }) => {
  const n = Number(c.settings.grn_tolerance_pct);
  return Number.isFinite(n) && n >= 0 ? n : 5;
};

async function receiptsOf(db: Db, poId: string) {
  return (await all(db, "batches", `?po_id=eq.${q(poId)}`)).map((b) => ({ material_code: String(b.material_code), qty: Number(b.received_qty) || 0 }));
}
async function poWithBalance(db: Db, r: Row) {
  const po = poOut(r);
  return { ...po, balance: poBalance(po.lines, await receiptsOf(db, po.po_id)) };
}

async function stockAll(db: Db) {
  const [mats, moves] = await Promise.all([all(db, "materials", "?active=eq.1"), movesOf(db)]);
  return stockRows(
    mats.map(materialOut),
    moves.map((m) => ({ material_code: m.material_code, batch_id: m.batch_id, qty: Number(m.qty) })),
  );
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** The overview: reorder alerts, batches waiting for inspection, purchasing waiting for approval, today's movements. */
  async overview(c) {
    c.need("stores.view");
    const today = todayOf(c.settings);
    const [stock, pending, prs, pos, grns, issues] = await Promise.all([
      stockAll(c.db),
      all(c.db, "batches", "?inspection=eq.pending"),
      all(c.db, "purchase_requests", "?status=eq.open"),
      all(c.db, "purchase_orders", "?status=eq.draft"),
      all(c.db, "grns", `?date=eq.${q(today)}`),
      all(c.db, "issues", `?date=eq.${q(today)}`),
    ]);
    const below = stock.filter((s) => s.below_reorder);
    const live = issues.map(issueOut).filter((i) => i.status === "issued");
    return {
      today,
      below,
      pending: pending.map((b) => batchOut(b)).sort((a, b) => a.date.localeCompare(b.date) || byCode(a.batch_id, b.batch_id)),
      prs: prs.map(prOut).sort((a, b) => byCode(a.pr_id, b.pr_id)),
      pos: pos.map(poOut).sort((a, b) => byCode(a.po_id, b.po_id)),
      grns: grns.map(grnOut).sort((a, b) => byCode(a.grn_id, b.grn_id)),
      issues: live.sort((a, b) => byCode(a.issue_id, b.issue_id)),
      stats: { below_reorder: below.length, pending_inspection: pending.length, prs_open: prs.length, pos_draft: pos.length, grns_today: grns.length, issues_today: live.length, materials: stock.length },
    };
  },

  /** What the forms offer. */
  async options(c) {
    c.need("stores.view");
    const [mats, sups, grades] = await Promise.all([all(c.db, "materials"), all(c.db, "suppliers"), readMaster(c.db, GRADES)]);
    return {
      today: todayOf(c.settings),
      materials: mats.map(materialOut).sort((a, b) => byCode(a.code, b.code)),
      suppliers: sups.map(supplierOut).sort((a, b) => byCode(a.code, b.code)),
      grades: grades.items.map((g) => ({ code: String(g.code ?? ""), description: String(g.description ?? g.family ?? "") })).filter((g) => g.code).sort((a, b) => byCode(a.code, b.code)),
      gradesState: grades.state,
      departments: deptsOf(c),
      uoms: uomsOf(c),
      categories: CATEGORIES,
      fourEyes: c.settings.four_eyes === "1",
      tolerancePct: tolOf(c),
    };
  },

  async "grades.sync"(c) {
    c.need("stores.edit");
    return { state: await syncMaster(c.db, GRADES) };
  },

  // ---- masters ----
  async "materials.save"(c, b) {
    c.need("stores.edit");
    const m = cleanMaterial(b, uomsOf(c));
    const active = b.active === false || b.active === "0" ? 0 : 1;
    const key = codeKey(m.code);
    const clash = await one(c.db, "materials", `?code_key=eq.${q(key)}`);
    if (b.id) {
      const ex = await must(c.db, "materials", "id", b.id, "Material");
      if (clash && clash.id !== ex.id) throw fail(400, `Material ${m.code} already exists.`);
      if (key !== ex.code_key) {
        const used = await one(c.db, "stock_moves", `?material_key=eq.${q(ex.code_key)}&limit=1`);
        if (used) throw fail(400, "This material already has stock movements, so its code can't change.");
      }
      await c.db("PATCH", "materials", `?id=eq.${q(ex.id)}`, { ...m, code_key: key, active, updated_at: now(), updated_by: c.me.name });
      await c.audit("materials.update", m.code, { ...m, active });
      return { code: m.code };
    }
    if (clash) throw fail(400, `Material ${m.code} already exists.`);
    await c.db("POST", "materials", "", { ...m, code_key: key, active, created_at: now(), updated_at: now(), updated_by: c.me.name });
    await c.audit("materials.create", m.code, m);
    return { code: m.code };
  },

  /** One material: its batches (with what is left), recent movements and issues. */
  async "materials.get"(c, b) {
    c.need("stores.view");
    const r = await mustMaterial(c.db, b.code);
    const key = r.code_key as string;
    const [batches, moves, issues] = await Promise.all([all(c.db, "batches", `?material_key=eq.${q(key)}`), movesOf(c.db, key), all(c.db, "issues", `?material_key=eq.${q(key)}&order=created_at.desc&limit=100`)]);
    const bal = batchBalances(moves.map((m) => ({ material_code: m.material_code, batch_id: m.batch_id, qty: Number(m.qty) })));
    const m = materialOut(r);
    const on_hand = round3(moves.reduce((s, x) => s + (Number(x.qty) || 0), 0));
    return {
      material: m,
      on_hand,
      below_reorder: m.reorder_level > 0 && on_hand <= m.reorder_level,
      batches: batches.map((x) => batchOut(x, bal.get(codeKey(x.batch_id)) ?? 0)).sort((a, b) => b.date.localeCompare(a.date) || byCode(b.batch_id, a.batch_id)),
      moves: moves.map(moveOut).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300),
      issues: issues.map(issueOut),
    };
  },

  async "suppliers.save"(c, b) {
    c.need("stores.edit");
    const s = cleanSupplier(b);
    const active = b.active === false || b.active === "0" ? 0 : 1;
    const key = codeKey(s.code);
    const clash = await one(c.db, "suppliers", `?code_key=eq.${q(key)}`);
    const row = { ...s, approved: s.approved ? 1 : 0, materials: JSON.stringify(s.materials), code_key: key, active, updated_at: now(), updated_by: c.me.name };
    if (b.id) {
      const ex = await must(c.db, "suppliers", "id", b.id, "Supplier");
      if (clash && clash.id !== ex.id) throw fail(400, `Supplier ${s.code} already exists.`);
      if (key !== ex.code_key && (await one(c.db, "purchase_orders", `?supplier_key=eq.${q(ex.code_key)}&limit=1`))) throw fail(400, "This supplier already has orders, so its code can't change.");
      // Approving or un-approving a supplier is a manager's decision.
      if ((Number(ex.approved) === 1) !== s.approved) c.need("stores.approve");
      await c.db("PATCH", "suppliers", `?id=eq.${q(ex.id)}`, row);
      await c.audit("suppliers.update", s.code, { ...s, active });
      return { code: s.code };
    }
    if (clash) throw fail(400, `Supplier ${s.code} already exists.`);
    if (s.approved) c.need("stores.approve");
    await c.db("POST", "suppliers", "", { ...row, created_at: now() });
    await c.audit("suppliers.create", s.code, s);
    return { code: s.code };
  },

  // ---- purchase requests ----
  async "pr.list"(c, b) {
    c.need("stores.view");
    const status = text(b.status, 20);
    const rows = await all(c.db, "purchase_requests", status ? `?status=eq.${q(status)}` : `?date=gte.${q(todayOf(c.settings).slice(0, 4))}-01-01`);
    return { rows: rows.map(prOut).sort((a, b) => byCode(b.pr_id, a.pr_id)) };
  },
  async "pr.save"(c, b) {
    c.need("stores.edit");
    const m = materialOut(await mustMaterial(c.db, b.material_code));
    if (!m.active) throw fail(400, `${m.code} is inactive.`);
    const qty = cleanQty(b.qty, "Quantity") as number;
    const needed_by = b.needed_by ? cleanDate(b.needed_by, "Needed by") : "";
    const depts = deptsOf(c);
    const department = text(b.department, 40);
    if (department && depts.length && !depts.includes(department)) throw fail(400, `Department must be one of: ${depts.join(", ")}.`);
    const fields = { material_code: m.code, material_key: codeKey(m.code), qty, needed_by, department, reason: text(b.reason, 500) };
    if (b.id) {
      const ex = await must(c.db, "purchase_requests", "id", b.id, "Request");
      if (ex.status !== "open") throw fail(400, `${ex.pr_id} is ${ex.status} and can't be changed.`);
      await c.db("PATCH", "purchase_requests", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now() });
      await c.audit("pr.update", ex.pr_id, fields);
      return { pr_id: ex.pr_id };
    }
    const today = todayOf(c.settings);
    // Historic entry (go-live migration): an Admin may give an earlier request date.
    const { date, backdated } = historicDate(b.date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Request date" });
    const pr_id = await insertWithId(c.db, "purchase_requests", "pr_id", "PRQ", date, { ...fields, status: "open", raised_by: c.me.uid, raised_by_name: c.me.name, created_at: now(), updated_at: now() });
    await c.audit("pr.create", pr_id, { ...fields, ...(backdated ? { date, backdated: true, entered_on: today } : {}) });
    return { pr_id };
  },
  /** Approve, reject or close a request. */
  async "pr.decide"(c, b) {
    c.need("stores.approve");
    const ex = await must(c.db, "purchase_requests", "pr_id", text(b.pr_id, 20), "Request");
    const to = text(b.to, 20) as PrStatus;
    if (!["approved", "rejected", "closed"].includes(to) || !canMove(PR_FLOW, ex.status as PrStatus, to)) throw fail(400, `${ex.pr_id} is ${ex.status}; it can't be ${to}.`);
    if (to === "approved") {
      const block = fourEyesBlock(c.settings.four_eyes === "1", ex.raised_by, c.me.uid);
      if (block) throw fail(403, block);
    }
    const note = to === "approved" ? text(b.note, 300) : required(b.note, "A reason", 300);
    await c.db("PATCH", "purchase_requests", `?id=eq.${q(ex.id)}`, { status: to, decided_by: c.me.name, decided_at: now(), decision_note: note, updated_at: now() });
    await c.audit(`pr.${to}`, ex.pr_id, { note });
    return { ok: true };
  },

  // ---- purchase orders ----
  async "po.list"(c, b) {
    c.need("stores.view");
    const status = text(b.status, 20);
    const rows = await all(c.db, "purchase_orders", status ? `?status=eq.${q(status)}` : "");
    return { rows: rows.map(poOut).sort((a, b) => byCode(b.po_id, a.po_id)) };
  },
  async "po.get"(c, b) {
    c.need("stores.view");
    const r = await must(c.db, "purchase_orders", "po_id", text(b.po_id, 20), "Order");
    const [grns, batches] = await Promise.all([all(c.db, "grns", `?po_id=eq.${q(r.po_id)}`), all(c.db, "batches", `?po_id=eq.${q(r.po_id)}`)]);
    return {
      po: await poWithBalance(c.db, r),
      grns: grns.map(grnOut).sort((a, b) => byCode(a.grn_id, b.grn_id)),
      batches: batches.map((x) => batchOut(x)).sort((a, b) => byCode(a.batch_id, b.batch_id)),
      fourEyes: c.settings.four_eyes === "1",
    };
  },
  /** Create or edit a draft order. The supplier must be approved and (when it lists materials) supply each one. */
  async "po.save"(c, b) {
    c.need("stores.edit");
    const sup = await one(c.db, "suppliers", `?code_key=eq.${q(codeKey(cleanCode(b.supplier_code, "Supplier")))}`);
    if (!sup) throw fail(404, `Supplier ${text(b.supplier_code, 40)} isn't in the supplier master.`);
    const s = supplierOut(sup);
    if (!s.approved || !s.active) throw fail(400, `${s.code} isn't an approved, active supplier.`);
    const lines = cleanPoLines(b.lines);
    const mats = await materialsMap(c.db);
    const supplies = new Set(s.materials.map(codeKey));
    let prLatest = "";
    for (const l of lines) {
      const m = mats.get(codeKey(l.material_code));
      if (!m || !m.active) throw fail(400, `${l.material_code} isn't an active material in the master.`);
      l.material_code = m.code;
      if (supplies.size && !supplies.has(codeKey(m.code))) throw fail(400, `${s.code} isn't listed as a supplier of ${m.code}. Add it to the supplier's materials first.`);
      if (l.pr_id) {
        const pr = await one(c.db, "purchase_requests", `?pr_id=eq.${q(l.pr_id)}`);
        if (!pr || pr.material_key !== codeKey(m.code)) throw fail(400, `${l.pr_id} isn't a request for ${m.code}.`);
        if (pr.status !== "approved" && !(pr.status === "ordered" && pr.po_id === b.po_id)) throw fail(400, `${l.pr_id} is ${pr.status}; only approved requests can go on an order.`);
        if (String(pr.date ?? "") > prLatest) prLatest = String(pr.date);
      }
    }
    const expected_date = b.expected_date ? cleanDate(b.expected_date, "Expected date") : "";
    const fields = { supplier_code: s.code, supplier_key: codeKey(s.code), supplier_name: s.name, expected_date, lines: JSON.stringify(lines), notes: text(b.notes, 1000) };
    if (b.po_id) {
      const ex = await must(c.db, "purchase_orders", "po_id", text(b.po_id, 20), "Order");
      if (ex.status !== "draft") throw fail(400, `${ex.po_id} is ${ex.status}; only a draft can be changed.`);
      await c.db("PATCH", "purchase_orders", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now() });
      await c.audit("po.update", ex.po_id, { ...fields, lines });
      return { po_id: ex.po_id };
    }
    const today = todayOf(c.settings);
    // Historic entry (go-live migration): an Admin may give an earlier order date, never before the requests on it.
    const { date, backdated } = historicDate(b.date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Order date", notBefore: prLatest || null, notBeforeLabel: "the purchase requests on it" });
    const po_id = await insertWithId(c.db, "purchase_orders", "po_id", "PUR", date, { ...fields, status: "draft", raised_by: c.me.uid, raised_by_name: c.me.name, created_at: now(), updated_at: now() });
    await c.audit("po.create", po_id, { ...fields, lines, ...(backdated ? { date, backdated: true, entered_on: today } : {}) });
    return { po_id };
  },
  /** Approve (four-eyes), cancel or close an order. Approving marks its requests as ordered. */
  async "po.decide"(c, b) {
    c.need("stores.approve");
    const ex = await must(c.db, "purchase_orders", "po_id", text(b.po_id, 20), "Order");
    const to = text(b.to, 20) as PoStatus;
    if (!["approved", "cancelled", "closed"].includes(to) || !canMove(PO_FLOW, ex.status as PoStatus, to)) throw fail(400, `${ex.po_id} is ${ex.status}; it can't be ${to}.`);
    const note = to === "approved" ? text(b.note, 300) : required(b.note, "A reason", 300);
    if (to === "approved") {
      const block = fourEyesBlock(c.settings.four_eyes === "1", ex.raised_by, c.me.uid);
      if (block) throw fail(403, block);
    }
    if (to === "cancelled" && (await one(c.db, "grns", `?po_id=eq.${q(ex.po_id)}&limit=1`))) throw fail(400, `${ex.po_id} already has receipts; close it instead of cancelling.`);
    const patch: Row = { status: to, status_note: note, updated_at: now() };
    if (to === "approved") Object.assign(patch, { approved_by: c.me.uid, approved_by_name: c.me.name, approved_at: now() });
    await c.db("PATCH", "purchase_orders", `?id=eq.${q(ex.id)}`, patch);
    const prIds = [...new Set(poOut(ex).lines.map((l) => l.pr_id).filter(Boolean))] as string[];
    for (const id of prIds) {
      const pr = await one(c.db, "purchase_requests", `?pr_id=eq.${q(id)}`);
      if (!pr) continue;
      if (to === "approved" && pr.status === "approved") await c.db("PATCH", "purchase_requests", `?id=eq.${q(pr.id)}`, { status: "ordered", po_id: ex.po_id, updated_at: now() });
      if (to === "cancelled" && pr.status === "ordered" && pr.po_id === ex.po_id) await c.db("PATCH", "purchase_requests", `?id=eq.${q(pr.id)}`, { status: "approved", po_id: null, updated_at: now() });
      if (to === "closed" && pr.status === "ordered") await c.db("PATCH", "purchase_requests", `?id=eq.${q(pr.id)}`, { status: "closed", updated_at: now() });
    }
    await c.audit(`po.${to}`, ex.po_id, { note });
    return { ok: true };
  },

  // ---- goods receipt ----
  async "grn.list"(c, b) {
    c.need("stores.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const [grns, batches] = await Promise.all([all(c.db, "grns", `?date=gte.${q(from)}&date=lte.${q(to)}`), all(c.db, "batches", `?date=gte.${q(from)}&date=lte.${q(to)}`)]);
    const sup = codeKey(text(b.supplier, 40));
    const mat = codeKey(text(b.material, 40));
    const rows = batches
      .map((x) => batchOut(x))
      .filter((x) => (!sup || codeKey(x.supplier_code) === sup) && (!mat || codeKey(x.material_code) === mat))
      .sort((a, b) => a.date.localeCompare(b.date) || byCode(a.batch_id, b.batch_id));
    const grnIds = new Set(rows.map((r) => r.grn_id));
    return { from, to, grns: grns.map(grnOut).filter((g) => grnIds.has(g.grn_id) || (!sup && !mat)), batches: rows };
  },
  async "grn.get"(c, b) {
    c.need("stores.view");
    const r = await must(c.db, "grns", "grn_id", text(b.grn_id, 20), "Receipt");
    const batches = await all(c.db, "batches", `?grn_id=eq.${q(r.grn_id)}`);
    const moves = await all(c.db, "stock_moves", `?ref=eq.${q(r.grn_id)}`);
    const bal = new Map<string, number>();
    for (const x of batches) {
      const mv = await all(c.db, "stock_moves", `?batch_id=eq.${q(x.batch_id)}`);
      bal.set(x.batch_id, round3(mv.reduce((s, m) => s + (Number(m.qty) || 0), 0)));
    }
    return { grn: grnOut(r), batches: batches.map((x) => batchOut(x, bal.get(x.batch_id) ?? 0)).sort((a, b) => byCode(a.batch_id, b.batch_id)), moves: moves.map(moveOut) };
  },
  /** Receive goods against an approved order. Each line becomes a material batch waiting for inspection. */
  async "grn.create"(c, b) {
    c.need("stores.edit");
    const today = todayOf(c.settings);
    const date = recordDate(b.date, today);
    const por = await must(c.db, "purchase_orders", "po_id", text(b.po_id, 20), "Order");
    if (por.status !== "approved") throw fail(400, `${por.po_id} is ${por.status}; goods can only be received against an approved order.`);
    if (backdateOn(c.settings) && por.date && date < String(por.date)) throw fail(400, `The receipt date can't be before ${por.po_id} (${por.date}).`);
    const po = await poWithBalance(c.db, por);
    const mats = await materialsMap(c.db);
    const tol = tolOf(c);
    const lines: { material_code: string; qty: number; supplier_lot: string; cert_ref: string; uom: string }[] = [];
    for (const x of (Array.isArray(b.lines) ? b.lines : []).slice(0, LIMITS.lines)) {
      if (!x || x.qty === undefined || x.qty === null || String(x.qty).trim() === "" || Number(x.qty) === 0) continue;
      const code = cleanCode(x.material_code, "Material code");
      const line = po.balance.find((l) => codeKey(l.material_code) === codeKey(code));
      if (!line) throw fail(400, `${code} isn't on ${po.po_id}.`);
      if (lines.some((l) => codeKey(l.material_code) === codeKey(code))) throw fail(400, `${code} is listed twice.`);
      const qty = cleanQty(x.qty, `Quantity of ${code}`) as number;
      try {
        checkReceipt(code, qty, line, tol);
      } catch (e: any) {
        throw fail(400, e.message);
      }
      const supplier_lot = text(x.supplier_lot, 60);
      if (!supplier_lot) throw fail(400, `Supplier lot / heat / batch number of ${code} is required.`);
      lines.push({ material_code: line.material_code, qty, supplier_lot, cert_ref: text(x.cert_ref, 60), uom: mats.get(codeKey(line.material_code))?.uom ?? "" });
    }
    if (!lines.length) throw fail(400, "Enter the quantity received for at least one material.");
    const head = { po_id: po.po_id, supplier_code: po.supplier_code, supplier_name: po.supplier_name, vehicle: text(b.vehicle, 40), challan_no: text(b.challan_no, 40), invoice_no: text(b.invoice_no, 40), notes: text(b.notes, 1000) };
    const grn_id = await insertWithId(c.db, "grns", "grn_id", "GRN", date, { ...head, received_by: c.me.uid, received_by_name: c.me.name, created_at: now() });
    for (const [i, l] of lines.entries()) {
      await c.db("POST", "batches", "", {
        batch_id: batchId(grn_id, i + 1),
        grn_id,
        date,
        po_id: po.po_id,
        supplier_code: po.supplier_code,
        supplier_lot: l.supplier_lot,
        material_code: l.material_code,
        material_key: codeKey(l.material_code),
        uom: l.uom,
        received_qty: l.qty,
        inspection: "pending",
        cert_ref: l.cert_ref,
        created_at: now(),
      });
    }
    const after = poBalance(po.lines, [...po.balance.map((l) => ({ material_code: l.material_code, qty: l.received })), ...lines]);
    if (poFullyReceived(after)) await c.db("PATCH", "purchase_orders", `?id=eq.${q(por.id)}`, { status: "received", updated_at: now() });
    await c.audit("grn.create", grn_id, { ...head, lines });
    return { grn_id };
  },

  /** Incoming inspection of a batch: accepted + rejected = received. Only the accepted quantity enters stock. */
  async "batches.inspect"(c, b) {
    c.need("stores.edit");
    const r = await must(c.db, "batches", "batch_id", text(b.batch_id, 40), "Batch");
    if (r.inspection !== "pending") throw fail(400, `${r.batch_id} has already been inspected (${r.inspection}). Correct stock with a stock count if needed.`);
    let res;
    try {
      res = cleanInspection(Number(r.received_qty) || 0, b.accepted, b.rejected);
    } catch (e: any) {
      throw fail(400, e.message);
    }
    const note = text(b.note, 500);
    if (res.rejected > 0 && !note) throw fail(400, "Say why part of the batch was rejected.");
    // Historic entry (go-live migration): an Admin may date the stock receipt earlier, never before the GRN.
    const today = todayOf(c.settings);
    const { date: receiptDate, backdated } = historicDate(b.date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Receipt date", notBefore: String(r.date ?? "") || null, notBeforeLabel: "the GRN" });
    // Claim the batch first so two people can't inspect it at once.
    await c.db("PATCH", "batches", `?id=eq.${q(r.id)}&inspection=eq.pending`, { inspection: res.status, accepted_qty: res.accepted, rejected_qty: res.rejected, inspection_note: note, cert_ref: text(b.cert_ref, 60) || r.cert_ref || "", inspected_by: c.me.name, inspected_at: now() });
    const again = await one(c.db, "batches", `?id=eq.${q(r.id)}`);
    if (!again || again.inspected_by !== c.me.name || Number(again.accepted_qty) !== res.accepted) throw fail(409, `${r.batch_id} was just inspected by someone else.`);
    if (res.accepted > 0) await addMove(c, { date: receiptDate, kind: "receipt", material_code: r.material_code, batch_id: r.batch_id, qty: res.accepted, ref: r.grn_id, note: `Accepted at inspection` });
    await c.audit("batches.inspect", r.batch_id, { ...res, note, ...(backdated ? { receipt_date: receiptDate, backdated: true, entered_on: today } : {}) });
    return { ok: true, ...res };
  },

  // ---- stock ----
  async "stock.list"(c) {
    c.need("stores.view");
    const [mats, batches, moves] = await Promise.all([all(c.db, "materials"), all(c.db, "batches"), movesOf(c.db)]);
    const rows = stockRows(
      mats.map(materialOut).filter((m) => m.active),
      moves.map((m) => ({ material_code: m.material_code, batch_id: m.batch_id, qty: Number(m.qty) })),
    );
    const bal = batchBalances(moves.map((m) => ({ material_code: m.material_code, batch_id: m.batch_id, qty: Number(m.qty) })));
    const pending = new Map<string, number>();
    for (const x of batches) if (x.inspection === "pending") pending.set(x.material_key, round3((pending.get(x.material_key) ?? 0) + (Number(x.received_qty) || 0)));
    const inStock = batches.map((x) => batchOut(x, bal.get(codeKey(x.batch_id)) ?? 0)).filter((x) => x.balance > 1e-9);
    const mm = new Map(mats.map((m) => [m.code_key, materialOut(m)]));
    return {
      rows: rows.map((r) => ({ ...r, grade_code: mm.get(codeKey(r.material_code))?.grade_code ?? "", awaiting_inspection: pending.get(codeKey(r.material_code)) ?? 0, batches: inStock.filter((x) => codeKey(x.material_code) === codeKey(r.material_code)).length })),
      batches: inStock.sort((a, b) => byCode(a.material_code, b.material_code) || a.date.localeCompare(b.date)),
    };
  },

  /** Physical count of a batch: the difference goes into the ledger as an adjustment. */
  async "stock.adjust"(c, b) {
    c.need("stores.approve");
    const r = await must(c.db, "batches", "batch_id", text(b.batch_id, 40), "Batch");
    if (r.inspection === "pending") throw fail(400, `${r.batch_id} hasn't been inspected yet, so it isn't in stock.`);
    const counted = cleanQty(b.counted, "Counted quantity", { allowZero: true }) as number;
    const note = required(b.note, "A reason", 300);
    const mv = await all(c.db, "stock_moves", `?batch_id=eq.${q(r.batch_id)}`);
    const system = round3(mv.reduce((s, m) => s + (Number(m.qty) || 0), 0));
    const diff = round3(counted - system);
    if (diff === 0) return { ok: true, diff: 0 };
    await addMove(c, { date: todayOf(c.settings), kind: "adjust", material_code: r.material_code, batch_id: r.batch_id, qty: diff, ref: "Stock count", note });
    await c.audit("stock.adjust", r.batch_id, { system, counted, diff, note });
    return { ok: true, diff };
  },

  async "ledger.list"(c, b) {
    c.need("stores.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const mat = codeKey(text(b.material, 40));
    const rows = await all(c.db, "stock_moves", `?date=gte.${q(from)}&date=lte.${q(to)}${mat ? `&material_key=eq.${q(mat)}` : ""}`);
    return { from, to, rows: rows.map(moveOut).sort((a, b) => a.at.localeCompare(b.at)) };
  },

  // ---- issues ----
  /** The FIFO suggestion for an issue, and every batch in stock to pick from by hand. */
  async "issues.suggest"(c, b) {
    c.need("stores.view");
    const m = materialOut(await mustMaterial(c.db, b.material_code));
    const batches = await batchStock(c.db, codeKey(m.code));
    const available = round3(batches.reduce((s, x) => s + x.balance, 0));
    const qty = cleanQty(b.qty, "Quantity", { optional: true });
    let draws: Draw[] = [];
    let error: string | null = null;
    if (qty) {
      try {
        draws = fifoPick(batches, qty);
      } catch (e: any) {
        error = e.message;
      }
    }
    return { material: m, available, batches, draws, error };
  },
  async "issues.create"(c, b) {
    c.need("stores.edit");
    const today = todayOf(c.settings);
    const date = recordDate(b.date, today);
    const m = materialOut(await mustMaterial(c.db, b.material_code));
    const key = codeKey(m.code);
    const qty = cleanQty(b.qty, "Quantity") as number;
    const depts = deptsOf(c);
    const issued_to = required(b.issued_to, "Issued to (department)", 40);
    if (depts.length && !depts.includes(issued_to)) throw fail(400, `Department must be one of: ${depts.join(", ")}.`);
    const batches = await batchStock(c.db, key);
    let draws: Draw[];
    try {
      draws = Array.isArray(b.draws) && b.draws.length ? checkDraws(b.draws, batches, qty) : fifoPick(batches, qty);
    } catch (e: any) {
      throw fail(400, `${m.code}: ${e.message}`);
    }
    const fields = { material_code: m.code, material_key: key, qty, uom: m.uom, issued_to, ref: text(b.ref, 60), notes: text(b.notes, 500), draws: JSON.stringify(draws) };
    const issue_id = await insertWithId(c.db, "issues", "issue_id", "IS", date, { ...fields, status: "issued", issued_by: c.me.uid, issued_by_name: c.me.name, created_at: now() });
    for (const d of draws) await addMove(c, { date, kind: "issue", material_code: m.code, batch_id: d.batch_id, qty: -d.qty, ref: issue_id, note: `To ${issued_to}${fields.ref ? ` · ${fields.ref}` : ""}` });
    // Someone may have issued from the same batch at the same moment: if any batch went below zero, undo this issue.
    const after = batchBalances((await movesOf(c.db, key)).map((x) => ({ material_code: x.material_code, batch_id: x.batch_id, qty: Number(x.qty) })));
    if (draws.some((d) => (after.get(codeKey(d.batch_id)) ?? 0) < -1e-9)) {
      await c.db("DELETE", "stock_moves", `?ref=eq.${q(issue_id)}&kind=eq.issue`);
      await c.db("DELETE", "issues", `?issue_id=eq.${q(issue_id)}`);
      throw fail(409, "Someone issued from the same batch just now and there isn't enough left. Try again.");
    }
    await c.audit("issues.create", issue_id, { ...fields, draws });
    return { issue_id };
  },
  async "issues.list"(c, b) {
    c.need("stores.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const mat = codeKey(text(b.material, 40));
    const dept = text(b.issued_to, 40);
    const ref = codeKey(text(b.ref, 60));
    const rows = (await all(c.db, "issues", `?date=gte.${q(from)}&date=lte.${q(to)}${mat ? `&material_key=eq.${q(mat)}` : ""}`))
      .map(issueOut)
      .filter((i) => (!dept || i.issued_to === dept) && (!ref || codeKey(i.ref).includes(ref)))
      .sort((a, b) => a.date.localeCompare(b.date) || byCode(a.issue_id, b.issue_id));
    return { from, to, rows, departments: deptsOf(c) };
  },
  /** Cancel an issue: the quantity goes back into the batches it came from. */
  async "issues.cancel"(c, b) {
    c.need("stores.approve");
    const r = await must(c.db, "issues", "issue_id", text(b.issue_id, 20), "Issue");
    if (r.status === "cancelled") return { ok: true };
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "issues", `?id=eq.${q(r.id)}`, { status: "cancelled", cancelled_by: c.me.name, cancelled_at: now(), cancel_note: note });
    for (const d of parseJson<Draw[]>(r.draws, [])) await addMove(c, { date: todayOf(c.settings), kind: "issue_cancel", material_code: r.material_code, batch_id: d.batch_id, qty: d.qty, ref: r.issue_id, note });
    await c.audit("issues.cancel", r.issue_id, { note, qty: r.qty, material: r.material_code });
    return { ok: true };
  },
};

// ---- read API v1 (CONTRACTS.md, 05 STORES) ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Stock of every active material: [{material_code, description, uom, on_hand, reorder_level, below_reorder}]. */
  async stock(c) {
    return (await stockAll(c.db)).map((s) => ({ material_code: s.material_code, description: s.description, uom: s.uom, on_hand: s.on_hand, reorder_level: s.reorder_level, below_reorder: s.below_reorder }));
  },
  /** Issues between from and to (production dates, at most 92 days; default today). Cancelled issues are left out. */
  async issues(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.readRangeDays);
    return (await all(c.db, "issues", `?date=gte.${q(from)}&date=lte.${q(to)}&status=eq.issued`))
      .map(issueOut)
      .sort((a, b) => a.date.localeCompare(b.date) || byCode(a.issue_id, b.issue_id))
      .map((i) => ({ issue_id: i.issue_id, date: i.date, material_code: i.material_code, qty: i.qty, uom: i.uom, issued_to: i.issued_to, ref: i.ref }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [stock, pending, prs, pos, grns, issues] = await Promise.all([
    stockAll(c.db),
    all(c.db, "batches", "?inspection=eq.pending"),
    all(c.db, "purchase_requests", "?status=eq.open"),
    all(c.db, "purchase_orders", "?status=eq.draft"),
    all(c.db, "grns", `?date=eq.${q(date)}`),
    all(c.db, "issues", `?date=eq.${q(date)}&status=eq.issued`),
  ]);
  const below = stock.filter((s) => s.below_reorder);
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const s of below.slice(0, 5)) alerts.push({ text: `${s.material_code} is at ${s.on_hand} ${s.uom} (reorder level ${s.reorder_level})`, level: s.on_hand <= 0 ? "bad" : "warn" });
  if (below.length > 5) alerts.push({ text: `${below.length - 5} more material(s) at or below reorder level`, level: "warn" });
  if (pending.length) alerts.push({ text: `${pending.length} received batch(es) waiting for incoming inspection`, level: "info" });
  if (pos.length) alerts.push({ text: `${pos.length} purchase order(s) waiting for approval`, level: "info" });
  return {
    asOf: now(),
    kpis: [
      { label: "Materials below reorder", value: below.length, tone: below.length ? ("warn" as const) : ("good" as const) },
      { label: "Batches awaiting inspection", value: pending.length, tone: pending.length ? ("warn" as const) : ("good" as const) },
      { label: "Receipts today", value: grns.length },
      { label: "Issues today", value: issues.length },
      { label: "Requests to approve", value: prs.length },
      { label: "Orders to approve", value: pos.length },
    ],
    alerts,
    facts: { date, materials_below_reorder: below.length },
  };
}

export default serve({
  id: "stores",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["suppliers", "materials", "purchase_requests", "purchase_orders", "grns", "batches", "issues", "stock_moves", "grade_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "four_eyes" || key === "allow_backdate") return v === "1" ? "1" : "0";
    if (key === "grn_tolerance_pct") return String(cleanInt(v, "Receipt tolerance (%)", 0, 50));
    if (key === "departments" || key === "uoms") {
      const l = parseList(v);
      if (!l.length) throw fail(400, `Keep at least one ${key === "uoms" ? "unit" : "department"}.`);
      return l.join(", ");
    }
    return text(v, 500);
  },
  actions,
  read,
  ec2,
});


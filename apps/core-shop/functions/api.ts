// Core Shop (Foundry OS app 07). Accounts, roles, audit, suite sign-in, the read API, EC2 and the local copies
// of parts and layouts come from the shared kit (functions/_kit).
//
// Optional links (the app works without them):
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → parts (read "parts").
// - Production Planning (04): PLANNING_URL, PLANNING_READ_KEY, PLANNING_ANON_KEY → the day's plan (read "plan").
// - Pattern & Tooling (03): PATTERN_URL, PATTERN_READ_KEY, PATTERN_ANON_KEY → layouts (read "patterns").
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  awaiting,
  boxLife,
  cleanBatch,
  cleanCode,
  cleanCoreBox,
  cleanDate,
  cleanInt,
  cleanRange,
  codeKey,
  dayConfig,
  LIMITS,
  nextBatchId,
  parseList,
  partNeeds,
  PERMS,
  PROCESSES,
  productionDate,
  readiness,
  ROLES,
  SETTINGS,
  stockKey,
  stockOf,
  type BoxPart,
  type Layout,
  type PlanLine,
  type RejectLine,
} from "./_shared/model.ts";

/** Parts from Product & Engineering (approved and draft, so new parts can get core boxes). */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", params: { status: "approved,draft" }, table: "part_refs", refOf: (r) => String(r.part_no ?? "") };
/** Approved layouts from Pattern & Tooling. */
const PATTERNS: MasterSpec = { prefix: "PATTERN", name: "patterns", table: "pattern_refs", refOf: (r) => String(r.pattern_code ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const json = <T>(s: unknown, fallback: T): T => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return (v ?? fallback) as T;
  } catch {
    return fallback;
  }
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const warnPct = (s: Record<string, string>) => {
  const n = Number(s.box_life_warn_pct);
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : 90;
};

// ---- shapes ----
function boxOut(r: Row, made = 0, pct = 90) {
  const cores_per_box = Number(r.cores_per_box) || 1;
  const box_life = num(r.box_life);
  const shots_before = Number(r.shots_before) || 0;
  return {
    id: r.id as string,
    code: r.code as string,
    description: (r.description ?? "") as string,
    rev: (r.rev ?? "") as string,
    parts: json<BoxPart[]>(r.parts, []),
    cores_per_box,
    core_weight_kg: num(r.core_weight_kg),
    process: r.process as string,
    box_life,
    shots_before,
    status: (r.status === "retired" ? "retired" : "active") as "active" | "retired",
    notes: (r.notes ?? "") as string,
    cores_made: made,
    life: boxLife(made, cores_per_box, shots_before, box_life, pct),
    updated_at: r.updated_at ?? null,
    updated_by: (r.updated_by ?? "") as string,
  };
}
type Box = ReturnType<typeof boxOut>;

function batchOut(r: Row) {
  const made = Number(r.made) || 0;
  const ok = Number(r.ok) || 0;
  const rejected = Number(r.rejected) || 0;
  return {
    id: r.id as string,
    batch_id: r.batch_id as string,
    date: r.date as string,
    shift: (r.shift ?? "") as string,
    core_box: r.core_box as string,
    part_no: r.part_no as string,
    made,
    ok,
    rejected,
    awaiting: awaiting({ made, ok, rejected }),
    rejects: json<RejectLine[]>(r.rejects, []),
    sand_ref: (r.sand_ref ?? "") as string,
    operator: (r.operator ?? "") as string,
    machine: (r.machine ?? "") as string,
    curing_min: num(r.curing_min),
    notes: (r.notes ?? "") as string,
    by: (r.updated_by || r.created_by_name || "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}
type Batch = ReturnType<typeof batchOut>;
const moveOut = (r: Row) => ({
  id: r.id as string,
  date: r.date as string,
  kind: (r.kind === "scrap" ? "scrap" : "issue") as "issue" | "scrap",
  core_box: r.core_box as string,
  part_no: r.part_no as string,
  qty: Number(r.qty) || 0,
  mould_ref: (r.mould_ref ?? "") as string,
  pattern_code: (r.pattern_code ?? "") as string,
  note: (r.note ?? "") as string,
  by: (r.by_name ?? "") as string,
  at: r.at as string,
});

const sortBatches = (a: Batch, b: Batch) => (a.date === b.date ? a.batch_id.localeCompare(b.batch_id) : a.date.localeCompare(b.date));

// ---- lookups ----
async function mustRow(db: Db, table: string, id: unknown, what: string) {
  const r = ((await db("GET", table, `?id=eq.${q(id)}`)) as Row[])[0];
  if (!r) throw fail(404, `That ${what} doesn't exist any more.`);
  return r;
}
async function findBox(db: Db, code: string) {
  return ((await db("GET", "core_boxes", `?code_key=eq.${q(codeKey(code))}`)) as Row[])[0] ?? null;
}
async function madeByBox(db: Db) {
  const m = new Map<string, number>();
  for (const b of await all(db, "core_batches")) m.set(b.box_key, (m.get(b.box_key) ?? 0) + (Number(b.made) || 0));
  return m;
}
async function allStock(db: Db) {
  const [batches, moves] = await Promise.all([all(db, "core_batches"), all(db, "core_moves")]);
  return stockOf(
    batches.map((b) => ({ part_no: b.part_no, core_box: b.core_box, ok: Number(b.ok) || 0 })),
    moves.map((m) => ({ part_no: m.part_no, core_box: m.core_box, qty: Number(m.qty) || 0, kind: m.kind })),
  );
}
async function availableOf(db: Db, partNo: string, box: string) {
  return (await allStock(db)).find((s) => stockKey(s.part_no, s.core_box) === stockKey(partNo, box))?.available ?? 0;
}
async function batchesBetween(db: Db, from: string, to: string) {
  return (await all(db, "core_batches", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map(batchOut).sort(sortBatches);
}
const shiftsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.shifts);
const reasonsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.reject_reasons);
const machinesOf = (c: { settings: Record<string, string> }) => parseList(c.settings.machines);

/** Parts this box's lines name that Product & Engineering doesn't know (only when connected). */
async function checkParts(c: Ctx, parts: BoxPart[]) {
  const { items, state } = await readMaster(c.db, PARTS, 60_000);
  const known = new Set(items.map((p) => masterKey(String(p.part_no ?? ""))));
  const unknown = parts.filter((p) => !known.has(masterKey(p.part_no))).map((p) => p.part_no);
  if (c.settings.require_part_link === "1") {
    if (!state.connected) throw fail(400, "Product & Engineering isn't connected, and Settings say parts must come from it.");
    if (unknown.length) throw fail(400, `Not in Product & Engineering: ${unknown.join(", ")}.`);
  }
  // Use Product & Engineering's spelling of each part number.
  const spell = new Map(items.map((p) => [masterKey(String(p.part_no ?? "")), String(p.part_no)]));
  return parts.map((p) => ({ ...p, part_no: spell.get(masterKey(p.part_no)) ?? p.part_no }));
}

/** The day's approved plan from Production Planning. lines is null when it isn't connected. */
async function planFor(date: string): Promise<{ lines: Row[] | null; error: string | null }> {
  try {
    const list = await readModule<Row[]>("PLANNING", "plan", { from: date, to: date });
    if (list === null) return { lines: null, error: null };
    return { lines: Array.isArray(list) ? list : [], error: null };
  } catch (e: any) {
    return { lines: null, error: String(e?.message ?? e).slice(0, 300) };
  }
}
const layoutsOf = (items: Row[]): Layout[] =>
  items
    .map((p) => ({ pattern_code: String(p.pattern_code ?? ""), layout: (Array.isArray(p.layout) ? p.layout : []).map((l: Row) => ({ part_no: String(l.part_no ?? ""), cavities: Number(l.cavities) || 0 })) }))
    .filter((p) => p.pattern_code && p.layout.length);

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: batches, issues and totals. */
  async "day.get"(c, b) {
    c.need("cores.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const [bRows, mRows] = await Promise.all([all(c.db, "core_batches", `?date=eq.${q(date)}`), all(c.db, "core_moves", `?date=eq.${q(date)}`)]);
    const batches = bRows.map(batchOut).sort(sortBatches);
    const moves = mRows.map(moveOut).sort((a, b) => a.at.localeCompare(b.at));
    const sum = (f: (x: Batch) => number) => batches.reduce((s, x) => s + f(x), 0);
    const reasons = new Map<string, number>();
    for (const x of batches) for (const r of x.rejects) reasons.set(r.reason, (reasons.get(r.reason) ?? 0) + r.qty);
    const parts = new Map<string, { part_no: string; core_box: string; made: number; ok: number; rejected: number }>();
    for (const x of batches) {
      const k = stockKey(x.part_no, x.core_box);
      const t = parts.get(k) ?? { part_no: x.part_no, core_box: x.core_box, made: 0, ok: 0, rejected: 0 };
      t.made += x.made;
      t.ok += x.ok;
      t.rejected += x.rejected;
      parts.set(k, t);
    }
    return {
      date,
      today,
      batches,
      moves,
      by_part: [...parts.values()].sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true })),
      by_reason: [...reasons.entries()].map(([reason, qty]) => ({ reason, qty })).sort((a, b) => b.qty - a.qty),
      stats: {
        made: sum((x) => x.made),
        ok: sum((x) => x.ok),
        rejected: sum((x) => x.rejected),
        awaiting: sum((x) => x.awaiting),
        issued: moves.filter((m) => m.kind === "issue").reduce((s, m) => s + m.qty, 0),
        scrapped: moves.filter((m) => m.kind === "scrap").reduce((s, m) => s + m.qty, 0),
      },
    };
  },

  /** What the forms offer: core boxes, parts from Product & Engineering, shifts, reasons and machines. */
  async options(c) {
    c.need("cores.view");
    const [{ items, state }, boxes] = await Promise.all([readMaster(c.db, PARTS), all(c.db, "core_boxes")]);
    return {
      boxes: boxes.map((r) => boxOut(r)).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
      parts: items.map((p) => ({ part_no: String(p.part_no ?? ""), description: String(p.description ?? "") })).filter((p) => p.part_no).sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true })),
      partsState: state,
      shifts: shiftsOf(c),
      reasons: reasonsOf(c),
      machines: machinesOf(c),
      processes: PROCESSES,
      requirePartLink: c.settings.require_part_link === "1",
      today: todayOf(c.settings),
    };
  },

  async "parts.sync"(c) {
    c.need("cores.edit");
    return { state: await syncMaster(c.db, PARTS) };
  },
  async "patterns.sync"(c) {
    c.need("cores.edit");
    return { state: await syncMaster(c.db, PATTERNS) };
  },

  // ---- core box master ----
  async "boxes.list"(c) {
    c.need("cores.view");
    const [rows, made, stock, { items, state }] = await Promise.all([all(c.db, "core_boxes"), madeByBox(c.db), allStock(c.db), readMaster(c.db, PARTS)]);
    const known = new Set(items.map((p) => masterKey(String(p.part_no ?? ""))));
    const pct = warnPct(c.settings);
    return {
      boxes: rows
        .map((r) => {
          const box = boxOut(r, made.get(r.code_key) ?? 0, pct);
          return {
            ...box,
            available: stock.filter((s) => codeKey(s.core_box) === r.code_key).map((s) => ({ part_no: s.part_no, available: s.available })),
            unknown_parts: state.connected && !state.error ? box.parts.filter((p) => !known.has(masterKey(p.part_no))).map((p) => p.part_no) : [],
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true })),
      partsState: state,
    };
  },

  async "boxes.get"(c, b) {
    c.need("cores.view");
    const r = await findBox(c.db, cleanCode(b.code, "Core box code"));
    if (!r) throw fail(404, `There is no core box ${text(b.code)}.`);
    const [batches, moves, stock] = await Promise.all([all(c.db, "core_batches", `?box_key=eq.${q(r.code_key)}`), all(c.db, "core_moves", `?box_key=eq.${q(r.code_key)}`), allStock(c.db)]);
    const made = batches.reduce((s, x) => s + (Number(x.made) || 0), 0);
    return {
      box: boxOut(r, made, warnPct(c.settings)),
      batches: batches.map(batchOut).sort(sortBatches).reverse().slice(0, 200),
      moves: moves.map(moveOut).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200),
      stock: stock.filter((s) => codeKey(s.core_box) === r.code_key),
    };
  },

  /** Add or change a core box. The code can't be changed once made (batches refer to it). */
  async "boxes.save"(c, b) {
    c.need("cores.approve");
    const ex = b.id ? await mustRow(c.db, "core_boxes", b.id, "core box") : null;
    const v = cleanCoreBox(ex ? { ...b, code: ex.code } : b);
    const parts = await checkParts(c, v.parts);
    const row = { description: v.description, rev: v.rev, parts: JSON.stringify(parts), cores_per_box: v.cores_per_box, core_weight_kg: v.core_weight_kg, process: v.process, box_life: v.box_life, shots_before: v.shots_before, status: v.status, notes: v.notes, updated_at: now(), updated_by: c.me.name };
    const detail = { ...row, parts, updated_at: undefined, updated_by: undefined };
    if (ex) {
      await c.db("PATCH", "core_boxes", `?id=eq.${q(ex.id)}`, row);
      await c.audit("boxes.update", ex.code, detail);
      return { code: ex.code };
    }
    if (await findBox(c.db, v.code)) throw fail(400, `Core box ${v.code} already exists.`);
    await c.db("POST", "core_boxes", "", { ...row, code: v.code, code_key: codeKey(v.code), created_at: now() });
    await c.audit("boxes.create", v.code, detail);
    return { code: v.code };
  },

  // ---- core batches ----
  async "batches.get"(c, b) {
    c.need("cores.view");
    const r = ((await c.db("GET", "core_batches", `?batch_id=eq.${q(text(b.batch_id, 40))}`)) as Row[])[0];
    if (!r) throw fail(404, `There is no core batch ${text(b.batch_id, 40)}.`);
    return { batch: batchOut(r), available: await availableOf(c.db, r.part_no, r.core_box) };
  },

  /** Record or edit a core batch. Its core box and part are fixed once recorded. */
  async "batches.save"(c, b) {
    c.need("cores.edit");
    const today = todayOf(c.settings);
    const ex = b.id ? await mustRow(c.db, "core_batches", b.id, "core batch") : null;
    const shifts = shiftsOf(c);
    const reasons = reasonsOf(c);
    const machines = machinesOf(c);
    const keep = (list: string[], v: unknown) => (v && list.length ? [...new Set([...list, String(v)])] : list);
    const exRejects = ex ? json<RejectLine[]>(ex.rejects, []).map((r) => r.reason) : [];
    const v = cleanBatch(b, { shifts: keep(shifts, ex?.shift), reasons: reasons.length ? [...new Set([...reasons, ...exRejects])] : [], machines: keep(machines, ex?.machine) });
    const fields = { shift: v.shift, made: v.made, ok: v.ok, rejected: v.rejected, rejects: JSON.stringify(v.rejects), sand_ref: v.sand_ref, operator: v.operator, machine: v.machine, curing_min: v.curing_min, notes: v.notes };
    if (ex) {
      // Fewer ok cores can't take stock below what has already been issued.
      const drop = (Number(ex.ok) || 0) - v.ok;
      if (drop > 0) {
        const avail = await availableOf(c.db, ex.part_no, ex.core_box);
        if (drop > avail) throw fail(400, `Only ${avail} ${ex.part_no} cores of ${ex.core_box} are still in stock; the others have been issued. OK cores can go down by at most ${avail}.`);
      }
      await c.db("PATCH", "core_batches", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now(), updated_by: c.me.name });
      await c.audit("batches.update", ex.batch_id, { ...v, was: { made: ex.made, ok: ex.ok, rejected: ex.rejected } });
      return { batch_id: ex.batch_id };
    }
    const date = b.date ? cleanDate(b.date) : today;
    if (date > today) throw fail(400, "A core batch can't be on a future production date.");
    const box = await findBox(c.db, cleanCode(b.core_box, "Core box"));
    if (!box) throw fail(400, `There is no core box ${text(b.core_box, 40)}. Add it under Core boxes first.`);
    if (box.status === "retired") throw fail(400, `Core box ${box.code} is retired.`);
    const parts = json<BoxPart[]>(box.parts, []);
    const part = parts.find((p) => codeKey(p.part_no) === codeKey(text(b.part_no, 60))) ?? (parts.length === 1 && !text(b.part_no) ? parts[0] : undefined);
    if (!part) throw fail(400, `Core box ${box.code} makes cores for ${parts.map((p) => p.part_no).join(", ")}. Pick one of those parts.`);
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "core_batches", `?date=eq.${q(date)}`)).map((r) => String(r.batch_id));
      const batch_id = nextBatchId(date, ids);
      try {
        await c.db("POST", "core_batches", "", { ...fields, batch_id, date, core_box: box.code, box_key: box.code_key, part_no: part.part_no, part_key: codeKey(part.part_no), created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
        await c.audit("batches.create", batch_id, { ...v, date, core_box: box.code, part_no: part.part_no });
        return { batch_id, date };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  async "batches.remove"(c, b) {
    c.need("cores.approve");
    const r = await mustRow(c.db, "core_batches", b.id, "core batch");
    const note = required(b.note, "A reason", 300);
    const avail = await availableOf(c.db, r.part_no, r.core_box);
    if ((Number(r.ok) || 0) > avail) throw fail(400, `Some of this batch's cores have been issued (only ${avail} left in stock). Remove those issues first, or correct the batch instead.`);
    await c.db("DELETE", "core_batches", `?id=eq.${q(r.id)}`);
    await c.audit("batches.remove", r.batch_id, { note, date: r.date, core_box: r.core_box, part_no: r.part_no, made: r.made, ok: r.ok, rejected: r.rejected });
    return { ok: true };
  },

  /** Batches over a date range, with filters. */
  async "records.list"(c, b) {
    c.need("cores.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const part = codeKey(text(b.part, 60));
    const box = codeKey(text(b.box, 40));
    const shift = text(b.shift, 20);
    const rows = (await batchesBetween(c.db, from, to)).filter((r) => (!part || codeKey(r.part_no) === part) && (!box || codeKey(r.core_box) === box) && (!shift || r.shift === shift));
    return { from, to, rows };
  },

  // ---- stock and issues ----
  async "stock.list"(c) {
    c.need("cores.view");
    const [stock, boxes] = await Promise.all([allStock(c.db), all(c.db, "core_boxes")]);
    const info = new Map(boxes.map((r) => [r.code_key, r]));
    return {
      stock: stock.map((s) => {
        const bx = info.get(codeKey(s.core_box));
        return { ...s, process: (bx?.process ?? "") as string, core_weight_kg: num(bx?.core_weight_kg), box_status: (bx?.status ?? "") as string };
      }),
    };
  },

  async "moves.list"(c, b) {
    c.need("cores.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const rows = (await all(c.db, "core_moves", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map(moveOut).sort((a, b) => (a.date === b.date ? a.at.localeCompare(b.at) : a.date.localeCompare(b.date)));
    return { from, to, rows };
  },

  /** Issue ok cores to moulding, or scrap cores from stock. Never more than is in stock. */
  async "moves.save"(c, b) {
    c.need("cores.edit");
    const today = todayOf(c.settings);
    const kind = b.kind === "scrap" ? "scrap" : "issue";
    const date = b.date ? cleanDate(b.date) : today;
    if (date > today) throw fail(400, "Pick today or an earlier production date.");
    const box = await findBox(c.db, cleanCode(b.core_box, "Core box"));
    if (!box) throw fail(400, `There is no core box ${text(b.core_box, 40)}.`);
    const part = json<BoxPart[]>(box.parts, []).find((p) => codeKey(p.part_no) === codeKey(text(b.part_no, 60)));
    if (!part) throw fail(400, `Core box ${box.code} doesn't make cores for ${text(b.part_no, 60) || "that part"}.`);
    const qty = cleanInt(b.qty, kind === "scrap" ? "Cores scrapped" : "Cores issued", 1, LIMITS.cores) as number;
    const avail = await availableOf(c.db, part.part_no, box.code);
    if (qty > avail) throw fail(400, `Only ${avail} ${part.part_no} cores of ${box.code} are in stock.`);
    const mould_ref = text(b.mould_ref, 60);
    const pattern_code = text(b.pattern_code, 40);
    const note = kind === "scrap" ? required(b.note, "Why the cores are scrapped", 300) : text(b.note, 300);
    if (kind === "issue" && !mould_ref && !pattern_code) throw fail(400, "Say which moulds or pattern the cores are for.");
    const row = { date, kind, core_box: box.code, box_key: box.code_key, part_no: part.part_no, part_key: codeKey(part.part_no), qty, mould_ref, pattern_code, note, by_uid: c.me.uid, by_name: c.me.name, at: now() };
    await c.db("POST", "core_moves", "", row);
    await c.audit(kind === "scrap" ? "stock.scrap" : "stock.issue", `${part.part_no} ${box.code}`, { date, qty, mould_ref, pattern_code, note, available_before: avail });
    return { ok: true, available: avail - qty };
  },

  async "moves.remove"(c, b) {
    c.need("cores.approve");
    const r = await mustRow(c.db, "core_moves", b.id, "stock entry");
    const note = required(b.note, "A reason", 300);
    await c.db("DELETE", "core_moves", `?id=eq.${q(r.id)}`);
    await c.audit("stock.remove", `${r.part_no} ${r.core_box}`, { note, kind: r.kind, date: r.date, qty: r.qty, mould_ref: r.mould_ref, pattern_code: r.pattern_code });
    return { ok: true };
  },

  // ---- readiness ----
  /** Cores needed for the day's planned moulds against cores in stock. */
  async "readiness.get"(c, b) {
    c.need("cores.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const [plan, pats, boxes, stock, typed] = await Promise.all([planFor(date), readMaster(c.db, PATTERNS), all(c.db, "core_boxes"), allStock(c.db), all(c.db, "typed_plan", `?date=eq.${q(date)}`)]);
    const typedLines = typed
      .map((t) => ({ id: t.id as string, part_no: t.part_no as string, pattern_code: (t.pattern_code ?? "") as string, moulds: Number(t.moulds) || 0, pieces_per_mould: Number(t.pieces_per_mould) || 1, note: (t.note ?? "") as string }))
      .sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
    const usePlanning = plan.lines !== null;
    const lines: PlanLine[] = usePlanning
      ? plan.lines!.map((l) => ({ part_no: String(l.part_no ?? ""), pattern_code: String(l.pattern_code ?? ""), planned_moulds: Number(l.planned_moulds) || 0, planned_pieces: num(l.planned_pieces) })).filter((l) => l.part_no)
      : typedLines.map((t) => ({ part_no: t.part_no, pattern_code: t.pattern_code, planned_moulds: t.moulds, planned_pieces: t.moulds * t.pieces_per_mould }));
    const needs = partNeeds(lines, layoutsOf(pats.items));
    const rows = readiness(
      needs,
      boxes.map((r) => ({ code: r.code, status: r.status, parts: json<BoxPart[]>(r.parts, []) })),
      stock,
    );
    return {
      date,
      today,
      source: usePlanning ? "planning" : "typed",
      planState: { connected: plan.lines !== null || !!plan.error, error: plan.error },
      patternsState: pats.state,
      plan: usePlanning ? plan.lines!.map((l) => ({ order_id: String(l.order_id ?? ""), part_no: String(l.part_no ?? ""), pattern_code: String(l.pattern_code ?? ""), planned_moulds: Number(l.planned_moulds) || 0, planned_pieces: num(l.planned_pieces) })) : [],
      typed: typedLines,
      needs,
      rows,
      stats: { parts: needs.length, short: rows.filter((r) => r.state === "short").length, no_box: rows.filter((r) => r.state === "no_box").length, ready: rows.filter((r) => r.state === "ready").length },
    };
  },

  /** A typed plan line (moulds of a part on a date), used when Production Planning isn't connected. */
  async "plan.save"(c, b) {
    c.need("cores.edit");
    const date = cleanDate(b.date);
    const part_no = cleanCode(b.part_no, "Part number");
    const pattern_code = text(b.pattern_code, 40) ? cleanCode(b.pattern_code, "Pattern code") : "";
    const moulds = cleanInt(b.moulds, "Moulds planned", 1, LIMITS.cores) as number;
    const pieces_per_mould = cleanInt(b.pieces_per_mould ?? 1, "Castings of this part per mould", 1, 200) as number;
    const note = text(b.note, 200);
    const row = { part_no, part_key: codeKey(part_no), pattern_code, moulds, pieces_per_mould, note };
    if (b.id) {
      const ex = await mustRow(c.db, "typed_plan", b.id, "plan line");
      await c.db("PATCH", "typed_plan", `?id=eq.${q(ex.id)}`, row);
      await c.audit("plan.update", `${part_no} ${ex.date}`, row);
      return { ok: true };
    }
    const dup = ((await c.db("GET", "typed_plan", `?date=eq.${q(date)}&part_key=eq.${q(codeKey(part_no))}`)) as Row[])[0];
    if (dup) throw fail(400, `${part_no} is already planned on ${date}. Change that line instead.`);
    await c.db("POST", "typed_plan", "", { ...row, date, created_at: now(), created_by: c.me.name });
    await c.audit("plan.create", `${part_no} ${date}`, row);
    return { ok: true };
  },

  async "plan.remove"(c, b) {
    c.need("cores.edit");
    const r = await mustRow(c.db, "typed_plan", b.id, "plan line");
    await c.db("DELETE", "typed_plan", `?id=eq.${q(r.id)}`);
    await c.audit("plan.remove", `${r.part_no} ${r.date}`, { moulds: r.moulds });
    return { ok: true };
  },
};

// ---- read API v1: core batches and core stock, for Moulding, Pouring, WIP and analytics ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** One row per core batch between from and to (production dates; default today; at most 92 days). */
  async core_batches(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.readDays);
    return (await batchesBetween(c.db, from, to)).map((r) => ({ batch_id: r.batch_id, date: r.date, part_no: r.part_no, core_box: r.core_box, made: r.made, ok: r.ok, rejected: r.rejected }));
  },
  /** OK cores in stock per part and core box (ok − issued − scrapped). */
  async core_stock(c) {
    return (await allStock(c.db)).map((s) => ({ part_no: s.part_no, core_box: s.core_box, available: Math.max(0, s.available) }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [rows, boxes, made] = await Promise.all([all(c.db, "core_batches", `?date=eq.${q(date)}`), all(c.db, "core_boxes"), madeByBox(c.db)]);
  const batches = rows.map(batchOut);
  const coresMade = batches.reduce((s, b) => s + b.made, 0);
  const coresOk = batches.reduce((s, b) => s + b.ok, 0);
  const rejected = batches.reduce((s, b) => s + b.rejected, 0);
  const rate = coresMade ? Math.round((rejected / coresMade) * 1000) / 10 : 0;
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  const pct = warnPct(c.settings);
  for (const r of boxes.filter((x) => x.status !== "retired")) {
    const box = boxOut(r, made.get(r.code_key) ?? 0, pct);
    if (box.life.state === "worn") alerts.push({ text: `Core box ${box.code} has reached its life (${box.life.shots} of ${box.box_life} shots)`, level: "bad" });
    else if (box.life.state === "near") alerts.push({ text: `Core box ${box.code} has used ${box.life.used_pct}% of its life`, level: "warn" });
  }
  if (rate >= 10) alerts.push({ text: `Core rejection is ${rate}% today`, level: "warn" });
  return {
    asOf: now(),
    kpis: [
      { label: "Cores made today", value: coresMade },
      { label: "OK cores today", value: coresOk },
      { label: "Cores rejected today", value: rejected, tone: rejected ? ("warn" as const) : ("good" as const) },
      { label: "Core rejection today", value: rate, unit: "%", tone: rate >= 10 ? ("bad" as const) : rate >= 5 ? ("warn" as const) : ("good" as const) },
    ],
    alerts: alerts.slice(0, 20),
    facts: { date, cores_made_today: coresMade, cores_rejected_today: rejected },
  };
}

export default serve({
  id: "core-shop",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["core_boxes", "core_batches", "core_moves", "typed_plan", "part_refs", "pattern_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "box_life_warn_pct") return String(cleanInt(v, "Warn at (% of box life)", 1, 100));
    if (key === "require_part_link") return v === "1" ? "1" : "0";
    if (key === "reject_reasons") {
      const l = parseList(v);
      if (!l.length) throw fail(400, "Keep at least one reject reason.");
      return l.join(", ");
    }
    if (key === "shifts" || key === "machines") return parseList(v).join(", ");
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

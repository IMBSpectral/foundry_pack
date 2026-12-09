// Metallurgy & Lab (Foundry OS app 09). Accounts, roles, audit, suite sign-in, the read API, EC2 and the local
// copy of grade specs come from the shared kit (functions/_kit).
//
// Optional links (the app works without them):
// - Melting (08): HEAT_URL, HEAT_READ_KEY, HEAT_ANON_KEY → the day's heats (read "heats", ?date=YYYY-MM-DD).
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → grade specs (read "materials").
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  addDays,
  carbonEquivalent,
  checkChemistry,
  checkMech,
  cleanChemistry,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanMech,
  cleanNum,
  cleanRange,
  codeKey,
  dayConfig,
  decisionError,
  heatKey,
  isDate,
  isLocked,
  isoToLocal,
  LIMITS,
  latestSample,
  localToIso,
  nextTestId,
  parseElements,
  parseList,
  PERMS,
  productionDate,
  ROLES,
  SAMPLE_TYPES,
  SETTINGS,
  specOf,
  trendStats,
  type Chemistry,
  type MechSpec,
  type SampleType,
  type Spec,
  type Status,
} from "./_shared/model.ts";

/** Material grades (chemistry and mechanical specs) from Product & Engineering. */
const MATERIALS: MasterSpec = { prefix: "PRODUCT", name: "materials", table: "material_refs", refOf: (r) => String(r.code ?? "") };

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
const elementsOf = (s: Record<string, string>) => parseElements(s.elements);
const byNo = (a: { heat_no: string }, b: { heat_no: string }) => a.heat_no.localeCompare(b.heat_no, undefined, { numeric: true });

// ---- grades ----
type Grade = { code: string; family: string; description: string; spec: Spec; mech: MechSpec };
const gradeOut = (m: Row): Grade => ({ code: String(m.code ?? ""), family: String(m.family ?? ""), description: String(m.description ?? ""), spec: specOf(m.chemistry), mech: (m.mechanical ?? {}) as MechSpec });
async function gradesOf(db: Db, maxAge?: number) {
  const { items, state } = await readMaster(db, MATERIALS, maxAge);
  const grades = items.map(gradeOut).filter((g) => g.code);
  const find = (code: string | null | undefined) => (code ? (grades.find((g) => masterKey(g.code) === masterKey(code)) ?? null) : null);
  return { grades, state, find };
}

// ---- shapes ----
function testOut(r: Row, tz: number) {
  return {
    id: r.id as string,
    test_id: r.test_id as string,
    heat_no: r.heat_no as string,
    heat_key: r.heat_key as string,
    date: r.date as string,
    sample_type: r.sample_type as SampleType,
    chemistry: json<Chemistry>(r.chemistry, {}),
    ce: num(r.ce),
    temp_c: num(r.temp_c),
    nodularity_pct: num(r.nodularity_pct),
    microstructure: (r.microstructure ?? "") as string,
    equipment: (r.equipment ?? "") as string,
    cal_overdue: Number(r.cal_overdue) === 1,
    tested_at: (r.tested_at || null) as string | null,
    tested_local: isoToLocal(r.tested_at, tz),
    operator: (r.operator ?? "") as string,
    notes: (r.notes ?? "") as string,
    by: (r.updated_by || r.created_by_name || "") as string,
  };
}
type Test = ReturnType<typeof testOut>;
const corrOut = (r: Row) => ({ id: r.id as string, test_id: r.test_id as string, material: r.material as string, qty_kg: Number(r.qty_kg) || 0, note: (r.note ?? "") as string, by: (r.by_name ?? "") as string, at: r.at as string });
const mechOut = (r: Row) => ({ id: r.id as string, heat_no: r.heat_no as string, date: r.date as string, test_ref: (r.test_ref ?? "") as string, tensile_mpa: num(r.tensile_mpa), yield_mpa: num(r.yield_mpa), elongation_pct: num(r.elongation_pct), hardness: num(r.hardness), hardness_unit: (r.hardness_unit ?? "HB") as string, notes: (r.notes ?? "") as string, by: (r.by_name ?? "") as string, at: r.at as string });
const decOut = (r: Row) => ({ id: r.id as string, from_status: r.from_status as Status, to_status: r.to_status as Status, reason: (r.reason ?? "") as string, out_of_spec: Number(r.out_of_spec) || 0, by: (r.by_name ?? "") as string, at: r.at as string });

function heatBase(h: Row) {
  return {
    heat_no: h.heat_no as string,
    date: h.date as string,
    heat_key: h.heat_key as string,
    furnace: (h.furnace ?? "") as string,
    grade: (h.grade ?? "") as string,
    from_melting: Number(h.from_melting) === 1,
    status: (h.status ?? "pending") as Status,
    reason: (h.reason ?? "") as string,
    decided_by: (h.decided_by ?? "") as string,
    decided_at: (h.decided_at || null) as string | null,
    held_by: (h.held_by ?? "") as string,
  };
}

/** A heat with its samples (each checked against the grade), corrections, mechanical tests and decisions. */
function heatFull(h: Row, rows: { tests: Row[]; corrs: Row[]; mechs: Row[]; decs: Row[] }, grade: Grade | null, elements: string[], tz: number) {
  const tests = rows.tests.map((r) => testOut(r, tz)).sort((a, b) => (a.tested_at ?? "").localeCompare(b.tested_at ?? "") || a.test_id.localeCompare(b.test_id));
  const corrs = rows.corrs.map(corrOut);
  const samples = tests.map((t) => ({ ...t, check: checkChemistry(t.chemistry, grade?.spec, elements), corrections: corrs.filter((c) => c.test_id === t.test_id).sort((a, b) => a.at.localeCompare(b.at)) }));
  const latest = latestSample(samples);
  return {
    ...heatBase(h),
    grade_info: grade ? { code: grade.code, family: grade.family, description: grade.description, spec: grade.spec, mech: grade.mech } : null,
    samples,
    latest: latest ? { test_id: latest.test_id, sample_type: latest.sample_type, tested_at: latest.tested_at, ce: latest.ce, temp_c: latest.temp_c, nodularity_pct: latest.nodularity_pct, out: latest.check.out, missing: latest.check.missing } : null,
    mech: rows.mechs.map(mechOut).sort((a, b) => a.at.localeCompare(b.at)).map((m) => ({ ...m, check: checkMech(m, grade?.mech) })),
    decisions: rows.decs.map(decOut).sort((a, b) => a.at.localeCompare(b.at)),
  };
}

// ---- lookups ----
async function findHeat(db: Db, key: string) {
  return ((await db("GET", "heats", `?heat_key=eq.${q(key)}`)) as Row[])[0] ?? null;
}
async function mustHeat(db: Db, b: Row) {
  const key = heatKey(cleanDate(b.date, "Heat date"), cleanCode(b.heat_no, "Heat number"));
  const h = await findHeat(db, key);
  if (!h) throw fail(404, `There is no tested heat ${text(b.heat_no)} on ${text(b.date)}.`);
  return h;
}
async function rowsOfHeat(db: Db, key: string) {
  const f = `?heat_key=eq.${q(key)}`;
  const [tests, corrs, mechs, decs] = await Promise.all([all(db, "tests", f), all(db, "corrections", f), all(db, "mech_tests", f), all(db, "decisions", f)]);
  return { tests, corrs, mechs, decs };
}
async function mustRow(db: Db, table: string, id: unknown, what: string) {
  const r = ((await db("GET", table, `?id=eq.${q(id)}`)) as Row[])[0];
  if (!r) throw fail(404, `That ${what} doesn't exist any more.`);
  return r;
}
const assertOpen = (h: Row) => {
  if (isLocked(h.status)) throw fail(400, `Heat ${h.heat_no} is ${h.status}. A lab manager must put it on hold before its samples can change.`);
};

/** The day's heats from Melting. heats is null when Melting isn't connected. */
async function meltingHeats(date: string): Promise<{ heats: Row[] | null; error: string | null }> {
  try {
    const list = await readModule<Row[]>("HEAT", "heats", { date });
    if (list === null) return { heats: null, error: null };
    return { heats: Array.isArray(list) ? list : [], error: null };
  } catch (e: any) {
    return { heats: [], error: String(e?.message ?? e).slice(0, 300) };
  }
}
const meltingOut = (m: Row) => ({ heat_no: String(m.heat_no ?? ""), date: String(m.date ?? ""), furnace: String(m.furnace ?? ""), grade: (m.grade ?? null) as string | null, status: String(m.status ?? ""), tapped_at: (m.tapped_at ?? null) as string | null, weight_kg: num(m.weight_kg) });

/** The heat a sample is for; made on first use (from Melting when it knows the heat, else typed). */
async function ensureHeat(c: Ctx, b: Row) {
  const date = cleanDate(b.date, "Heat date");
  const heat_no = cleanCode(b.heat_no, "Heat number");
  const key = heatKey(date, heat_no);
  const ex = await findHeat(c.db, key);
  if (ex) return ex;
  const { heats } = await meltingHeats(date);
  const m = heats?.find((h) => codeKey(String(h.heat_no ?? "")) === codeKey(heat_no));
  const chosen = text(b.grade, 40);
  const row: Row = m
    ? { heat_no: String(m.heat_no), furnace: text(m.furnace, 40), grade: text(m.grade, 40) || chosen, from_melting: 1 }
    : { heat_no, furnace: text(b.furnace, 40), grade: chosen, from_melting: 0 };
  const saved = ((await c.db("POST", "heats", "", { ...row, heat_key: key, date, status: "pending", created_at: now(), updated_at: now(), updated_by: c.me.name })) as Row[])[0];
  await c.audit("heats.create", `${row.heat_no} ${date}`, row);
  return saved ?? (await findHeat(c.db, key));
}

async function equipmentList(db: Db) {
  return (await all(db, "equipment"))
    .map((r) => ({ id: r.id as string, code: r.code as string, name: (r.name ?? "") as string, kind: (r.kind ?? "") as string, last_cal: (r.last_cal ?? "") as string, cal_due: (r.cal_due ?? "") as string, status: (r.status ?? "in_use") as string, notes: (r.notes ?? "") as string, updated_by: (r.updated_by ?? "") as string }))
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
}

/** The heat's summary row: latest sample's figures and out-of-spec count. */
function heatSummary(h: Row, tests: Test[], grade: Grade | null, elements: string[]) {
  const latest = latestSample(tests);
  const check = latest ? checkChemistry(latest.chemistry, grade?.spec, elements) : null;
  return {
    ...heatBase(h),
    samples: tests.length,
    tested_at: latest?.tested_at ?? null,
    latest_type: latest?.sample_type ?? null,
    chemistry: latest?.chemistry ?? {},
    ce: latest?.ce ?? null,
    temp_c: latest?.temp_c ?? null,
    nodularity_pct: latest?.nodularity_pct ?? null,
    out: check?.out ?? 0,
    has_spec: !!grade && Object.keys(grade.spec).length > 0,
  };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: heats tested (and Melting's heats not yet tested), with their status. */
  async "day.get"(c, b) {
    c.need("lab.view");
    const { tz } = dayConfig(c.settings);
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const elements = elementsOf(c.settings);
    const [heats, tests, melt, g] = await Promise.all([all(c.db, "heats", `?date=eq.${q(date)}`), all(c.db, "tests", `?date=eq.${q(date)}`), meltingHeats(date), gradesOf(c.db)]);
    const t = tests.map((r) => testOut(r, tz));
    const list = heats.map((h) => heatSummary(h, t.filter((x) => x.heat_key === h.heat_key), g.find(h.grade), elements)).sort(byNo);
    const have = new Set(list.map((h) => codeKey(h.heat_no)));
    const untested = (melt.heats ?? []).map(meltingOut).filter((m) => m.heat_no && !have.has(codeKey(m.heat_no))).sort(byNo);
    const count = (s: Status) => list.filter((h) => h.status === s).length;
    return {
      date,
      today,
      heats: list,
      untested,
      heatsState: { connected: melt.heats !== null, error: melt.error },
      materialsState: g.state,
      elements,
      stats: { tested: list.filter((h) => h.samples > 0).length, samples: t.length, approved: count("approved"), held: count("held"), rejected: count("rejected"), pending: count("pending"), untested: melt.heats === null ? null : untested.length },
    };
  },

  /** What the forms offer: Melting's heats for the day, grades, elements, sample types, reasons and equipment. */
  async options(c, b) {
    c.need("lab.view");
    const date = b.date ? cleanDate(b.date) : todayOf(c.settings);
    const [melt, g, eq] = await Promise.all([meltingHeats(date), gradesOf(c.db), equipmentList(c.db)]);
    return {
      date,
      heats: (melt.heats ?? []).map(meltingOut).filter((h) => h.heat_no),
      heatsState: { connected: melt.heats !== null, error: melt.error },
      grades: g.grades.map((x) => ({ code: x.code, family: x.family, description: x.description })).sort((a, b) => a.code.localeCompare(b.code)),
      materialsState: g.state,
      elements: elementsOf(c.settings),
      sampleTypes: SAMPLE_TYPES,
      holdReasons: parseList(c.settings.hold_reasons),
      additions: parseList(c.settings.additions),
      equipment: eq.filter((e) => e.status !== "retired"),
      ceFormula: c.settings.ce_formula === "steel" ? "steel" : "iron",
      fourEyes: c.settings.four_eyes !== "0",
      today: todayOf(c.settings),
    };
  },

  async "materials.sync"(c) {
    c.need("lab.edit");
    return { state: await syncMaster(c.db, MATERIALS) };
  },

  async "heats.get"(c, b) {
    c.need("lab.view");
    const { tz } = dayConfig(c.settings);
    const h = await mustHeat(c.db, b);
    const [rows, g] = await Promise.all([rowsOfHeat(c.db, h.heat_key), gradesOf(c.db)]);
    return { heat: heatFull(h, rows, g.find(h.grade), elementsOf(c.settings), tz), materialsState: g.state, fourEyes: c.settings.four_eyes !== "0" };
  },

  /** Grade and furnace of a heat (a grade from Melting can be corrected here; the change is logged). */
  async "heats.update"(c, b) {
    c.need("lab.edit");
    const h = await mustHeat(c.db, b);
    assertOpen(h);
    const patch: Row = { grade: text(b.grade, 40) };
    if (Number(h.from_melting) !== 1) patch.furnace = text(b.furnace, 40);
    await c.db("PATCH", "heats", `?id=eq.${q(h.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("heats.update", `${h.heat_no} ${h.date}`, { ...patch, was_grade: h.grade, was_furnace: h.furnace });
    return { ok: true };
  },

  /** Approve, hold, reject, release or change a heat's decision. */
  async "heats.decide"(c, b) {
    c.need("lab.edit");
    const { tz } = dayConfig(c.settings);
    const h = await mustHeat(c.db, b);
    const to = text(b.to, 20);
    const reason = text(b.reason, 500);
    const [rows, g] = await Promise.all([rowsOfHeat(c.db, h.heat_key), gradesOf(c.db, 60_000)]);
    const full = heatFull(h, rows, g.find(h.grade), elementsOf(c.settings), tz);
    const outOfSpec = full.latest?.out ?? 0;
    const err = decisionError({ status: full.status, held_by_uid: h.held_by_uid, samples: full.samples.length, outOfSpec }, to, { uid: c.me.uid, canApprove: c.can("lab.approve"), fourEyes: c.settings.four_eyes !== "0" }, reason);
    if (err) throw fail(400, err);
    const at = now();
    const patch: Row = { status: to, reason, decided_by: c.me.name, decided_by_uid: c.me.uid, decided_at: at, updated_at: at, updated_by: c.me.name };
    if (to === "held") Object.assign(patch, { held_by: c.me.name, held_by_uid: c.me.uid });
    await c.db("PATCH", "heats", `?id=eq.${q(h.id)}`, patch);
    await c.db("POST", "decisions", "", { heat_key: h.heat_key, heat_no: h.heat_no, date: h.date, from_status: full.status, to_status: to, reason, out_of_spec: outOfSpec, by_uid: c.me.uid, by_name: c.me.name, at });
    const action = full.status === "held" && to === "approved" ? "heats.release" : `heats.${to === "approved" ? "approve" : to === "held" ? "hold" : "reject"}`;
    await c.audit(action, `${h.heat_no} ${h.date}`, { from: full.status, to, reason, out_of_spec: outOfSpec, latest_sample: full.latest?.test_id ?? null, held_by: h.held_by || null });
    return { ok: true, status: to };
  },

  /** Record or edit a sample. A new sample of a held heat keeps it held; the decision is separate. */
  async "tests.save"(c, b) {
    c.need("lab.edit");
    const { tz } = dayConfig(c.settings);
    const ex = b.id ? await mustRow(c.db, "tests", b.id, "sample") : null;
    const heat = ex ? await findHeat(c.db, ex.heat_key) : await ensureHeat(c, b);
    if (!heat) throw fail(404, "That heat doesn't exist any more.");
    assertOpen(heat);
    const elements = [...new Set([...elementsOf(c.settings), ...(ex ? Object.keys(json<Chemistry>(ex.chemistry, {})) : [])])];
    const chemistry = cleanChemistry(b.chemistry, elements);
    const sample_type = text(b.sample_type, 10) as SampleType;
    if (!SAMPLE_TYPES.includes(sample_type)) throw fail(400, `Sample type must be one of: ${SAMPLE_TYPES.join(", ")}.`);
    const temp_c = cleanInt(b.temp_c, "Temperature (°C)", LIMITS.tempMin, LIMITS.tempMax, true);
    if (!Object.keys(chemistry).length && temp_c === null) throw fail(400, "Enter the chemistry or the temperature.");
    const nodularity_pct = cleanNum(b.nodularity_pct, "Nodularity (%)", 0, 100, true);
    let tested_at = now();
    if (text(b.tested_at)) {
      const iso = localToIso(text(b.tested_at, 20), tz);
      if (!iso) throw fail(400, "Test time must be a date and time.");
      if (Date.parse(iso) > Date.now() + 5 * 60_000) throw fail(400, "The test time can't be in the future.");
      tested_at = iso;
    } else if (ex?.tested_at) tested_at = ex.tested_at;
    let equipment = text(b.equipment, 40);
    let cal_overdue = 0;
    if (equipment) {
      const e = ((await c.db("GET", "equipment", `?code_key=eq.${q(codeKey(equipment))}`)) as Row[])[0];
      if (!e) throw fail(400, `There is no test equipment ${equipment}. Add it under Equipment first.`);
      equipment = e.code;
      const testDay = isoToLocal(tested_at, tz).slice(0, 10);
      cal_overdue = e.cal_due && isDate(e.cal_due) && e.cal_due < testDay ? 1 : 0;
    }
    const fields = {
      sample_type,
      chemistry: JSON.stringify(chemistry),
      ce: carbonEquivalent(chemistry, c.settings.ce_formula),
      temp_c,
      nodularity_pct,
      microstructure: text(b.microstructure, 500),
      equipment,
      cal_overdue,
      tested_at,
      operator: text(b.operator, 80),
      notes: text(b.notes, 1000),
    };
    const detail = { heat: heat.heat_no, date: heat.date, ...fields, chemistry };
    if (ex) {
      await c.db("PATCH", "tests", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now(), updated_by: c.me.name });
      await c.audit("tests.update", ex.test_id, detail);
      return { test_id: ex.test_id, heat_no: heat.heat_no, date: heat.date, cal_overdue: !!cal_overdue };
    }
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "tests", `?date=eq.${q(heat.date)}`)).map((r) => String(r.test_id));
      const test_id = nextTestId(heat.date, ids);
      try {
        await c.db("POST", "tests", "", { ...fields, test_id, heat_key: heat.heat_key, heat_no: heat.heat_no, date: heat.date, created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
        await c.audit("tests.create", test_id, detail);
        return { test_id, heat_no: heat.heat_no, date: heat.date, cal_overdue: !!cal_overdue };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  async "tests.remove"(c, b) {
    c.need("lab.approve");
    const r = await mustRow(c.db, "tests", b.id, "sample");
    const h = await findHeat(c.db, r.heat_key);
    if (h) assertOpen(h);
    const note = required(b.note, "A reason", 300);
    const corr = await all(c.db, "corrections", `?test_id=eq.${q(r.test_id)}`);
    if (corr.length) throw fail(400, "This sample has corrections logged against it. Remove them first.");
    await c.db("DELETE", "tests", `?id=eq.${q(r.id)}`);
    await c.audit("tests.remove", r.test_id, { note, heat: r.heat_no, date: r.date, chemistry: json(r.chemistry, {}) });
    return { ok: true };
  },

  /** A chemistry correction (alloy addition) logged against a sample. */
  async "corrections.save"(c, b) {
    c.need("lab.edit");
    const t = ((await c.db("GET", "tests", `?test_id=eq.${q(text(b.test_id, 40))}`)) as Row[])[0];
    if (!t) throw fail(404, `There is no sample ${text(b.test_id, 40)}.`);
    const h = await findHeat(c.db, t.heat_key);
    if (h) assertOpen(h);
    const material = required(b.material, "What was added", 60);
    const qty_kg = cleanNum(b.qty_kg, "Quantity (kg)", 0.001, LIMITS.additionKg) as number;
    const note = text(b.note, 300);
    await c.db("POST", "corrections", "", { test_id: t.test_id, heat_key: t.heat_key, date: t.date, material, qty_kg, note, by_uid: c.me.uid, by_name: c.me.name, at: now() });
    await c.audit("corrections.create", t.test_id, { heat: t.heat_no, material, qty_kg, note });
    return { ok: true };
  },

  async "corrections.remove"(c, b) {
    c.need("lab.approve");
    const r = await mustRow(c.db, "corrections", b.id, "correction");
    const h = await findHeat(c.db, r.heat_key);
    if (h) assertOpen(h);
    await c.db("DELETE", "corrections", `?id=eq.${q(r.id)}`);
    await c.audit("corrections.remove", r.test_id, { material: r.material, qty_kg: r.qty_kg });
    return { ok: true };
  },

  /** Mechanical test results of a heat (test bars are often tested after the heat is approved). */
  async "mech.save"(c, b) {
    c.need("lab.edit");
    const h = await mustHeat(c.db, b);
    const m = cleanMech(b);
    if (b.id) {
      const ex = await mustRow(c.db, "mech_tests", b.id, "mechanical test");
      if (ex.heat_key !== h.heat_key) throw fail(400, "That mechanical test belongs to another heat.");
      await c.db("PATCH", "mech_tests", `?id=eq.${q(ex.id)}`, { ...m, by_uid: c.me.uid, by_name: c.me.name });
      await c.audit("mech.update", `${h.heat_no} ${h.date}`, { ...m, was: mechOut(ex) });
      return { ok: true };
    }
    await c.db("POST", "mech_tests", "", { ...m, heat_key: h.heat_key, heat_no: h.heat_no, date: h.date, by_uid: c.me.uid, by_name: c.me.name, at: now() });
    await c.audit("mech.create", `${h.heat_no} ${h.date}`, m);
    return { ok: true };
  },

  async "mech.remove"(c, b) {
    c.need("lab.approve");
    const r = await mustRow(c.db, "mech_tests", b.id, "mechanical test");
    const note = required(b.note, "A reason", 300);
    await c.db("DELETE", "mech_tests", `?id=eq.${q(r.id)}`);
    await c.audit("mech.remove", `${r.heat_no} ${r.date}`, { note, ...mechOut(r) });
    return { ok: true };
  },

  /** Samples over a date range (heat production dates), with filters. */
  async "tests.list"(c, b) {
    c.need("lab.view");
    const { tz } = dayConfig(c.settings);
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const heatF = codeKey(text(b.heat, 40));
    const gradeF = codeKey(text(b.grade, 40));
    const typeF = text(b.sample_type, 10);
    const range = `?date=gte.${q(from)}&date=lte.${q(to)}`;
    const elements = elementsOf(c.settings);
    const [tests, heats, g] = await Promise.all([all(c.db, "tests", range), all(c.db, "heats", range), gradesOf(c.db)]);
    const hm = new Map(heats.map((h) => [h.heat_key, h]));
    const rows = tests
      .map((r) => testOut(r, tz))
      .map((t) => {
        const h = hm.get(t.heat_key);
        const grade = (h?.grade ?? "") as string;
        const check = checkChemistry(t.chemistry, g.find(grade)?.spec, elements);
        return { ...t, furnace: (h?.furnace ?? "") as string, grade, status: (h?.status ?? "pending") as Status, out: check.out, out_els: check.rows.filter((x) => x.state === "low" || x.state === "high").map((x) => x.el) };
      })
      .filter((t) => (!heatF || codeKey(t.heat_no) === heatF) && (!gradeF || codeKey(t.grade) === gradeF) && (!typeF || t.sample_type === typeF))
      .sort((a, b) => (a.date === b.date ? (a.tested_at ?? "").localeCompare(b.tested_at ?? "") : a.date.localeCompare(b.date)));
    return { from, to, rows, elements, materialsState: g.state };
  },

  /** Element trends of one grade: the latest sample of each heat, with per-element statistics. */
  async "trends.get"(c, b) {
    c.need("lab.view");
    const { tz } = dayConfig(c.settings);
    const today = todayOf(c.settings);
    const { from, to } = cleanRange(b.from || addDays(today, -29), b.to, today);
    const range = `?date=gte.${q(from)}&date=lte.${q(to)}`;
    const elements = elementsOf(c.settings);
    const [heats, tests, g] = await Promise.all([all(c.db, "heats", range), all(c.db, "tests", range), gradesOf(c.db)]);
    const gradesSeen = [...new Set(heats.map((h) => String(h.grade ?? "").trim()).filter(Boolean))].sort();
    const grade = text(b.grade, 40) || gradesSeen[0] || "";
    const t = tests.map((r) => testOut(r, tz));
    const points = heats
      .filter((h) => grade && codeKey(h.grade ?? "") === codeKey(grade))
      .map((h) => {
        const latest = latestSample(t.filter((x) => x.heat_key === h.heat_key));
        return latest ? { date: h.date as string, heat_no: h.heat_no as string, status: h.status as Status, test_id: latest.test_id, chemistry: latest.chemistry, ce: latest.ce, temp_c: latest.temp_c, nodularity_pct: latest.nodularity_pct } : null;
      })
      .filter(Boolean) as { date: string; heat_no: string; status: Status; test_id: string; chemistry: Chemistry; ce: number | null; temp_c: number | null; nodularity_pct: number | null }[];
    points.sort((a, b) => (a.date === b.date ? a.heat_no.localeCompare(b.heat_no, undefined, { numeric: true }) : a.date.localeCompare(b.date)));
    const gr = g.find(grade);
    const spec = gr?.spec ?? {};
    const stats = trendStats(points, spec, elements);
    const outHeats = points.filter((p) => checkChemistry(p.chemistry, spec).out > 0).length;
    return { from, to, grade, grades: gradesSeen, spec, has_spec: !!gr, materialsState: g.state, elements, points, stats, heats: points.length, out_heats: outHeats };
  },

  // ---- equipment ----
  async "equipment.list"(c) {
    c.need("lab.view");
    return { equipment: await equipmentList(c.db), today: todayOf(c.settings) };
  },
  async "equipment.save"(c, b) {
    c.need("lab.approve");
    const ex = b.id ? await mustRow(c.db, "equipment", b.id, "equipment") : null;
    const code = ex ? (ex.code as string) : cleanCode(b.code, "Equipment code");
    const d = (v: unknown, label: string) => (text(v) ? cleanDate(v, label) : "");
    const last_cal = d(b.last_cal, "Last calibrated");
    const cal_due = d(b.cal_due, "Calibration due");
    if (last_cal && cal_due && cal_due < last_cal) throw fail(400, "Calibration due can't be before the last calibration.");
    const status = ["in_use", "out_for_calibration", "retired"].includes(String(b.status)) ? String(b.status) : "in_use";
    const row = { name: text(b.name, 80), kind: text(b.kind, 40), last_cal, cal_due, status, notes: text(b.notes, 500), updated_at: now(), updated_by: c.me.name };
    if (ex) {
      await c.db("PATCH", "equipment", `?id=eq.${q(ex.id)}`, row);
      await c.audit("equipment.update", code, row);
      return { ok: true };
    }
    if (((await c.db("GET", "equipment", `?code_key=eq.${q(codeKey(code))}`)) as Row[]).length) throw fail(400, `Equipment ${code} already exists.`);
    await c.db("POST", "equipment", "", { ...row, code, code_key: codeKey(code) });
    await c.audit("equipment.create", code, row);
    return { ok: true };
  },
};

// ---- read API v1: heat results, for Melting, Pouring, Quality, WIP and analytics ----
async function resultsFor(c: SysCtx, heats: Row[]) {
  const { tz } = dayConfig(c.settings);
  if (!heats.length) return [];
  const dates = [...new Set(heats.map((h) => h.date as string))];
  const tests = (await Promise.all(dates.map((d) => all(c.db, "tests", `?date=eq.${q(d)}`)))).flat().map((r) => testOut(r, tz));
  return heats.map((h) => {
    const latest = latestSample(tests.filter((t) => t.heat_key === h.heat_key));
    return {
      heat_no: h.heat_no as string,
      date: h.date as string,
      furnace: (h.furnace ?? "") as string,
      grade: (h.grade ?? "") as string,
      status: (h.status ?? "pending") as Status,
      tested_at: latest?.tested_at ?? null,
      chemistry: latest?.chemistry ?? {},
    };
  });
}
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Every tested heat of a production date (default today), with its status and latest chemistry. */
  async heat_results(c, p) {
    const date = p.get("date") ? cleanDate(p.get("date"), "date") : todayOf(c.settings);
    return (await resultsFor(c, await all(c.db, "heats", `?date=eq.${q(date)}`))).sort(byNo);
  },
  /** One heat (heat_no, and date; without a date the latest heat with that number). null when not tested. */
  async heat_result(c, p) {
    const heatNo = cleanCode(p.get("heat_no"), "heat_no");
    const date = p.get("date") ? cleanDate(p.get("date"), "date") : null;
    // Heat numbers are matched case-insensitively; without a date the latest heat with that number wins.
    const rows = (await all(c.db, "heats", date ? `?date=eq.${q(date)}` : ""))
      .filter((h) => codeKey(h.heat_no) === codeKey(heatNo))
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 1);
    if (!rows.length) return null;
    const [r] = await resultsFor(c, rows);
    return { ...r, reason: (rows[0].reason ?? "") as string, decided_at: (rows[0].decided_at || null) as string | null };
  },
};

async function ec2(c: SysCtx) {
  const { tz } = dayConfig(c.settings);
  const date = todayOf(c.settings);
  const [heats, tests, older, eq] = await Promise.all([
    all(c.db, "heats", `?date=eq.${q(date)}`),
    all(c.db, "tests", `?date=eq.${q(date)}`),
    all(c.db, "heats", `?date=gte.${q(addDays(date, -30))}&date=lt.${q(date)}`),
    equipmentList(c.db),
  ]);
  const t = tests.map((r) => testOut(r, tz));
  const tested = heats.filter((h) => t.some((x) => x.heat_key === h.heat_key));
  const n = (s: string) => heats.filter((h) => h.status === s).length;
  const held = n("held");
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const h of heats.filter((x) => x.status === "held").slice(0, 5)) alerts.push({ text: `Heat ${h.heat_no} is held${h.reason ? `: ${h.reason}` : ""}`, level: "warn" });
  for (const h of heats.filter((x) => x.status === "rejected").slice(0, 5)) alerts.push({ text: `Heat ${h.heat_no} is rejected${h.reason ? `: ${h.reason}` : ""}`, level: "bad" });
  const waiting = older.filter((h) => h.status === "pending" || h.status === "held").length;
  if (waiting) alerts.push({ text: `${waiting} heat(s) from the last 30 days are still pending or held`, level: "warn" });
  const overdue = eq.filter((e) => e.status === "in_use" && e.cal_due && e.cal_due < date);
  for (const e of overdue.slice(0, 5)) alerts.push({ text: `${e.code} calibration was due on ${e.cal_due}`, level: "warn" });
  return {
    asOf: now(),
    kpis: [
      { label: "Heats tested today", value: tested.length },
      { label: "Samples today", value: t.length },
      { label: "Heats approved today", value: n("approved"), tone: "good" as const },
      { label: "Heats held today", value: held, tone: held ? ("warn" as const) : ("good" as const) },
      { label: "Heats rejected today", value: n("rejected"), tone: n("rejected") ? ("bad" as const) : ("good" as const) },
      { label: "Heats waiting for a decision", value: n("pending"), tone: n("pending") ? ("warn" as const) : ("neutral" as const) },
    ],
    alerts: alerts.slice(0, 20),
    facts: { date, heats_tested_today: tested.length, heats_held_today: held },
  };
}

export default serve({
  id: "metallurgy-lab",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["heats", "tests", "corrections", "mech_tests", "decisions", "equipment", "material_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "four_eyes") return v === "0" ? "0" : "1";
    if (key === "ce_formula") return v === "steel" ? "steel" : "iron";
    if (key === "elements") {
      const l = parseElements(v);
      if (!l.length) throw fail(400, "Keep at least one element (symbols like C, Si, Mn).");
      return l.join(", ");
    }
    if (key === "hold_reasons" || key === "additions") {
      const l = parseList(v);
      if (!l.length) throw fail(400, "Keep at least one entry.");
      return l.join(", ");
    }
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

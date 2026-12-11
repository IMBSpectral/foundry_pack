// Quality & NDT (Foundry OS app 14). Accounts, roles, audit, suite sign-in, the read API, EC2 and the local copy of
// approved parts come from the shared kit (functions/_kit).
//
// Optional links (the app works without them; a typed lot is allowed when a link is missing):
// - Shakeout & Recovery (11): RECOVERY_URL, RECOVERY_READ_KEY, RECOVERY_ANON_KEY → casting lots, recovered pieces.
// - Fettling (12): FETTLING_URL, FETTLING_READ_KEY, FETTLING_ANON_KEY → cleaned pieces ("fettling", "lot_cleaned").
// - Heat Treatment (13): TREATMENT_URL, TREATMENT_READ_KEY, TREATMENT_ANON_KEY → heat-treated pieces ("batches").
// - Machining (15): MACHINING_URL, MACHINING_READ_KEY, MACHINING_ANON_KEY → machined pieces ("jobs").
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → part routes ("parts").
// - Finished Goods & Dispatch (17): DISPATCH_URL, DISPATCH_READ_KEY, DISPATCH_ANON_KEY → pieces already moved to FG
//   ("fg_stock"), for accepted_available.taken. Without it taken is 0 in the read API and "unknown" in the app.
import { all, fail, q, readModule, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  addDays,
  cleanCode,
  cleanCounts,
  cleanDate,
  cleanDefectCodes,
  cleanDefects,
  cleanDisposition,
  cleanInt,
  cleanNdt,
  cleanRange,
  cleanStage,
  codeKey,
  countedAccepted,
  countedRejected,
  dayConfig,
  defectCodesOf,
  DISPOSITIONS,
  fgStagesOf,
  inspectedAt,
  isStage,
  latestStage,
  nextInspectionId,
  outputsOf,
  pareto,
  parseList,
  pendingStages,
  PERMS,
  piecesAvailable,
  productionDate,
  rejectionByDefect,
  rejectionByPart,
  releaseBlock,
  ROLES,
  SETTINGS,
  SOURCE_LABEL,
  stageFor,
  stageInput,
  STAGE_LABEL,
  STAGES,
  takenByInspection,
  type DefectLine,
  type InspLike,
  type NdtLine,
  type Source,
  type Stage,
  type StageOutputs,
} from "./_shared/model.ts";
import { backdateOn, historicDate } from "./_shared/historic.ts";

/** Approved parts (with routes) from Product & Engineering. */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", table: "part_refs", refOf: (r) => String(r.part_no ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const parseJson = <T>(s: unknown): T[] => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
};

// ---- links to other apps (short timeouts; "not connected" is never shown as 0) ----
type Link<T> = { data: T | null; connected: boolean; error: string | null };
type LinkState = { connected: boolean; error: string | null };
const configured = (prefix: string) => !!process.env[`${prefix}_URL`] && !!process.env[`${prefix}_READ_KEY`];
async function link<T>(prefix: string, name: string, params: Record<string, string> = {}): Promise<Link<T>> {
  if (!configured(prefix)) return { data: null, connected: false, error: null };
  try {
    const data = await Promise.race([readModule<T>(prefix, name, params), new Promise<never>((_, no) => setTimeout(() => no(new Error(`${prefix} didn't answer in time`)), 6000))]);
    return { data, connected: true, error: null };
  } catch (e: any) {
    return { data: null, connected: true, error: String(e?.message ?? e).slice(0, 300) };
  }
}
// Recovery answers 404 "No casting lot <id>." for a lot it doesn't have.
const NOT_FOUND = /not found|no such|no casting lot|doesn't exist|does not exist|unknown lot|no lot/i;
const st = (l: Link<unknown>): LinkState => ({ connected: l.connected, error: l.error });
/** A list from a link, or null when it isn't connected or didn't answer (unknown, never an empty list). */
const listOf = (l: Link<unknown>): Row[] | null => (l.connected && !l.error ? (Array.isArray(l.data) ? (l.data as Row[]) : []) : null);

// ---- part routes ----
async function partRoutes(db: Db) {
  const { items, state } = await readMaster(db, PARTS);
  const map = new Map<string, Row>();
  for (const p of items) map.set(masterKey(String(p.part_no ?? "")), p);
  return { route: (part: string) => (part ? (map.get(masterKey(part))?.route ?? null) : null), state };
}

// ---- shapes ----
function inspOut(r: Row) {
  const status = r.status === "released" ? "released" : "open";
  return {
    id: r.id as string,
    inspection_id: r.inspection_id as string,
    date: r.date as string,
    lot_id: r.lot_id as string,
    lot_key: r.lot_key as string,
    part_no: (r.part_no ?? "") as string,
    stage: (isStage(r.stage) ? r.stage : "final") as Stage,
    pieces_inspected: Number(r.pieces_inspected) || 0,
    accepted: Number(r.accepted) || 0,
    rejected: Number(r.rejected) || 0,
    rework: Number(r.rework) || 0,
    disposition: (DISPOSITIONS.includes(r.disposition) ? r.disposition : "hold") as (typeof DISPOSITIONS)[number],
    inspector: (r.inspector ?? "") as string,
    defects: parseJson<DefectLine>(r.defects),
    ndt: parseJson<NdtLine>(r.ndt),
    notes: (r.notes ?? "") as string,
    from_link: Number(r.from_link) === 1,
    source_pieces: num(r.source_pieces),
    source_from: (r.source_from || null) as Source | null,
    status: status as "open" | "released",
    released_by: (r.released_by ?? "") as string,
    released_at: (r.released_at || null) as string | null,
    released_date: (r.released_date || null) as string | null,
    release_note: (r.release_note ?? "") as string,
    created_by: (r.created_by ?? "") as string,
    created_by_name: (r.created_by_name ?? "") as string,
    updated_by: (r.updated_by ?? "") as string,
    updated_by_uid: (r.updated_by_uid ?? "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}
type Insp = ReturnType<typeof inspOut>;
const sortInsp = (a: Insp, b: Insp) => (a.date === b.date ? a.inspection_id.localeCompare(b.inspection_id) : a.date.localeCompare(b.date));

async function inspBetween(db: Db, from: string, to: string) {
  return (await all(db, "inspections", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map(inspOut).sort(sortInsp);
}
async function mustInsp(db: Db, id: unknown) {
  const inspection_id = text(id, 40);
  const r = ((await db("GET", "inspections", `?inspection_id=eq.${q(inspection_id)}`)) as Row[])[0];
  if (!r) throw fail(404, `There is no inspection lot ${inspection_id}.`);
  return r;
}
const takenRows = (rows: Row[]): InspLike[] => rows.map((r) => ({ inspection_id: r.inspection_id, lot_key: r.lot_key, stage: r.stage, pieces_inspected: Number(r.pieces_inspected) || 0, rework: Number(r.rework) || 0 }));

// ---- one casting lot: how far it got and how many pieces can be inspected at a stage ----
type LotCheck = {
  lot_id: string;
  lot_key: string;
  found: "linked" | "missing" | "typed";
  part_no: string;
  lot_date: string | null;
  outputs: StageOutputs;
  latest: Source | null;
  default_stage: Stage;
  stage: Stage;
  input: number | null;
  input_from: Source | null;
  inspected: number;
  available: number | null;
  /** Linked apps that didn't answer: the pieces can't be worked out safely. */
  unreachable: string[];
  pending: Source[];
  links: Record<"recovery" | "fettling" | "treatment" | "machining", LinkState>;
};
const NAMES: Record<string, string> = { recovery: "Shakeout & Recovery", fettling: "Fettling", treatment: "Heat Treatment", machining: "Machining" };

async function checkLot(c: { db: Db; settings: Record<string, string> }, lotIdIn: unknown, stageIn: unknown, exceptId?: string): Promise<LotCheck> {
  const lot_id = cleanCode(lotIdIn, "Lot ID", 40);
  const lot_key = codeKey(lot_id);
  const today = todayOf(c.settings);
  const rec = await link<Row>("RECOVERY", "casting_lot", { lot_id });
  const recMissing = rec.connected && (rec.error ? NOT_FOUND.test(rec.error) : !rec.data || !rec.data.lot_id);
  const lot = rec.connected && !rec.error && rec.data?.lot_id ? rec.data : null;
  const lot_date = lot && typeof lot.date === "string" && lot.date <= today ? lot.date : null;
  // Range reads take at most 92 days: from the lot's date (or 91 days back) to today.
  const from = lot_date && lot_date > addDays(today, -91) ? lot_date : addDays(today, -91);
  const [fet, tre, mac, rows, parts] = await Promise.all([
    link<Row>("FETTLING", "lot_cleaned", { lot_id }),
    link<Row[]>("TREATMENT", "batches", { from, to: today }),
    link<Row[]>("MACHINING", "jobs", { from, to: today }),
    all(c.db, "inspections", `?lot_key=eq.${q(lot_key)}`),
    partRoutes(c.db),
  ]);
  const fetMissing = fet.connected && !!fet.error && NOT_FOUND.test(fet.error);
  const fetList = fetMissing ? [] : fet.connected && !fet.error ? (fet.data ? [{ lot_id, cleaned_pieces: fet.data.cleaned_pieces }] : []) : null;
  const outputs = outputsOf(lot_key, lot ? Number(lot.recovered_pieces) || 0 : null, fetList, listOf(tre), listOf(mac));
  const unreachable: string[] = [];
  if (rec.connected && rec.error && !recMissing) unreachable.push("recovery");
  if (fet.connected && fet.error && !fetMissing) unreachable.push("fettling");
  if (tre.connected && tre.error) unreachable.push("treatment");
  if (mac.connected && mac.error) unreachable.push("machining");
  const latest = latestStage(outputs);
  const default_stage = stageFor(latest);
  const stage = stageIn ? cleanStage(stageIn) : default_stage;
  const { pieces: input, from: input_from } = stageInput(stage, outputs);
  const inspected = inspectedAt(takenRows(rows), lot_key, stage, exceptId);
  const part_no = lot ? String(lot.part_no ?? "") : String(rows.find((r) => r.part_no)?.part_no ?? "");
  return {
    lot_id,
    lot_key,
    found: lot ? "linked" : recMissing ? "missing" : "typed",
    part_no,
    lot_date,
    outputs,
    latest,
    default_stage,
    stage,
    input,
    input_from,
    inspected,
    available: piecesAvailable(input, inspected),
    unreachable,
    pending: pendingStages(parts.route(part_no), outputs),
    links: { recovery: st(rec), fettling: { connected: fet.connected, error: fetMissing ? null : fet.error }, treatment: st(tre), machining: st(mac) },
  };
}
/** The apps a stage's pieces depend on (final depends on all of them: the latest stage reached). */
const dependsOn = (stage: Stage): string[] =>
  stage === "after_fettling" ? ["fettling"] : stage === "after_treatment" ? ["treatment"] : stage === "after_machining" ? ["machining"] : ["recovery", "fettling", "treatment", "machining"];

// ---- Dispatch: pieces already moved to FG ----
async function fgTaken(): Promise<{ state: LinkState; taken: Map<string, number> | null }> {
  // include_empty: lots dispatched in full still count as taken.
  const l = await link<Row[]>("DISPATCH", "fg_stock", { include_empty: "1" });
  const rows = listOf(l);
  return { state: st(l), taken: rows ? takenByInspection(rows) : null };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: inspection lots recorded, what was released, and what is waiting for release. */
  async "day.get"(c, b) {
    c.need("quality.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const fg = fgStagesOf(c.settings);
    const [on, releasedOn, open] = await Promise.all([
      all(c.db, "inspections", `?date=eq.${q(date)}`),
      all(c.db, "inspections", `?released_date=eq.${q(date)}`),
      all(c.db, "inspections", `?status=eq.open&date=gte.${q(addDays(today, -91))}`),
    ]);
    const day = on.map(inspOut).sort(sortInsp);
    const rel = releasedOn.map(inspOut).filter((i) => i.status === "released");
    const waiting = open.map(inspOut).sort(sortInsp);
    return {
      date,
      today,
      inspections: day,
      waiting,
      released: rel.sort(sortInsp),
      fgStages: fg,
      stats: {
        inspected: day.reduce((s, i) => s + i.pieces_inspected, 0),
        accepted_released: rel.filter((i) => fg.includes(i.stage)).reduce((s, i) => s + countedAccepted(i), 0),
        rejected_released: rel.reduce((s, i) => s + countedRejected(i), 0),
        waiting: waiting.length,
        holds: day.filter((i) => i.disposition === "hold").length,
      },
    };
  },

  /** The inspection queue: recent casting lots, how far each got, and pieces still to inspect at that stage. */
  async options(c) {
    c.need("quality.view");
    const today = todayOf(c.settings);
    const days = cleanInt(c.settings.lot_days, "Lot days", 1, 92, true) ?? 30;
    const from = addDays(today, -(days - 1));
    const [rec, fet, tre, mac, rows, parts] = await Promise.all([
      link<Row[]>("RECOVERY", "casting_lots", { from, to: today }),
      link<Row[]>("FETTLING", "fettling", { from, to: today }),
      link<Row[]>("TREATMENT", "batches", { from, to: today }),
      link<Row[]>("MACHINING", "jobs", { from, to: today }),
      all(c.db, "inspections", `?date=gte.${q(from)}`),
      partRoutes(c.db),
    ]);
    const lots = listOf(rec);
    const fetL = listOf(fet);
    const treL = listOf(tre);
    const macL = listOf(mac);
    const taken = takenRows(rows);
    const queue = (lots ?? [])
      .filter((l) => l.lot_id)
      .map((l) => {
        const lot_key = codeKey(String(l.lot_id));
        const outputs = outputsOf(lot_key, Number(l.recovered_pieces) || 0, fetL, treL, macL);
        const latest = latestStage(outputs);
        const stage = stageFor(latest);
        const { pieces: input, from: input_from } = stageInput(stage, outputs);
        const inspected = inspectedAt(taken, lot_key, stage);
        const part_no = String(l.part_no ?? "");
        return { lot_id: String(l.lot_id), date: String(l.date ?? ""), part_no, heat_no: String(l.heat_no ?? ""), outputs, latest, stage, input, input_from, inspected, available: piecesAvailable(input, inspected), pending: pendingStages(parts.route(part_no), outputs) };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.lot_id.localeCompare(b.lot_id, undefined, { numeric: true }));
    return {
      today,
      from,
      queue,
      defectCodes: defectCodesOf(c.settings),
      links: { recovery: st(rec), fettling: st(fet), treatment: st(tre), machining: st(mac) },
      parts: parts.state,
      requireLotLink: c.settings.require_lot_link === "1",
    };
  },

  /** One lot at one stage (the form calls this when the lot or stage changes). */
  async "lots.check"(c, b) {
    c.need("quality.view");
    return { lot: await checkLot(c, b.lot_id, b.stage || undefined, text(b.inspection_id, 40) || undefined) };
  },

  async "parts.sync"(c) {
    c.need("quality.edit");
    return { state: await syncMaster(c.db, PARTS) };
  },

  async "inspections.get"(c, b) {
    c.need("quality.view");
    const i = inspOut(await mustInsp(c.db, b.inspection_id));
    const fg = fgStagesOf(c.settings);
    const eligible = fg.includes(i.stage) && countedAccepted(i) > 0;
    const d = eligible ? await fgTaken() : null;
    return {
      inspection: i,
      fg: eligible ? { eligible: true, dispatch: d!.state, taken: d!.taken ? (d!.taken.get(codeKey(i.inspection_id)) ?? 0) : null } : { eligible: false, dispatch: null, taken: null },
      releaseBlock: c.can("quality.approve") ? releaseBlock(i, c.me.uid, c.settings.four_eyes === "1") : "Your role can't release inspection lots.",
    };
  },

  /** Record a new inspection lot, or change an open one. */
  async "inspections.save"(c, b) {
    c.need("quality.edit");
    const ex = b.inspection_id ? await mustInsp(c.db, b.inspection_id) : null;
    if (ex && ex.status === "released") throw fail(400, `${ex.inspection_id} is released. A manager must reopen it before it can be changed.`);
    const counts = cleanCounts(b);
    const disposition = cleanDisposition(b.disposition, counts);
    const prev = ex ? inspOut(ex) : null;
    const defects = cleanDefects(b.defects, defectCodesOf(c.settings), counts.pieces_inspected, prev?.defects.map((d) => d.code) ?? []);
    const ndt = cleanNdt(b.ndt);
    const inspector = text(b.inspector, 80) || c.me.name;
    const notes = text(b.notes, 1000);
    const lotIn = ex ? ex.lot_id : b.lot_id;
    const stage = cleanStage(ex && !b.stage ? ex.stage : b.stage);
    const chk = await checkLot(c, lotIn, stage, ex?.inspection_id);
    let lot = { lot_id: chk.lot_id, lot_key: chk.lot_key, part_no: chk.part_no, from_link: 1, source_pieces: chk.input as number | null, source_from: chk.input_from as string | null };
    if (chk.found === "linked") {
      const down = chk.unreachable.filter((u) => dependsOn(stage).includes(u));
      if (down.length) throw fail(400, `${down.map((u) => NAMES[u]).join(" and ")} couldn't be reached, so the pieces available can't be worked out. Try again.`);
      if (chk.available !== null && counts.pieces_inspected > chk.available)
        throw fail(400, `Lot ${chk.lot_id} has ${chk.available} piece(s) left to inspect ${STAGE_LABEL[stage].toLowerCase()} (${chk.input} ${chk.input_from ? SOURCE_LABEL[chk.input_from] : ""}, ${chk.inspected} already inspected). You entered ${counts.pieces_inspected}.`);
    } else {
      if (c.settings.require_lot_link === "1" && !(ex && Number(ex.from_link) === 0))
        throw fail(400, chk.found === "missing" ? `${chk.lot_id} isn't a casting lot in Shakeout & Recovery.` : "Shakeout & Recovery isn't connected (or couldn't be reached), and Settings say lots must come from it.");
      const part_no = text(b.part_no, 60) || prev?.part_no || "";
      if (!part_no) throw fail(400, `Lot ${chk.lot_id} isn't in Shakeout & Recovery, so type its part number.`);
      lot = { ...lot, part_no: cleanCode(part_no, "Part number"), from_link: 0, source_pieces: null, source_from: null };
    }
    const fields = {
      ...lot,
      part_key: codeKey(lot.part_no),
      stage,
      ...counts,
      disposition,
      inspector,
      defects: JSON.stringify(defects),
      ndt: JSON.stringify(ndt),
      notes,
    };
    const detail = { lot: lot.lot_id, part: lot.part_no, stage, ...counts, disposition, defects, ndt: ndt.map((n) => `${n.method}:${n.result}`), typed: !lot.from_link };
    if (ex) {
      await c.db("PATCH", "inspections", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now(), updated_by: c.me.name, updated_by_uid: c.me.uid });
      await c.audit("inspections.update", ex.inspection_id, detail);
      return { inspection_id: ex.inspection_id };
    }
    const date = b.date ? cleanDate(b.date, "Inspection date") : todayOf(c.settings);
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "inspections", `?date=eq.${q(date)}`)).map((r) => String(r.inspection_id));
      const inspection_id = nextInspectionId(date, ids);
      try {
        await c.db("POST", "inspections", "", { ...fields, inspection_id, date, status: "open", created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name, updated_by_uid: c.me.uid });
        await c.audit("inspections.create", inspection_id, detail);
        return { inspection_id };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  /** Release (approve) the disposition. With four-eyes on, not by the person who recorded or last changed it. */
  async "inspections.release"(c, b) {
    c.need("quality.approve");
    const r = await mustInsp(c.db, b.inspection_id);
    const i = inspOut(r);
    const block = releaseBlock(i, c.me.uid, c.settings.four_eyes === "1");
    if (block) throw fail(400, block);
    const note = text(b.note, 500);
    const { tz, startHour } = dayConfig(c.settings);
    const today = productionDate(Date.now(), tz, startHour);
    // Historic entry (go-live migration): an Admin may release on an earlier date, never before the inspection.
    const { date: released_date, backdated } = historicDate(b.released_date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Release date", notBefore: i.date, notBeforeLabel: "the inspection" });
    await c.db("PATCH", "inspections", `?id=eq.${q(r.id)}`, { status: "released", released_by: c.me.name, released_by_uid: c.me.uid, released_at: now(), released_date, release_note: note });
    await c.audit("inspections.release", i.inspection_id, { disposition: i.disposition, accepted: i.accepted, rejected: i.rejected, rework: i.rework, note, released_date, ...(backdated ? { backdated: true, entered_on: today } : {}) });
    return { ok: true };
  },

  /** Take a released lot back to open. Not when Dispatch has already moved its accepted pieces to FG. */
  async "inspections.reopen"(c, b) {
    c.need("quality.approve");
    const r = await mustInsp(c.db, b.inspection_id);
    if (r.status !== "released") return { ok: true };
    const note = text(b.note, 300);
    if (!note) throw fail(400, "A reason is required.");
    const d = await fgTaken();
    if (d.state.connected && !d.taken) throw fail(400, "Finished Goods & Dispatch couldn't be reached, so it isn't known whether these pieces were moved to FG. Try again.");
    const t = d.taken?.get(codeKey(r.inspection_id)) ?? 0;
    if (t > 0) throw fail(400, `${t} accepted piece(s) of ${r.inspection_id} are already in finished goods. Reverse that in Finished Goods & Dispatch first.`);
    await c.db("PATCH", "inspections", `?id=eq.${q(r.id)}`, { status: "open", released_by: null, released_by_uid: null, released_at: null, released_date: null, release_note: null, updated_at: now() });
    await c.audit("inspections.reopen", r.inspection_id, { note, was_released_by: r.released_by, was_released_at: r.released_at });
    return { ok: true };
  },

  /** Delete an open inspection lot (recorded by mistake). */
  async "inspections.remove"(c, b) {
    c.need("quality.approve");
    const r = await mustInsp(c.db, b.inspection_id);
    if (r.status === "released") throw fail(400, `${r.inspection_id} is released. Reopen it first.`);
    const note = text(b.note, 300);
    if (!note) throw fail(400, "A reason is required.");
    await c.db("DELETE", "inspections", `?id=eq.${q(r.id)}`);
    await c.audit("inspections.remove", r.inspection_id, { note, lot: r.lot_id, stage: r.stage, pieces_inspected: r.pieces_inspected, accepted: r.accepted, rejected: r.rejected, rework: r.rework, disposition: r.disposition });
    return { ok: true };
  },

  /** Inspection lots over a date range, with filters. */
  async "records.list"(c, b) {
    c.need("quality.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const stage = isStage(b.stage) ? b.stage : "";
    const disposition = text(b.disposition, 20);
    const status = text(b.status, 20);
    const part = codeKey(text(b.part, 60));
    const lot = codeKey(text(b.lot, 40));
    const rows = (await inspBetween(c.db, from, to)).filter(
      (r) => (!stage || r.stage === stage) && (!disposition || r.disposition === disposition) && (!status || r.status === status) && (!part || codeKey(r.part_no) === part) && (!lot || r.lot_key === lot),
    );
    return { from, to, rows, defectCodes: defectCodesOf(c.settings) };
  },

  /** Defect Pareto and rejection % by part and by defect over a date range (released lots unless asked). */
  async "analytics.get"(c, b) {
    c.need("quality.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const stage = isStage(b.stage) ? b.stage : "";
    const withOpen = b.include_open === true || b.include_open === "1";
    const rows = (await inspBetween(c.db, from, to)).filter((r) => (!stage || r.stage === stage) && (withOpen || (r.status === "released" && r.disposition !== "hold")));
    const totals = rows.reduce((t, r) => ({ inspected: t.inspected + r.pieces_inspected, accepted: t.accepted + r.accepted, rejected: t.rejected + r.rejected, rework: t.rework + r.rework }), { inspected: 0, accepted: 0, rejected: 0, rework: 0 });
    return { from, to, stage, includeOpen: withOpen, lots: rows.length, totals, pareto: pareto(rows), byPart: rejectionByPart(rows), byDefect: rejectionByDefect(rows), defectCodes: defectCodesOf(c.settings) };
  },
};

// ---- read API v1 ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Released inspection lots recorded between from and to (production dates; default today). */
  async inspection_lots(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings));
    return (await inspBetween(c.db, from, to))
      .filter((i) => i.status === "released")
      .map((i) => ({ inspection_id: i.inspection_id, date: i.date, lot_id: i.lot_id, part_no: i.part_no, stage: i.stage, pieces_inspected: i.pieces_inspected, accepted: i.accepted, rejected: i.rejected, rework: i.rework, disposition: i.disposition }));
  },
  /**
   * Released accepted pieces that can go to Finished Goods (stages in Settings → fg_stages; hold is left out), for
   * the last 366 days. taken = pieces already moved to FG, from Dispatch's fg_stock; 0 when Dispatch isn't linked.
   * Lots whose accepted pieces are all taken are left out.
   */
  async accepted_available(c) {
    const today = todayOf(c.settings);
    const fg = fgStagesOf(c.settings);
    const rows = (await all(c.db, "inspections", `?status=eq.released&date=gte.${q(addDays(today, -365))}`)).map(inspOut).filter((i) => fg.includes(i.stage) && countedAccepted(i) > 0);
    const d = await fgTaken();
    if (d.state.connected && !d.taken) throw fail(503, `Finished Goods & Dispatch couldn't be reached (${d.state.error}), so the pieces already taken aren't known. Try again.`);
    return rows
      .map((i) => ({ inspection_id: i.inspection_id, lot_id: i.lot_id, part_no: i.part_no, accepted: countedAccepted(i), taken: d.taken?.get(codeKey(i.inspection_id)) ?? 0, released_date: i.released_date ?? null }))
      .filter((r) => r.accepted > r.taken)
      .sort((a, b) => a.inspection_id.localeCompare(b.inspection_id));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const fg = fgStagesOf(c.settings);
  const [relRows, openRows] = await Promise.all([all(c.db, "inspections", `?released_date=eq.${q(date)}`), all(c.db, "inspections", `?status=eq.open&date=gte.${q(addDays(date, -91))}`)]);
  const rel = relRows.map(inspOut).filter((i) => i.status === "released");
  const accepted = rel.filter((i) => fg.includes(i.stage)).reduce((s, i) => s + countedAccepted(i), 0);
  const rejected = rel.reduce((s, i) => s + countedRejected(i), 0);
  const inspected = rel.reduce((s, i) => s + i.pieces_inspected, 0);
  const open = openRows.map(inspOut);
  const holds = open.filter((i) => i.disposition === "hold").length + rel.filter((i) => i.disposition === "hold").length;
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  const old = open.filter((i) => i.date < addDays(date, -1)).sort(sortInsp);
  for (const i of old.slice(0, 5)) alerts.push({ text: `Inspection lot ${i.inspection_id} (${i.lot_id}) from ${i.date} isn't released yet`, level: "warn" });
  if (old.length > 5) alerts.push({ text: `${old.length - 5} more inspection lot(s) from earlier days aren't released`, level: "warn" });
  if (holds) alerts.push({ text: `${holds} inspection lot(s) on hold`, level: "warn" });
  const rate = inspected ? Math.round((rejected / inspected) * 1000) / 10 : 0;
  return {
    asOf: now(),
    kpis: [
      { label: "Accepted pieces released today", value: accepted, hint: `stages: ${fg.map((s) => STAGE_LABEL[s]).join(", ")}` },
      { label: "Rejected pieces released today", value: rejected, tone: rejected ? ("warn" as const) : ("good" as const) },
      { label: "Rejection % today", value: rate, unit: "%", tone: rate > 5 ? ("bad" as const) : rate > 2 ? ("warn" as const) : ("good" as const) },
      { label: "Waiting for release", value: open.length, tone: open.length ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
    facts: { date, accepted_pieces_today: accepted, rejected_pieces_today: rejected },
  };
}

export default serve({
  id: "quality",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["inspections", "part_refs"],
  setting(key, value) {
    const v = typeof value === "string" ? value.trim() : value;
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "lot_days") return String(cleanInt(v, "Days of casting lots to look at", 1, 92));
    if (key === "four_eyes" || key === "require_lot_link" || key === "allow_backdate") return v === "1" ? "1" : "0";
    if (key === "fg_stages") {
      const l = parseList(String(v ?? ""));
      const bad = l.filter((s) => !isStage(s));
      if (bad.length) throw fail(400, `Unknown stage: ${bad.join(", ")}. Use ${STAGES.join(", ")}.`);
      if (!l.length) throw fail(400, "Pick at least one stage whose accepted pieces can go to Finished Goods.");
      return l.join(", ");
    }
    if (key === "defect_codes") return JSON.stringify(cleanDefectCodes(v));
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});


// Machining & Outsourcing (Foundry OS app 15). Accounts, roles, audit, suite sign-in, the read API, EC2 and the
// local copy of part routes come from the shared kit (functions/_kit).
//
// Optional links (the app works without them; a lot can then be typed):
// - Shakeout & Recovery (11): RECOVERY_URL, RECOVERY_READ_KEY, RECOVERY_ANON_KEY → read "casting_lot".
// - Fettling (12): FETTLING_URL, FETTLING_READ_KEY, FETTLING_ANON_KEY → read "lot_cleaned".
// - Heat Treatment (13): TREATMENT_URL, TREATMENT_READ_KEY, TREATMENT_ANON_KEY → read "batches".
// - Quality (14): QUALITY_URL, QUALITY_READ_KEY, QUALITY_ANON_KEY → read "inspection_lots".
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → read "parts" (route).
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  acceptedOf,
  addDays,
  BASIS_LABEL,
  checkAvailable,
  checkJob,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanMoney,
  codeKey,
  dayConfig,
  daysBetween,
  isOverdue,
  jobLoss,
  LIMITS,
  lotDate,
  lotOutput,
  MODES,
  needsMachining,
  nextJobId,
  optDate,
  parseList,
  PERMS,
  productionDate,
  ROLES,
  SETTINGS,
  STATUSES,
  treatedOf,
  vendorStats,
  windows,
  type Basis,
  type JobState,
  type Mode,
  type Status,
} from "./_shared/model.ts";

/** Approved parts (with their routes) from Product & Engineering. */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", table: "part_refs", refOf: (r) => String(r.part_no ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

// ---- shapes ----
function jobOut(r: Row, today?: string) {
  const j = {
    id: r.id as string,
    job_id: r.job_id as string,
    date: r.date as string,
    lot_id: r.lot_id as string,
    part_no: r.part_no as string,
    heat_no: (r.heat_no ?? "") as string,
    from_lot: Number(r.from_lot) === 1,
    checked: Number(r.checked) === 1,
    basis: (r.basis || null) as Basis | null,
    mode: r.mode as Mode,
    machine: (r.machine ?? "") as string,
    operation: (r.operation ?? "") as string,
    operator: (r.operator ?? "") as string,
    vendor: (r.vendor ?? "") as string,
    challan_no: (r.challan_no ?? "") as string,
    sent_date: (r.sent_date || null) as string | null,
    expected_date: (r.expected_date || null) as string | null,
    received_date: (r.received_date || null) as string | null,
    pieces_in: Number(r.pieces_in) || 0,
    pieces_received: n(r.pieces_received),
    machined_ok: n(r.machined_ok),
    rejected: n(r.rejected),
    reject_reason: (r.reject_reason ?? "") as string,
    rate: n(r.rate),
    done_date: (r.done_date || null) as string | null,
    status: r.status as Status,
    notes: (r.notes ?? "") as string,
    by: (r.updated_by || r.created_by_name || "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
  };
  return { ...j, ...jobLoss(j), overdue: today ? isOverdue(j, today) : false, cost: j.rate !== null ? Math.round(j.rate * j.pieces_in * 100) / 100 : null };
}
type Job = ReturnType<typeof jobOut>;
const stateOf = (j: Job): JobState => ({ ...j });

// ---- lookups ----
async function mustJob(db: Db, jobId: unknown) {
  const r = ((await db("GET", "jobs", `?job_id=eq.${q(text(jobId, 40))}`)) as Row[])[0];
  if (!r) throw fail(404, "That machining job doesn't exist.");
  return r;
}
const jobsOfLot = (db: Db, key: string) => all(db, "jobs", `?lot_key=eq.${q(key)}`);
const activeJobs = async (db: Db) => (await Promise.all(["open", "sent", "received"].map((s) => all(db, "jobs", `?status=eq.${s}`)))).flat();

type SourceState = { connected: boolean; error: string | null };
/** One link read: null data when the link isn't set up; an error message when it couldn't be reached. */
async function link<T>(prefix: string, name: string, params: Record<string, string> = {}): Promise<{ data: T | null; state: SourceState }> {
  try {
    const d = await readModule<T>(prefix, name, params);
    return { data: d, state: { connected: d !== null, error: null } };
  } catch (e: any) {
    return { data: null, state: { connected: true, error: String(e?.message ?? e).slice(0, 300) } };
  }
}
/** A range read split into ≤92-day windows (up to a year). */
async function linkRange(prefix: string, name: string, from: string, to: string) {
  const out: Row[] = [];
  let state: SourceState = { connected: false, error: null };
  for (const w of windows(from, to)) {
    const r = await link<Row[]>(prefix, name, w);
    state = r.state;
    if (r.state.error || r.data === null) return { data: null as Row[] | null, state };
    if (Array.isArray(r.data)) out.push(...r.data);
  }
  return { data: out, state };
}
const notFound = (e: string | null) => !!e && /not found|no lot|doesn.t exist|unknown lot|404/i.test(e);

/** Part routes from Product & Engineering: part key → needs machining (true/false), or no entry when unknown. */
async function partRoutes(db: Db) {
  const { items, state } = await readMaster(db, PARTS);
  const map = new Map<string, boolean>();
  for (const p of items) {
    const need = needsMachining(p.route);
    if (need !== null) map.set(masterKey(String(p.part_no ?? "")), need);
  }
  return { items, state, map };
}

/** Everything known about a lot: its part and heat, each stage's output, and the pieces left for machining. */
async function lotInfo(db: Db, lotIdIn: unknown, today: string, exceptJobId?: string) {
  const lot_id = cleanCode(lotIdIn, "Lot ID", 40);
  const key = codeKey(lot_id);
  const rec = await link<Row>("RECOVERY", "casting_lot", { lot_id });
  const recNotFound = notFound(rec.state.error);
  const lot = rec.data && typeof rec.data === "object" && rec.data.lot_id ? rec.data : null;
  const start = (lot?.date as string) || lotDate(lot_id) || addDays(today, -91);
  const from = start > today ? today : start;
  const [fet, trt, qa, jobs] = await Promise.all([
    link<Row>("FETTLING", "lot_cleaned", { lot_id }),
    linkRange("TREATMENT", "batches", from, today),
    linkRange("QUALITY", "inspection_lots", from, today),
    jobsOfLot(db, key),
  ]);
  const fetNotFound = notFound(fet.state.error);
  const cleanedRaw = fet.data && typeof fet.data === "object" ? fet.data : null;
  // A lot Fettling hasn't touched comes back as 0 / 0: that's "no record", not "0 cleaned".
  const cleaned = cleanedRaw && (Number(cleanedRaw.cleaned_pieces) || Number(cleanedRaw.rejected_pieces)) ? Number(cleanedRaw.cleaned_pieces) || 0 : null;
  const treated = trt.data ? treatedOf(lot_id, trt.data as never) : null;
  const accepted = qa.data ? acceptedOf(lot_id, qa.data as never) : null;
  const recovered = lot ? Number(lot.recovered_pieces) || 0 : null;
  const output = lotOutput({ recovered, cleaned, treated, accepted });
  const others = jobs.filter((j) => j.job_id !== exceptJobId);
  const in_other_jobs = others.reduce((s, j) => s + (Number(j.pieces_in) || 0), 0);
  const sources = {
    recovery: { ...rec.state, error: recNotFound ? null : rec.state.error, value: recovered },
    fettling: { ...fet.state, error: fetNotFound ? null : fet.state.error, value: cleaned },
    treatment: { ...trt.state, value: treated },
    quality: { ...qa.state, value: accepted },
  };
  const errors = Object.entries(sources)
    .filter(([, s]) => s.error)
    .map(([k, s]) => `${k}: ${s.error}`);
  const part_no = lot ? String(lot.part_no ?? "") : "";
  return {
    lot_id: lot ? String(lot.lot_id) : lot_id,
    lot_key: key,
    found: !!lot,
    date: (lot?.date as string) ?? lotDate(lot_id),
    part_no,
    heat_no: lot ? String(lot.heat_no ?? "") : "",
    pour_id: lot ? String(lot.pour_id ?? "") : "",
    lot_status: lot ? String(lot.status ?? "") : "",
    sources,
    errors,
    output,
    output_label: output ? BASIS_LABEL[output.basis] : null,
    in_other_jobs,
    other_jobs: others.map((j) => ({ job_id: j.job_id as string, pieces_in: Number(j.pieces_in) || 0, status: j.status as string })),
    available: output ? Math.max(0, output.pieces - in_other_jobs) : null,
  };
}

/** Check the pieces going into a job against the lot. Returns what to store about the lot. */
async function checkLot(c: Ctx, lotIdIn: unknown, partIn: unknown, piecesIn: number, exceptJobId?: string) {
  const info = await lotInfo(c.db, lotIdIn, todayOf(c.settings), exceptJobId);
  if (info.errors.length) throw fail(503, `The pieces available couldn't be checked just now (${info.errors.join("; ")}). Try again in a minute.`);
  if (!info.found && c.settings.require_lot_link === "1")
    throw fail(400, info.sources.recovery.connected ? `${info.lot_id} isn't a casting lot in Shakeout & Recovery.` : "Shakeout & Recovery isn't connected, and Settings say lots must come from it.");
  const part_no = info.found && info.part_no ? info.part_no : cleanCode(partIn, "Part number");
  if (info.output) checkAvailable(piecesIn, info.output.pieces, info.in_other_jobs);
  return { info, part_no, checked: info.output ? 1 : 0, basis: info.output?.basis ?? null };
}

const vendorsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.vendors);
const machinesOf = (c: { settings: Record<string, string> }) => parseList(c.settings.machines);
const operationsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.operations);
const reasonsOf = (c: { settings: Record<string, string> }) => parseList(c.settings.reject_reasons);
const inList = (v: string, list: string[], label: string, keep?: string) => {
  if (v && list.length && !list.includes(v) && v !== keep) throw fail(400, `${label} must be one of: ${list.join(", ")}.`);
  return v;
};

function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}
async function jobsBetween(db: Db, from: string, to: string, today?: string) {
  return (await all(db, "jobs", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map((r) => jobOut(r, today)).sort((a, b) => a.job_id.localeCompare(b.job_id));
}

/** The in-house / outsourced fields of a job from the form, checked against Settings' lists. */
function workFields(c: Ctx, b: Row, mode: Mode, ex?: Row) {
  if (mode === "inhouse")
    return {
      machine: inList(required(b.machine, "Machine", 40), machinesOf(c), "Machine", ex?.machine),
      operation: inList(required(b.operation, "Operation", 60), operationsOf(c), "Operation", ex?.operation),
      operator: text(b.operator, 80),
      vendor: "",
    };
  return { machine: "", operation: text(b.operation, 60), operator: "", vendor: inList(required(b.vendor, "Vendor", 80), vendorsOf(c), "Vendor", ex?.vendor) };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** Today: machined and rejected pieces, open work, pieces at vendors, overdue returns and vendor turnaround. */
  async overview(c) {
    c.need("machining.view");
    const today = todayOf(c.settings);
    const [active, doneToday, recent, routes] = await Promise.all([
      activeJobs(c.db),
      all(c.db, "jobs", `?done_date=eq.${q(today)}`),
      all(c.db, "jobs", `?date=gte.${q(addDays(today, -179))}`),
      partRoutes(c.db),
    ]);
    const open = active.map((r) => jobOut(r, today)).sort((a, b) => a.job_id.localeCompare(b.job_id));
    const done = doneToday.map((r) => jobOut(r, today));
    const overdue = open.filter((j) => j.overdue).sort((a, b) => String(a.expected_date).localeCompare(String(b.expected_date)));
    const machinedToday = done.reduce((s, j) => s + (j.machined_ok ?? 0), 0);
    const rejectedToday = done.reduce((s, j) => s + (j.rejected ?? 0), 0);
    const partsNeeding = routes.items
      .filter((p) => needsMachining(p.route) === true)
      .map((p) => ({ part_no: String(p.part_no), description: String(p.description ?? "") }))
      .sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true }));
    return {
      today,
      stats: {
        machined_today: machinedToday,
        rejected_today: rejectedToday,
        jobs_done_today: done.length,
        open_inhouse: open.filter((j) => j.mode === "inhouse").length,
        pieces_inhouse: open.filter((j) => j.mode === "inhouse").reduce((s, j) => s + j.pieces_in, 0),
        at_vendor_jobs: open.filter((j) => j.status === "sent").length,
        pieces_at_vendor: open.filter((j) => j.status === "sent").reduce((s, j) => s + j.pieces_in, 0),
        overdue: overdue.length,
        to_finish: open.filter((j) => j.status === "received").length,
      },
      open,
      done,
      overdue,
      vendors: vendorStats(recent.map((r) => jobOut(r, today)), today),
      partsNeeding,
      partsState: routes.state,
    };
  },

  /** What the forms offer: vendors, machines, operations, reject reasons, part routes. */
  async options(c) {
    c.need("machining.view");
    const routes = await partRoutes(c.db);
    return {
      today: todayOf(c.settings),
      vendors: vendorsOf(c),
      machines: machinesOf(c),
      operations: operationsOf(c),
      reasons: reasonsOf(c),
      turnaround: Number(c.settings.default_turnaround_days) || 7,
      requireLotLink: c.settings.require_lot_link === "1",
      partsState: routes.state,
      parts: routes.items.map((p) => ({ part_no: String(p.part_no ?? ""), description: String(p.description ?? ""), needs_machining: needsMachining(p.route) })).filter((p) => p.part_no),
      links: {
        recovery: !!process.env.RECOVERY_URL,
        fettling: !!process.env.FETTLING_URL,
        treatment: !!process.env.TREATMENT_URL,
        quality: !!process.env.QUALITY_URL,
      },
    };
  },

  async "parts.sync"(c) {
    c.need("machining.edit");
    return { state: await syncMaster(c.db, PARTS) };
  },

  /** A lot's part, heat, each stage's output and the pieces still available for machining. */
  async "lots.check"(c, b) {
    c.need("machining.view");
    const info = await lotInfo(c.db, b.lot_id, todayOf(c.settings), text(b.job_id, 40) || undefined);
    const routes = await partRoutes(c.db);
    const part = info.part_no || text(b.part_no, 60);
    return { ...info, needs_machining: part ? (routes.map.get(masterKey(part)) ?? null) : null, partsConnected: routes.state.connected };
  },

  async "jobs.get"(c, b) {
    c.need("machining.view");
    const today = todayOf(c.settings);
    const r = await mustJob(c.db, b.job_id);
    const job = jobOut(r, today);
    const siblings = (await jobsOfLot(c.db, r.lot_key)).filter((x) => x.job_id !== r.job_id).map((x) => jobOut(x, today));
    const routes = await partRoutes(c.db);
    return { job, siblings, needs_machining: routes.map.get(masterKey(job.part_no)) ?? null };
  },

  /** A new job: a lot, the pieces in, and in-house (machine, operation) or outsourced (vendor). */
  async "jobs.create"(c, b) {
    c.need("machining.edit");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date, "Job date") : today;
    if (date > today) throw fail(400, "The job date can't be in the future.");
    if (!(MODES as readonly string[]).includes(String(b.mode))) throw fail(400, "Pick in-house or outsourced.");
    const mode = b.mode as Mode;
    const pieces_in = cleanInt(b.pieces_in, "Pieces in", 1, LIMITS.pieces) as number;
    const work = workFields(c, b, mode);
    const lot = await checkLot(c, b.lot_id, b.part_no, pieces_in);
    const fields = {
      date,
      lot_id: lot.info.lot_id,
      lot_key: lot.info.lot_key,
      part_no: lot.part_no,
      part_key: codeKey(lot.part_no),
      heat_no: lot.info.heat_no,
      from_lot: lot.info.found ? 1 : 0,
      checked: lot.checked,
      basis: lot.basis,
      mode,
      ...work,
      pieces_in,
      rate: cleanMoney(b.rate, "Rate per piece"),
      notes: text(b.notes, 1000),
      status: "open",
    };
    checkJob({ ...fields, status: "open", pieces_received: null, machined_ok: null, rejected: null, sent_date: null, expected_date: null, received_date: null, challan_no: "" } as JobState);
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "jobs", `?date=eq.${q(date)}`)).map((r) => String(r.job_id));
      const job_id = nextJobId(date, ids);
      try {
        await c.db("POST", "jobs", "", { ...fields, job_id, created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
        await c.audit("jobs.create", job_id, { lot: fields.lot_id, part: fields.part_no, mode, pieces_in, machine: work.machine, vendor: work.vendor, available: lot.info.available, basis: lot.basis });
        return { job_id };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  /** Change an open job: pieces in (checked again), machine / vendor, operator, rate, notes. */
  async "jobs.update"(c, b) {
    c.need("machining.edit");
    const ex = await mustJob(c.db, b.job_id);
    if (ex.status !== "open") throw fail(400, "Only an open job can be changed. Reopen it first.");
    const mode = (MODES as readonly string[]).includes(String(b.mode)) ? (b.mode as Mode) : (ex.mode as Mode);
    const pieces_in = cleanInt(b.pieces_in, "Pieces in", 1, LIMITS.pieces) as number;
    const work = workFields(c, b, mode, ex);
    let lotPatch: Row = {};
    if (pieces_in > Number(ex.pieces_in) || mode !== ex.mode) {
      const lot = await checkLot(c, ex.lot_id, ex.part_no, pieces_in, ex.job_id);
      lotPatch = { checked: lot.checked, basis: lot.basis };
    }
    const patch = { mode, ...work, pieces_in, rate: cleanMoney(b.rate, "Rate per piece"), notes: text(b.notes, 1000), ...lotPatch };
    checkJob({ ...stateOf(jobOut(ex)), ...patch } as JobState);
    await c.db("PATCH", "jobs", `?id=eq.${q(ex.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("jobs.update", ex.job_id, { ...patch, was_pieces_in: ex.pieces_in });
    return { ok: true };
  },

  /** Outsourced: the pieces leave for the vendor with a challan. */
  async "jobs.send"(c, b) {
    c.need("machining.edit");
    const ex = await mustJob(c.db, b.job_id);
    if (ex.mode !== "outsourced") throw fail(400, "Only an outsourced job is sent to a vendor.");
    if (ex.status !== "open" && ex.status !== "sent") throw fail(400, "This job has already come back from the vendor.");
    const today = todayOf(c.settings);
    const sent_date = cleanDate(b.sent_date ?? today, "Send date");
    if (sent_date > today) throw fail(400, "The send date can't be in the future.");
    const turnaround = Number(c.settings.default_turnaround_days) || 7;
    const patch = { challan_no: required(b.challan_no, "Challan / document number", 60), sent_date, expected_date: optDate(b.expected_date, "Expected return date") ?? addDays(sent_date, turnaround), status: "sent" };
    checkJob({ ...stateOf(jobOut(ex)), ...patch } as JobState);
    await c.db("PATCH", "jobs", `?id=eq.${q(ex.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit(ex.status === "sent" ? "jobs.send.update" : "jobs.send", ex.job_id, { ...patch, vendor: ex.vendor, pieces: ex.pieces_in });
    return { ok: true };
  },

  /** Outsourced: pieces come back from the vendor. */
  async "jobs.receive"(c, b) {
    c.need("machining.edit");
    const ex = await mustJob(c.db, b.job_id);
    if (ex.mode !== "outsourced") throw fail(400, "Only an outsourced job comes back from a vendor.");
    if (ex.status !== "sent" && ex.status !== "received") throw fail(400, ex.status === "open" ? "Send the job to the vendor first." : "This job is done. Reopen it first.");
    const today = todayOf(c.settings);
    const received_date = cleanDate(b.received_date ?? today, "Received date");
    if (received_date > today) throw fail(400, "The received date can't be in the future.");
    const patch = { received_date, pieces_received: cleanInt(b.pieces_received, "Pieces received back", 0, LIMITS.pieces) as number, status: "received" };
    checkJob({ ...stateOf(jobOut(ex)), ...patch } as JobState);
    await c.db("PATCH", "jobs", `?id=eq.${q(ex.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("jobs.receive", ex.job_id, { ...patch, vendor: ex.vendor, pieces_sent: ex.pieces_in, challan: ex.challan_no });
    return { ok: true };
  },

  /** Finish a job: machined OK and rejected pieces after the post-machining check. */
  async "jobs.complete"(c, b) {
    c.need("machining.edit");
    const ex = await mustJob(c.db, b.job_id);
    if (ex.status === "done") throw fail(400, "This job is already done.");
    if (ex.mode === "outsourced" && ex.status !== "received") throw fail(400, "Record the pieces received back from the vendor first.");
    const today = todayOf(c.settings);
    const done_date = b.done_date ? cleanDate(b.done_date, "Finished on") : today;
    if (done_date > today) throw fail(400, "The finish date can't be in the future.");
    if (done_date < ex.date) throw fail(400, "The finish date can't be before the job date.");
    const rejected = cleanInt(b.rejected, "Rejected", 0, LIMITS.pieces, true) ?? 0;
    const reasons = reasonsOf(c);
    const reject_reason = rejected ? text(b.reject_reason, 60) : "";
    if (rejected && reasons.length && !reasons.includes(reject_reason)) throw fail(400, `Pick a rejection reason: ${reasons.join(", ")}.`);
    const patch = { machined_ok: cleanInt(b.machined_ok, "Machined OK", 0, LIMITS.pieces) as number, rejected, reject_reason, done_date, status: "done", notes: b.notes !== undefined ? text(b.notes, 1000) : ex.notes };
    checkJob({ ...stateOf(jobOut(ex)), ...patch } as JobState);
    await c.db("PATCH", "jobs", `?id=eq.${q(ex.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("jobs.complete", ex.job_id, { machined_ok: patch.machined_ok, rejected, reject_reason, done_date });
    return { ok: true };
  },

  /** Take a job back one step (done → received/open, received → sent, sent → open), with a reason. */
  async "jobs.reopen"(c, b) {
    c.need("machining.approve");
    const ex = await mustJob(c.db, b.job_id);
    const note = required(b.note, "A reason", 300);
    let patch: Row;
    if (ex.status === "done") patch = { status: ex.mode === "outsourced" ? "received" : "open", machined_ok: null, rejected: null, reject_reason: "", done_date: null };
    else if (ex.status === "received") patch = { status: "sent", received_date: null, pieces_received: null };
    else if (ex.status === "sent") patch = { status: "open" };
    else throw fail(400, "This job is already open.");
    await c.db("PATCH", "jobs", `?id=eq.${q(ex.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("jobs.reopen", ex.job_id, { note, from: ex.status, to: patch.status, was: { machined_ok: ex.machined_ok, rejected: ex.rejected, pieces_received: ex.pieces_received, received_date: ex.received_date } });
    return { ok: true };
  },

  /** Remove a job made by mistake (open jobs only). */
  async "jobs.remove"(c, b) {
    c.need("machining.approve");
    const ex = await mustJob(c.db, b.job_id);
    if (ex.status !== "open") throw fail(400, "Only an open job can be removed. Reopen it step by step first.");
    const note = required(b.note, "A reason", 300);
    await c.db("DELETE", "jobs", `?id=eq.${q(ex.id)}`);
    await c.audit("jobs.remove", ex.job_id, { note, lot: ex.lot_id, part: ex.part_no, pieces_in: ex.pieces_in, mode: ex.mode, vendor: ex.vendor });
    return { ok: true };
  },

  /** Jobs over a date range (job date), with filters. */
  async "jobs.list"(c, b) {
    c.need("machining.view");
    const today = todayOf(c.settings);
    const { from, to } = cleanRange(b.from, b.to, today, LIMITS.rangeDays);
    const part = codeKey(text(b.part, 60));
    const lot = codeKey(text(b.lot, 40));
    const vendor = codeKey(text(b.vendor, 80));
    const status = (STATUSES as readonly string[]).includes(String(b.status)) ? String(b.status) : "";
    const mode = (MODES as readonly string[]).includes(String(b.mode)) ? String(b.mode) : "";
    const rows = (await jobsBetween(c.db, from, to, today)).filter(
      (j) =>
        (!part || codeKey(j.part_no) === part) &&
        (!lot || codeKey(j.lot_id).includes(lot)) &&
        (!vendor || codeKey(j.vendor) === vendor) &&
        (!status || j.status === status) &&
        (!mode || j.mode === mode) &&
        (!b.overdue || j.overdue),
    );
    return { from, to, today, rows, vendors: vendorStats(rows, today) };
  },
};

// ---- read API v1 ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Machining jobs by job date (from, to: YYYY-MM-DD production dates, at most 92 days; default today). */
  async jobs(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.readDays);
    return (await jobsBetween(c.db, from, to)).map((j) => ({
      job_id: j.job_id,
      date: j.date,
      lot_id: j.lot_id,
      part_no: j.part_no,
      pieces_in: j.pieces_in,
      machined_ok: j.machined_ok ?? 0,
      rejected: j.rejected ?? 0,
      outsourced_to: j.mode === "outsourced" ? j.vendor || null : null,
      status: j.status,
    }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [doneRows, active] = await Promise.all([all(c.db, "jobs", `?done_date=eq.${q(date)}`), activeJobs(c.db)]);
  const done = doneRows.map((r) => jobOut(r, date));
  const open = active.map((r) => jobOut(r, date));
  const machined = done.reduce((s, j) => s + (j.machined_ok ?? 0), 0);
  const rejected = done.reduce((s, j) => s + (j.rejected ?? 0), 0);
  const overdue = open.filter((j) => j.overdue);
  const atVendor = open.filter((j) => j.status === "sent").reduce((s, j) => s + j.pieces_in, 0);
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const j of overdue.slice(0, 5)) alerts.push({ text: `${j.job_id} (${j.part_no}, ${j.pieces_in} pcs) at ${j.vendor} was due back ${j.expected_date}`, level: "warn" });
  if (overdue.length > 5) alerts.push({ text: `${overdue.length - 5} more outsourced job(s) are overdue`, level: "warn" });
  return {
    asOf: now(),
    kpis: [
      { label: "Machined pieces today", value: machined },
      { label: "Machining rejects today", value: rejected, tone: rejected ? ("warn" as const) : ("good" as const) },
      { label: "Pieces at vendors", value: atVendor },
      { label: "Overdue vendor returns", value: overdue.length, tone: overdue.length ? ("bad" as const) : ("good" as const) },
      { label: "Open machining jobs", value: open.length },
    ],
    alerts,
    facts: { date, machined_pieces_today: machined },
  };
}

export default serve({
  id: "machining",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["jobs", "part_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "default_turnaround_days") return String(cleanInt(v, "Default vendor turnaround (days)", 1, 120));
    if (key === "require_lot_link") return v === "1" ? "1" : "0";
    if (key === "vendors" || key === "machines" || key === "operations" || key === "reject_reasons") {
      const l = parseList(v);
      if (!l.length && key !== "vendors") throw fail(400, "Keep at least one entry.");
      return l.join(", ");
    }
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

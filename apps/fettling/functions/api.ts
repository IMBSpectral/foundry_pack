// Fettling & Shot Blasting (Foundry OS app 12). Accounts, roles, audit, suite sign-in, the read API and EC2 come from
// the shared kit (functions/_kit).
//
// Optional link (the app works without it):
// - Shakeout & Recovery (11): RECOVERY_URL, RECOVERY_READ_KEY, RECOVERY_ANON_KEY → casting lots (read "casting_lots"
//   ?from&to, and "casting_lot" ?lot_id). Without it, people type the lot, part and pieces in ("typed").
import { all, fail, q, readModule, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import {
  addDays,
  available,
  checkPieces,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanOps,
  cleanRejects,
  codeKey,
  dayConfig,
  daysBetween,
  LIMITS,
  localToIso,
  minutesBetween,
  needsMachine,
  nextRecordId,
  parseList,
  PERMS,
  productionDate,
  productivity,
  rejectsByReason,
  rejectTotal,
  ROLES,
  SETTINGS,
  takenByLot,
  type Reject,
} from "./_shared/model.ts";

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const opsOf = (s: Record<string, string>) => parseList(s.operations);
const machinesOf = (s: Record<string, string>) => parseList(s.shot_machines);
const reasonsOf = (s: Record<string, string>) => parseList(s.reject_reasons);
const queueDaysOf = (s: Record<string, string>) => {
  const n = Number(s.queue_days);
  return Number.isInteger(n) && n >= 1 && n <= LIMITS.queueDays ? n : Number(SETTINGS.queue_days);
};
const parseJson = <T,>(s: unknown, dflt: T): T => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return (v ?? dflt) as T;
  } catch {
    return dflt;
  }
};

// ---- shapes ----
function recOut(r: Row) {
  const rejects = parseJson<Reject[]>(r.rejects, []).filter((x) => x && x.reason && Number(x.pieces) > 0).map((x) => ({ reason: String(x.reason), pieces: Number(x.pieces) }));
  const ops = parseJson<string[]>(r.operations, []).map(String);
  const pieces_in = Number(r.pieces_in) || 0;
  const cleaned = Number(r.cleaned_pieces) || 0;
  const rejected = Number(r.rejected_pieces) || 0;
  const start_at = (r.start_at || null) as string | null;
  const end_at = (r.end_at || null) as string | null;
  return {
    id: r.id as string,
    record_id: r.record_id as string,
    date: r.date as string,
    lot_id: r.lot_id as string,
    part_no: r.part_no as string,
    heat_no: (r.heat_no ?? "") as string,
    typed: Number(r.from_recovery) !== 1,
    pieces_in,
    cleaned_pieces: cleaned,
    rejected_pieces: rejected,
    in_work: Math.max(0, pieces_in - cleaned - rejected),
    rejects,
    operations: ops,
    shot_machine: (r.shot_machine ?? "") as string,
    shot_cycle: (r.shot_cycle ?? "") as string,
    operator: (r.operator ?? "") as string,
    workstation: (r.workstation ?? "") as string,
    start_at,
    end_at,
    minutes: minutesBetween(start_at, end_at),
    notes: (r.notes ?? "") as string,
    by: (r.updated_by || r.created_by_name || "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}
type Rec = ReturnType<typeof recOut>;
const sortRecs = (a: Rec, b: Rec) => (a.date === b.date ? a.record_id.localeCompare(b.record_id) : a.date.localeCompare(b.date));

function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number = LIMITS.rangeDays) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}
async function recsBetween(db: Db, from: string, to: string) {
  return (await all(db, "fettling_records", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map(recOut).sort(sortRecs);
}
async function recsOfLot(db: Db, lotId: string) {
  return (await all(db, "fettling_records", `?lot_key=eq.${q(codeKey(lotId))}`)).map(recOut);
}
async function mustRec(db: Db, b: Row) {
  const r = b.id
    ? ((await db("GET", "fettling_records", `?id=eq.${q(b.id)}`)) as Row[])[0]
    : ((await db("GET", "fettling_records", `?record_id=eq.${q(codeKey(text(b.record_id, 40)))}`)) as Row[])[0];
  if (!r) throw fail(404, "That fettling record doesn't exist any more.");
  return r;
}

// ---- Shakeout & Recovery (11) ----
type CastingLot = { lot_id: string; date: string; pour_id: string; heat_no: string; pattern_code: string; part_no: string; estimated_pieces: number; recovered_pieces: number; rejected_pieces: number; status: string };
const lotIn = (l: Row): CastingLot => ({
  lot_id: String(l.lot_id ?? ""),
  date: String(l.date ?? ""),
  pour_id: String(l.pour_id ?? ""),
  heat_no: String(l.heat_no ?? ""),
  pattern_code: String(l.pattern_code ?? ""),
  part_no: String(l.part_no ?? ""),
  estimated_pieces: Number(l.estimated_pieces) || 0,
  recovered_pieces: Number(l.recovered_pieces) || 0,
  rejected_pieces: Number(l.rejected_pieces) || 0,
  status: String(l.status ?? ""),
});
/** One casting lot from Recovery. connected false: no link. error: couldn't be reached. lot null: no such lot. */
async function recoveryLot(lotId: string): Promise<{ connected: boolean; error: string | null; lot: CastingLot | null }> {
  try {
    const l = await readModule<Row>("RECOVERY", "casting_lot", { lot_id: lotId });
    if (l === null) return { connected: !!process.env.RECOVERY_URL && !!process.env.RECOVERY_READ_KEY, error: null, lot: null };
    return { connected: true, error: null, lot: lotIn(l) };
  } catch (e: any) {
    const msg = String(e?.message ?? e).slice(0, 300);
    if (/no casting lot/i.test(msg)) return { connected: true, error: null, lot: null };
    return { connected: true, error: msg, lot: null };
  }
}
async function recoveryLots(from: string, to: string): Promise<{ lots: CastingLot[] | null; error: string | null }> {
  try {
    const list = await readModule<Row[]>("RECOVERY", "casting_lots", { from, to });
    if (list === null) return { lots: null, error: null };
    return { lots: (Array.isArray(list) ? list : []).map(lotIn).filter((l) => l.lot_id), error: null };
  } catch (e: any) {
    return { lots: [], error: String(e?.message ?? e).slice(0, 300) };
  }
}
const recoveryLinked = () => !!process.env.RECOVERY_URL && !!process.env.RECOVERY_READ_KEY;

/** Lots from Recovery with pieces still available to fettling. lots null when Recovery isn't connected. */
async function waiting(db: Db, settings: Record<string, string>) {
  const to = todayOf(settings);
  const from = addDays(to, -(queueDaysOf(settings) - 1));
  const { lots, error } = await recoveryLots(from, to);
  if (lots === null) return { connected: false, error: null, from, to, lots: null };
  const keys = new Set(lots.map((l) => codeKey(l.lot_id)));
  const mine = keys.size ? await all(db, "fettling_records", `?date=gte.${q(addDays(from, -1))}`) : [];
  const taken = takenByLot(mine.filter((r) => keys.has(r.lot_key)).map((r) => ({ lot_id: r.lot_id, pieces_in: Number(r.pieces_in) || 0 })));
  const rows = lots
    .map((l) => {
      const t = taken.get(codeKey(l.lot_id)) ?? 0;
      return { ...l, taken: t, available: available(l.recovered_pieces, t) };
    })
    .filter((l) => l.available > 0)
    .sort((a, b) => (a.date === b.date ? a.lot_id.localeCompare(b.lot_id) : a.date.localeCompare(b.date)));
  return { connected: true, error, from, to, lots: rows };
}

// ---- record input ----
function workTimes(c: Ctx, b: Row) {
  const { tz, startHour } = dayConfig(c.settings);
  const time = (x: unknown, label: string) => {
    if (x === undefined || x === null || !String(x).trim()) return null;
    const iso = localToIso(String(x), tz);
    if (!iso) throw fail(400, `${label} must be a date and time.`);
    if (Date.parse(iso) > Date.now() + 10 * 60_000) throw fail(400, `${label} can't be in the future.`);
    return iso;
  };
  const start_at = time(b.start, "Start time");
  const end_at = time(b.end, "End time");
  if (start_at && end_at && end_at < start_at) throw fail(400, "The end time can't be before the start time.");
  const at = end_at ?? start_at;
  return { start_at, end_at, date: at ? productionDate(Date.parse(at), tz, startHour) : todayOf(c.settings) };
}

function workFields(c: Ctx, b: Row, prev?: Rec) {
  const ops = cleanOps(b.operations, opsOf(c.settings), prev?.operations ?? []);
  const machines = machinesOf(c.settings);
  let shot_machine = text(b.shot_machine, 40);
  const shot_cycle = text(b.shot_cycle, 40);
  if (needsMachine(ops)) {
    if (!shot_machine) throw fail(400, "Pick the shot-blast machine.");
    if (machines.length && !machines.includes(shot_machine) && shot_machine !== prev?.shot_machine) throw fail(400, `Shot-blast machine must be one of: ${machines.join(", ")}.`);
  } else shot_machine = "";
  const cleaned = cleanInt(b.cleaned_pieces, "Cleaned pieces", 0, LIMITS.pieces) as number;
  const rejects = cleanRejects(b.rejects, reasonsOf(c.settings), prev?.rejects.map((r) => r.reason) ?? []);
  return {
    operations: JSON.stringify(ops),
    shot_machine: shot_machine || null,
    shot_cycle: needsMachine(ops) ? shot_cycle || null : null,
    cleaned_pieces: cleaned,
    rejects: JSON.stringify(rejects),
    rejected_pieces: rejectTotal(rejects),
    operator: text(b.operator, 80),
    workstation: text(b.workstation, 60),
    notes: text(b.notes, 1000),
  };
}

/** Records of an earlier production day can only be changed by someone who can approve. */
function assertCanChange(c: Ctx, r: Row) {
  if (r.date !== todayOf(c.settings) && !c.can("fettling.approve")) throw fail(403, `${r.record_id} is from ${r.date}. Only a manager can change records of earlier days.`);
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: its fettling records and totals. */
  async "day.get"(c, b) {
    c.need("fettling.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const recs = await recsBetween(c.db, date, date);
    return {
      date,
      today,
      records: recs,
      by_operator: productivity(recs, (r) => r.operator),
      rejects: rejectsByReason(recs),
      stats: {
        records: recs.length,
        lots: new Set(recs.map((r) => codeKey(r.lot_id))).size,
        pieces_in: recs.reduce((s, r) => s + r.pieces_in, 0),
        cleaned: recs.reduce((s, r) => s + r.cleaned_pieces, 0),
        rejected: recs.reduce((s, r) => s + r.rejected_pieces, 0),
        in_work: recs.reduce((s, r) => s + r.in_work, 0),
        typed: recs.filter((r) => r.typed).length,
      },
    };
  },

  /** Casting lots waiting for fettling: recovered pieces less pieces already taken. */
  async "queue.get"(c) {
    c.need("fettling.view");
    return waiting(c.db, c.settings);
  },

  /** One lot: from Recovery when connected, with the pieces taken by fettling records and what's left. */
  async "lot.get"(c, b) {
    c.need("fettling.view");
    const lotId = cleanCode(b.lot_id, "Casting lot", 40);
    const [rec, mine] = await Promise.all([recoveryLot(lotId), recsOfLot(c.db, lotId)]);
    const taken = mine.reduce((s, r) => s + r.pieces_in, 0);
    return {
      connected: rec.connected,
      error: rec.error,
      lot: rec.lot ? { ...rec.lot, taken, available: available(rec.lot.recovered_pieces, taken) } : null,
      taken,
      records: mine.sort(sortRecs),
      cleaned_pieces: mine.reduce((s, r) => s + r.cleaned_pieces, 0),
      rejected_pieces: mine.reduce((s, r) => s + r.rejected_pieces, 0),
      in_work: mine.reduce((s, r) => s + r.in_work, 0),
    };
  },

  async options(c) {
    c.need("fettling.view");
    return { operations: opsOf(c.settings), machines: machinesOf(c.settings), reasons: reasonsOf(c.settings), requireLotLink: c.settings.require_lot_link === "1", recoveryConnected: recoveryLinked(), today: todayOf(c.settings) };
  },

  /**
   * Record fettling work against a lot. From Recovery: pieces in ≤ the lot's pieces still available. Typed (Recovery
   * not connected or not reachable): the lot ID, part and pieces in are typed and the record is marked typed.
   */
  async "records.create"(c, b) {
    c.need("fettling.edit");
    const typed = b.mode === "typed";
    const lotIdIn = cleanCode(b.lot_id, "Casting lot", 40);
    const pieces_in = cleanInt(b.pieces_in, "Pieces in", 1, LIMITS.pieces) as number;
    const work = workFields(c, b);
    const { start_at, end_at, date } = workTimes(c, b);
    let lot: { lot_id: string; part_no: string; heat_no: string | null; from_recovery: number };
    let avail: number | null = null;
    if (!typed) {
      const r = await recoveryLot(lotIdIn);
      if (!r.connected) throw fail(400, "Shakeout & Recovery isn't connected. Type the lot instead.");
      if (r.error) throw fail(400, `Shakeout & Recovery couldn't be reached just now (${r.error}). Try again, or type the lot.`);
      if (!r.lot) throw fail(404, `Shakeout & Recovery has no casting lot ${lotIdIn}.`);
      const taken = (await recsOfLot(c.db, r.lot.lot_id)).reduce((s, x) => s + x.pieces_in, 0);
      avail = available(r.lot.recovered_pieces, taken);
      lot = { lot_id: r.lot.lot_id, part_no: r.lot.part_no, heat_no: r.lot.heat_no || null, from_recovery: 1 };
    } else {
      if (c.settings.require_lot_link === "1") throw fail(400, "Settings say fettling must be against a casting lot from Shakeout & Recovery.");
      const r = await recoveryLot(lotIdIn);
      if (r.lot) throw fail(400, `${r.lot.lot_id} is in Shakeout & Recovery. Pick it from there instead of typing it.`);
      lot = { lot_id: lotIdIn, part_no: cleanCode(b.part_no, "Part number"), heat_no: text(b.heat_no, 40) || null, from_recovery: 0 };
    }
    const in_work = checkPieces(pieces_in, work.cleaned_pieces, work.rejected_pieces, avail);
    const fields = { ...work, ...lot, lot_key: codeKey(lot.lot_id), part_key: codeKey(lot.part_no), pieces_in, start_at, end_at };
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "fettling_records", `?date=eq.${q(date)}`)).map((x) => String(x.record_id));
      const record_id = nextRecordId(date, ids);
      try {
        await c.db("POST", "fettling_records", "", { ...fields, record_id, date, created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
        await c.audit("records.create", record_id, { lot: lot.lot_id, part: lot.part_no, typed: !lot.from_recovery, pieces_in, available_before: avail, cleaned: work.cleaned_pieces, rejected: work.rejected_pieces, in_work, operations: work.operations, machine: work.shot_machine, cycle: work.shot_cycle });
        return { record_id, date };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  async "records.get"(c, b) {
    c.need("fettling.view");
    return { record: recOut(await mustRec(c.db, b)) };
  },

  /** Correct a record. The lot can't change; pieces in is checked again against what the lot has left. */
  async "records.update"(c, b) {
    c.need("fettling.edit");
    const r = await mustRec(c.db, b);
    assertCanChange(c, r);
    const prev = recOut(r);
    const pieces_in = cleanInt(b.pieces_in, "Pieces in", 1, LIMITS.pieces) as number;
    const work = workFields(c, b, prev);
    let avail: number | null = null;
    if (!prev.typed && pieces_in > prev.pieces_in) {
      const rec = await recoveryLot(prev.lot_id);
      if (!rec.connected || rec.error || !rec.lot) throw fail(400, `Shakeout & Recovery couldn't confirm what ${prev.lot_id} has left, so pieces in can't go up just now.`);
      const others = (await recsOfLot(c.db, prev.lot_id)).filter((x) => x.id !== prev.id).reduce((s, x) => s + x.pieces_in, 0);
      avail = available(rec.lot.recovered_pieces, others);
    }
    checkPieces(pieces_in, work.cleaned_pieces, work.rejected_pieces, avail);
    const patch: Row = { ...work, pieces_in };
    if (b.start !== undefined || b.end !== undefined) {
      const t = workTimes(c, b);
      patch.start_at = t.start_at;
      patch.end_at = t.end_at;
    }
    if (prev.typed) {
      patch.part_no = cleanCode(b.part_no ?? prev.part_no, "Part number");
      patch.part_key = codeKey(patch.part_no);
      patch.heat_no = text(b.heat_no ?? prev.heat_no, 40) || null;
    }
    await c.db("PATCH", "fettling_records", `?id=eq.${q(r.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("records.update", r.record_id, { ...patch, was: { pieces_in: prev.pieces_in, cleaned: prev.cleaned_pieces, rejected: prev.rejected_pieces } });
    return { record_id: r.record_id };
  },

  async "records.remove"(c, b) {
    c.need("fettling.edit");
    const r = await mustRec(c.db, b);
    assertCanChange(c, r);
    const note = text(b.note, 300);
    if (!note) throw fail(400, "Say why the record is deleted.");
    await c.db("DELETE", "fettling_records", `?id=eq.${q(r.id)}`);
    await c.audit("records.remove", r.record_id, { note, lot: r.lot_id, part: r.part_no, pieces_in: r.pieces_in, cleaned: r.cleaned_pieces, rejected: r.rejected_pieces });
    return { ok: true };
  },

  /** Fettling records over a date range, with filters, and output per operator and per day. */
  async "records.list"(c, b) {
    c.need("fettling.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const part = codeKey(text(b.part, 60));
    const lot = codeKey(text(b.lot, 40));
    const operator = text(b.operator, 80).toLowerCase();
    const op = text(b.operation, 60);
    const rows = (await recsBetween(c.db, from, to)).filter(
      (r) => (!part || codeKey(r.part_no) === part) && (!lot || codeKey(r.lot_id) === lot) && (!operator || r.operator.toLowerCase().includes(operator)) && (!op || r.operations.includes(op)),
    );
    return { from, to, rows, by_operator: productivity(rows, (r) => r.operator), by_day: productivity(rows, (r) => r.date), rejects: rejectsByReason(rows) };
  },
};

// ---- read API v1: fettling records and a lot's cleaned pieces, for Heat Treatment, Quality and WIP ----
const readShape = (r: Rec) => ({ record_id: r.record_id, date: r.date, lot_id: r.lot_id, part_no: r.part_no, pieces_in: r.pieces_in, cleaned_pieces: r.cleaned_pieces, rejected_pieces: r.rejected_pieces });
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Fettling records between from and to (production dates; default today; at most 92 days). */
  async fettling(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.readDays);
    return (await recsBetween(c.db, from, to)).map(readShape);
  },
  /** Cleaned and rejected pieces of one lot over all its fettling records (0 when nothing is recorded yet). */
  async lot_cleaned(c, p) {
    const id = text(p.get("lot_id"), 40);
    if (!id) throw fail(400, "lot_id is required.");
    const recs = await recsOfLot(c.db, id);
    return { lot_id: recs[0]?.lot_id ?? id, cleaned_pieces: recs.reduce((s, r) => s + r.cleaned_pieces, 0), rejected_pieces: recs.reduce((s, r) => s + r.rejected_pieces, 0) };
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const recs = await recsBetween(c.db, date, date);
  const cleaned = recs.reduce((s, r) => s + r.cleaned_pieces, 0);
  const rejected = recs.reduce((s, r) => s + r.rejected_pieces, 0);
  const piecesIn = recs.reduce((s, r) => s + r.pieces_in, 0);
  const older = (await all(c.db, "fettling_records", `?date=gte.${q(addDays(date, -14))}&date=lt.${q(date)}`)).map(recOut).filter((r) => r.in_work > 0);
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  if (older.length) alerts.push({ text: `${older.reduce((s, r) => s + r.in_work, 0)} piece(s) on ${older.length} record(s) from earlier days are still in work`, level: "warn" });
  if (piecesIn && rejected / piecesIn > 0.05) alerts.push({ text: `${rejected} of ${piecesIn} pieces rejected at fettling today`, level: "warn" });
  const typed = recs.filter((r) => r.typed).length;
  if (typed) alerts.push({ text: `${typed} fettling record(s) today were against typed lots`, level: "info" });
  return {
    asOf: now(),
    kpis: [
      { label: "Cleaned pieces today", value: cleaned },
      { label: "Pieces taken in today", value: piecesIn },
      { label: "Rejected at fettling today", value: rejected, tone: rejected ? ("warn" as const) : ("good" as const) },
      { label: "Fettling records today", value: recs.length },
    ],
    alerts,
    facts: { date, cleaned_pieces_today: cleaned },
  };
}

export default serve({
  id: "fettling",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["fettling_records"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "queue_days") return String(cleanInt(v, "Waiting list looks back (days)", 1, LIMITS.queueDays));
    if (key === "require_lot_link") return v === "1" ? "1" : "0";
    if (key === "operations" || key === "reject_reasons") {
      const l = parseList(v);
      if (!l.length) throw fail(400, key === "operations" ? "Keep at least one operation." : "Keep at least one reject reason.");
      return l.join(", ");
    }
    if (key === "shot_machines") return parseList(v).join(", ");
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

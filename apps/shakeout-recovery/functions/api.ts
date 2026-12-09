// Shakeout & Recovery (Foundry OS app 11). Accounts, roles, audit, suite sign-in, the read API and EC2 come from the
// shared kit (functions/_kit).
//
// Optional link (the app works without it):
// - Pouring (10): POURING_URL, POURING_READ_KEY, POURING_ANON_KEY → pour records (read "pours", ?from&to).
//   Without it, people type the pour, heat, pattern, part and estimate; those lots are marked "typed".
import { all, fail, q, readModule, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import {
  addDays,
  byDay,
  byLot,
  byPart,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanRejects,
  codeKey,
  dayConfig,
  daysBetween,
  earliestDue,
  LIMITS,
  localToIso,
  lossByReason,
  lotKey,
  nextLotId,
  overCap,
  parseList,
  PERMS,
  pourDate,
  productionDate,
  recoveryPct,
  rejectTotal,
  ROLES,
  SETTINGS,
  type Reject,
} from "./_shared/model.ts";

const now = () => new Date().toISOString();
const plant = (settings: Record<string, string>) => dayConfig(settings);
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = plant(settings);
  return productionDate(Date.now(), tz, startHour);
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const setting = (settings: Record<string, string>, key: string, min: number, max: number) => {
  const n = Number(settings[key] ?? SETTINGS[key]);
  return Number.isFinite(n) && n >= min && n <= max ? n : Number(SETTINGS[key]);
};
const alertPctOf = (s: Record<string, string>) => setting(s, "recovery_alert_pct", 0, 100);
const coolingOf = (s: Record<string, string>) => setting(s, "cooling_hours", 0, LIMITS.coolingHours);
const reasonsOf = (s: Record<string, string>) => parseList(s.reject_reasons);
const parseRejects = (s: unknown): Reject[] => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return Array.isArray(v) ? v.map((x) => ({ reason: String(x.reason ?? ""), pieces: Number(x.pieces) || 0 })).filter((x) => x.reason && x.pieces > 0) : [];
  } catch {
    return [];
  }
};

// ---- shapes ----
function lotOut(r: Row, alertPct: number) {
  const estimated = Number(r.estimated_pieces) || 0;
  const recovered = Number(r.recovered_pieces) || 0;
  const rejected = Number(r.rejected_pieces) || 0;
  const pct = recoveryPct(recovered, estimated);
  return {
    id: r.id as string,
    lot_id: r.lot_id as string,
    date: r.date as string,
    pour_id: r.pour_id as string,
    pour_date: (r.pour_date || null) as string | null,
    heat_no: r.heat_no as string,
    pattern_code: r.pattern_code as string,
    pair_group_id: (r.pair_group_id || null) as string | null,
    part_no: r.part_no as string,
    cavities: num(r.cavities),
    mould_count: num(r.mould_count),
    estimated_pieces: estimated,
    cap: num(r.cap),
    recovered_pieces: recovered,
    rejected_pieces: rejected,
    rejects: parseRejects(r.rejects),
    unaccounted: Math.max(0, estimated - recovered - rejected),
    recovery_pct: pct,
    low: pct !== null && pct < alertPct,
    sand_kg: num(r.sand_kg),
    typed: Number(r.from_pouring) !== 1,
    status: (r.status === "closed" ? "closed" : "open") as "open" | "closed",
    override_reason: (r.override_reason ?? "") as string,
    override_by: (r.override_by ?? "") as string,
    shakeout_at: (r.shakeout_at || null) as string | null,
    operator: (r.operator ?? "") as string,
    notes: (r.notes ?? "") as string,
    closed_at: (r.closed_at || null) as string | null,
    closed_by: (r.closed_by ?? "") as string,
    by: (r.updated_by || r.created_by_name || "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}
type Lot = ReturnType<typeof lotOut>;
const sortLots = (a: Lot, b: Lot) => (a.date === b.date ? a.lot_id.localeCompare(b.lot_id) : a.date.localeCompare(b.date));

// ---- lookups ----
async function lotByLotId(db: Db, lotId: unknown) {
  const id = text(lotId, 40);
  if (!id) return null;
  return ((await db("GET", "casting_lots", `?lot_id=eq.${q(id.toUpperCase())}`)) as Row[])[0] ?? null;
}
async function mustLot(db: Db, b: Row) {
  const r = b.id ? ((await db("GET", "casting_lots", `?id=eq.${q(b.id)}`)) as Row[])[0] : await lotByLotId(db, b.lot_id);
  if (!r) throw fail(404, "That casting lot doesn't exist any more.");
  return r;
}
function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number = LIMITS.rangeDays) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}
async function lotsBetween(db: Db, from: string, to: string) {
  return all(db, "casting_lots", `?date=gte.${q(from)}&date=lte.${q(to)}`);
}

// ---- Pouring (10) ----
type PourLine = { part_no: string; cavities: number; estimated_pieces: number };
type Pour = { pour_id: string; date: string; heat_no: string; furnace: string; pattern_code: string; pair_group_id: string | null; moulds_poured: number; moulds_scrapped: number; lines: PourLine[] };
const pourIn = (p: Row): Pour => ({
  pour_id: String(p.pour_id ?? ""),
  date: String(p.date ?? ""),
  heat_no: String(p.heat_no ?? ""),
  furnace: String(p.furnace ?? ""),
  pattern_code: String(p.pattern_code ?? ""),
  pair_group_id: (p.pair_group_id || null) as string | null,
  moulds_poured: Number(p.moulds_poured) || 0,
  moulds_scrapped: Number(p.moulds_scrapped) || 0,
  lines: (Array.isArray(p.lines) ? p.lines : [])
    .map((l: Row) => ({ part_no: String(l.part_no ?? ""), cavities: Number(l.cavities) || 0, estimated_pieces: Number(l.estimated_pieces) || 0 }))
    .filter((l: PourLine) => l.part_no),
});
/** Pour records from Pouring. pours is null when Pouring isn't connected; error is set when it couldn't be reached. */
async function pouringPours(from: string, to: string): Promise<{ pours: Pour[] | null; error: string | null }> {
  try {
    const list = await readModule<Row[]>("POURING", "pours", { from, to });
    if (list === null) return { pours: null, error: null };
    return { pours: (Array.isArray(list) ? list : []).map(pourIn).filter((p) => p.pour_id), error: null };
  } catch (e: any) {
    return { pours: [], error: String(e?.message ?? e).slice(0, 300) };
  }
}
/** One pour record from Pouring, found by the production date in its ID. */
async function pouringPour(pourId: string) {
  const d = pourDate(pourId);
  if (!d) return { pour: null, connected: !!process.env.POURING_URL, error: null as string | null };
  const r = await pouringPours(d, d);
  return { pour: r.pours?.find((p) => codeKey(p.pour_id) === codeKey(pourId)) ?? null, connected: r.pours !== null, error: r.error };
}

// ---- input for one lot ----
/** The shakeout's production date: from the shakeout time when given, else today. Never in the future. */
function shakeoutDate(c: Ctx, b: Row) {
  const { tz, startHour } = plant(c.settings);
  const today = todayOf(c.settings);
  let shakeout_at: string | null = null;
  if (b.shakeout !== undefined && String(b.shakeout ?? "").trim()) {
    shakeout_at = localToIso(String(b.shakeout), tz);
    if (!shakeout_at) throw fail(400, "Shakeout time must be a date and time.");
    if (Date.parse(shakeout_at) > Date.now() + 10 * 60_000) throw fail(400, "The shakeout time can't be in the future.");
  }
  const date = shakeout_at ? productionDate(Date.parse(shakeout_at), tz, startHour) : today;
  return { date, shakeout_at };
}

/** Counts of one lot, checked against the cap (moulds × cavities, or the typed estimate). */
function countsOf(c: Ctx, line: Row, cap: number | null, label: string, keepReasons: string[] = [], prevOverride = "") {
  const recovered = cleanInt(line.recovered_pieces, `Recovered pieces (${label})`, 0, LIMITS.pieces) as number;
  const rejects = cleanRejects(line.rejects, reasonsOf(c.settings), keepReasons);
  const rejected = rejectTotal(rejects);
  const sand_kg = cleanInt(line.sand_kg, `Sand recovered, kg (${label})`, 0, LIMITS.sandKg, true);
  const over = overCap(recovered, rejected, cap);
  let override_reason = "";
  if (over > 0) {
    override_reason = text(line.override_reason, 300) || prevOverride;
    if (!c.can("lots.approve"))
      throw fail(400, `${label}: ${recovered + rejected} pieces counted is ${over} more than the ${cap} the moulds can hold (moulds × cavities). Recount, or ask a manager to allow it with a reason.`);
    if (!override_reason) throw fail(400, `${label}: ${over} more pieces than moulds × cavities (${cap}). Say why to allow it.`);
  }
  return { recovered_pieces: recovered, rejected_pieces: rejected, rejects: JSON.stringify(rejects), sand_kg, override_reason: override_reason || null, notes: text(line.notes, 1000), over };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: its casting lots, totals and lots under the recovery threshold. */
  async "day.get"(c, b) {
    c.need("lots.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const alertPct = alertPctOf(c.settings);
    const lots = (await all(c.db, "casting_lots", `?date=eq.${q(date)}`)).map((r) => lotOut(r, alertPct)).sort(sortLots);
    const estimated = lots.reduce((s, l) => s + l.estimated_pieces, 0);
    const recovered = lots.reduce((s, l) => s + l.recovered_pieces, 0);
    return {
      date,
      today,
      alertPct,
      lots,
      parts: byPart(lots, alertPct),
      stats: {
        lots: lots.length,
        estimated,
        recovered,
        rejected: lots.reduce((s, l) => s + l.rejected_pieces, 0),
        sand_kg: lots.some((l) => l.sand_kg !== null) ? lots.reduce((s, l) => s + (l.sand_kg ?? 0), 0) : null,
        recovery_pct: recoveryPct(recovered, estimated),
        low: lots.filter((l) => l.low).length,
        typed: lots.filter((l) => l.typed).length,
      },
    };
  },

  /** Pours from Pouring over the last few production days with part lines still to shake out. */
  async "schedule.get"(c) {
    c.need("lots.view");
    const { tz, startHour } = plant(c.settings);
    const today = todayOf(c.settings);
    const days = setting(c.settings, "schedule_days", 1, LIMITS.scheduleDays);
    const from = addDays(today, -(days - 1));
    const cooling = coolingOf(c.settings);
    const [{ pours, error }, lots] = await Promise.all([pouringPours(from, today), all(c.db, "casting_lots", `?pour_date=gte.${q(from)}&pour_date=lte.${q(today)}`)]);
    const done = new Map(lots.map((l) => [l.lot_key as string, l.lot_id as string]));
    const at = Date.now();
    const rows = (pours ?? [])
      .map((p) => {
        const due_at = earliestDue(p.date, cooling, tz, startHour);
        const lines = p.lines.map((l) => ({ ...l, lot_id: done.get(lotKey(p.pour_id, l.part_no)) ?? null }));
        const left = lines.filter((l) => !l.lot_id).length;
        return { ...p, lines, due_at, state: left === 0 ? "done" : Date.parse(due_at) > at ? "cooling" : lines.some((l) => l.lot_id) ? "partly" : "due" };
      })
      .filter((p) => p.state !== "done" && p.moulds_poured > 0)
      .sort((a, b) => (a.due_at === b.due_at ? a.pour_id.localeCompare(b.pour_id) : a.due_at.localeCompare(b.due_at)));
    return { connected: pours !== null, error, from, to: today, cooling_hours: cooling, pours: rows };
  },

  /** One pour from Pouring (for a shakeout of a pour older than the schedule shows). */
  async "pour.get"(c, b) {
    c.need("lots.view");
    const pourId = cleanCode(b.pour_id, "Pour record", 40);
    const r = await pouringPour(pourId);
    if (!r.connected) return { connected: false, error: null, pour: null };
    if (r.error) return { connected: true, error: r.error, pour: null };
    if (!r.pour) return { connected: true, error: null, pour: null };
    const lots = await all(c.db, "casting_lots", `?pour_date=eq.${q(r.pour.date)}`);
    const done = new Map(lots.map((l) => [l.lot_key as string, l.lot_id as string]));
    return { connected: true, error: null, pour: { ...r.pour, lines: r.pour.lines.map((l) => ({ ...l, lot_id: done.get(lotKey(r.pour!.pour_id, l.part_no)) ?? null })) } };
  },

  /** Lists for the forms. */
  async options(c) {
    c.need("lots.view");
    return { reasons: reasonsOf(c.settings), requirePourLink: c.settings.require_pour_link === "1", pouringConnected: !!process.env.POURING_URL, today: todayOf(c.settings) };
  },

  /**
   * Shake out a pour: one casting lot per part line given. From Pouring, the pour's lines give the estimate and
   * the cap (moulds × cavities). Typed (Pouring not connected or not reachable): pour, heat, pattern, part and
   * estimate are typed and the lot is marked typed.
   */
  async "lots.create"(c, b) {
    c.need("lots.edit");
    const typed = b.mode === "typed";
    const pourId = cleanCode(b.pour_id, "Pour record", 40);
    const { date, shakeout_at } = shakeoutDate(c, b);
    const operator = text(b.operator, 80);
    const linesIn = (Array.isArray(b.lines) ? b.lines : []).slice(0, 20) as Row[];
    if (!linesIn.length) throw fail(400, "Add at least one part to shake out.");
    let base: { pour_id: string; pour_date: string | null; heat_no: string; pattern_code: string; pair_group_id: string | null; from_pouring: number };
    let poured: Pour | null = null;
    if (!typed) {
      const r = await pouringPour(pourId);
      if (!r.connected) throw fail(400, "Pouring isn't connected. Type the pour instead.");
      if (r.error) throw fail(400, `Pouring couldn't be reached just now (${r.error}). Try again, or type the pour.`);
      if (!r.pour) throw fail(404, `Pouring has no pour record ${pourId}.`);
      poured = r.pour;
      base = { pour_id: poured.pour_id, pour_date: poured.date, heat_no: poured.heat_no, pattern_code: poured.pattern_code, pair_group_id: poured.pair_group_id, from_pouring: 1 };
    } else {
      if (c.settings.require_pour_link === "1") throw fail(400, "Settings say casting lots must come from a pour record in Pouring.");
      const check = await pouringPour(pourId);
      if (check.pour) throw fail(400, `${check.pour.pour_id} is in Pouring. Pick it from Pouring instead of typing it.`);
      base = { pour_id: pourId, pour_date: pourDate(pourId), heat_no: cleanCode(b.heat_no, "Heat number", 40), pattern_code: cleanCode(b.pattern_code, "Pattern", 40), pair_group_id: null, from_pouring: 0 };
    }
    // Check every line before saving any.
    const seen = new Set<string>();
    const rows: Row[] = [];
    for (const line of linesIn) {
      const part_no = cleanCode(line.part_no, "Part number");
      const key = lotKey(base.pour_id, part_no);
      if (seen.has(key)) throw fail(400, `${part_no} is listed twice.`);
      seen.add(key);
      let est: { cavities: number | null; mould_count: number | null; estimated_pieces: number; part_no: string };
      if (poured) {
        const pl = poured.lines.find((l) => codeKey(l.part_no) === codeKey(part_no));
        if (!pl) throw fail(400, `${part_no} isn't a part of pour ${poured.pour_id}.`);
        est = { part_no: pl.part_no, cavities: pl.cavities, mould_count: poured.moulds_poured, estimated_pieces: pl.estimated_pieces };
      } else {
        est = {
          part_no,
          cavities: null,
          mould_count: cleanInt(line.mould_count, `Moulds poured (${part_no})`, 1, LIMITS.moulds, true),
          estimated_pieces: cleanInt(line.estimated_pieces, `Estimated pieces (${part_no})`, 0, LIMITS.pieces) as number,
        };
      }
      const dup = ((await c.db("GET", "casting_lots", `?lot_key=eq.${q(key)}`)) as Row[])[0];
      if (dup) throw fail(400, `${est.part_no} of ${base.pour_id} is already shaken out as ${dup.lot_id}.`);
      const cap = poured ? (est.mould_count ?? 0) * (est.cavities ?? 0) : est.estimated_pieces;
      const counts = countsOf(c, line, cap, est.part_no);
      rows.push({ ...base, ...est, part_key: codeKey(est.part_no), lot_key: key, cap, ...counts, override_by: counts.over ? c.me.name : null });
    }
    const made: string[] = [];
    for (const r of rows) {
      const { over, ...fields } = r;
      for (let tries = 0; ; tries++) {
        const ids = (await all(c.db, "casting_lots", `?date=eq.${q(date)}`)).map((x) => String(x.lot_id));
        const lot_id = nextLotId(date, ids);
        try {
          await c.db("POST", "casting_lots", "", { ...fields, lot_id, date, status: "open", shakeout_at, operator, created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
          await c.audit("lots.create", lot_id, { pour: fields.pour_id, part: fields.part_no, typed: !fields.from_pouring, estimated: fields.estimated_pieces, recovered: fields.recovered_pieces, rejected: fields.rejected_pieces, rejects: fields.rejects, sand_kg: fields.sand_kg, override: over ? fields.override_reason : undefined });
          made.push(lot_id);
          break;
        } catch (e) {
          // Someone else shook out the same pour line: stop. Otherwise another lot took this number: try the next.
          const dup = ((await c.db("GET", "casting_lots", `?lot_key=eq.${q(fields.lot_key)}`)) as Row[])[0];
          if (dup) throw fail(400, `${fields.part_no} of ${fields.pour_id} was just shaken out as ${dup.lot_id}.${made.length ? ` Made: ${made.join(", ")}.` : ""}`);
          if (tries >= 3) throw e;
        }
      }
    }
    return { lot_ids: made, date };
  },

  async "lots.get"(c, b) {
    c.need("lots.view");
    const r = await mustLot(c.db, b);
    return { lot: lotOut(r, alertPctOf(c.settings)) };
  },

  /** Correct the counts of an open lot. A typed lot's estimate, heat and pattern can be corrected too. */
  async "lots.update"(c, b) {
    c.need("lots.edit");
    const r = await mustLot(c.db, b);
    if (r.status === "closed") throw fail(400, `${r.lot_id} is closed. A manager must reopen it first.`);
    const typed = Number(r.from_pouring) !== 1;
    const patch: Row = {};
    if (typed) {
      patch.estimated_pieces = cleanInt(b.estimated_pieces ?? r.estimated_pieces, "Estimated pieces", 0, LIMITS.pieces);
      patch.mould_count = cleanInt(b.mould_count === undefined ? r.mould_count : b.mould_count, "Moulds poured", 1, LIMITS.moulds, true);
      patch.heat_no = cleanCode(b.heat_no ?? r.heat_no, "Heat number", 40);
      patch.pattern_code = cleanCode(b.pattern_code ?? r.pattern_code, "Pattern", 40);
      patch.cap = patch.estimated_pieces;
    }
    const cap = typed ? (patch.cap as number) : num(r.cap);
    const counts = countsOf(c, b, cap, r.part_no, parseRejects(r.rejects).map((x) => x.reason), r.override_reason ?? "");
    const { over, ...fields } = counts;
    if (b.shakeout !== undefined) {
      const s = shakeoutDate(c, b);
      patch.shakeout_at = s.shakeout_at;
    }
    if (b.operator !== undefined) patch.operator = text(b.operator, 80);
    const row = { ...patch, ...fields, override_reason: over ? fields.override_reason : null, override_by: over ? (fields.override_reason === r.override_reason ? r.override_by : c.me.name) : null };
    await c.db("PATCH", "casting_lots", `?id=eq.${q(r.id)}`, { ...row, updated_at: now(), updated_by: c.me.name });
    await c.audit("lots.update", r.lot_id, { ...row, was: { recovered: r.recovered_pieces, rejected: r.rejected_pieces, estimated: r.estimated_pieces } });
    return { lot_id: r.lot_id };
  },

  /** Close a lot: its count is final. */
  async "lots.close"(c, b) {
    c.need("lots.approve");
    const r = await mustLot(c.db, b);
    if (r.status === "closed") return { ok: true };
    const note = text(b.note, 300);
    await c.db("PATCH", "casting_lots", `?id=eq.${q(r.id)}`, { status: "closed", closed_at: now(), closed_by: c.me.name, updated_at: now(), updated_by: c.me.name });
    await c.audit("lots.close", r.lot_id, { note, recovered: r.recovered_pieces, rejected: r.rejected_pieces });
    return { ok: true };
  },

  async "lots.reopen"(c, b) {
    c.need("lots.approve");
    const r = await mustLot(c.db, b);
    if (r.status !== "closed") return { ok: true };
    const note = text(b.note, 300);
    if (!note) throw fail(400, "Say why the lot is reopened.");
    await c.db("PATCH", "casting_lots", `?id=eq.${q(r.id)}`, { status: "open", closed_at: null, closed_by: null, updated_at: now(), updated_by: c.me.name });
    await c.audit("lots.reopen", r.lot_id, { note, was_closed_by: r.closed_by, was_closed_at: r.closed_at });
    return { ok: true };
  },

  /** Delete an open lot made by mistake. Later stages may already use it, so this needs a manager and a reason. */
  async "lots.remove"(c, b) {
    c.need("lots.approve");
    const r = await mustLot(c.db, b);
    if (r.status === "closed") throw fail(400, `${r.lot_id} is closed. Reopen it first.`);
    const note = text(b.note, 300);
    if (!note) throw fail(400, "Say why the lot is deleted.");
    await c.db("DELETE", "casting_lots", `?id=eq.${q(r.id)}`);
    await c.audit("lots.remove", r.lot_id, { note, pour: r.pour_id, part: r.part_no, recovered: r.recovered_pieces, rejected: r.rejected_pieces });
    return { ok: true };
  },

  /** Casting lots over a date range, with filters. */
  async "lots.list"(c, b) {
    c.need("lots.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const alertPct = alertPctOf(c.settings);
    const part = codeKey(text(b.part, 60));
    const heat = codeKey(text(b.heat, 40));
    const pour = codeKey(text(b.pour, 40));
    const status = text(b.status, 10);
    const rows = (await lotsBetween(c.db, from, to))
      .map((r) => lotOut(r, alertPct))
      .filter(
        (l) =>
          (!part || codeKey(l.part_no) === part) &&
          (!heat || codeKey(l.heat_no) === heat) &&
          (!pour || codeKey(l.pour_id) === pour) &&
          (!status || (status === "low" ? l.low : status === "typed" ? l.typed : l.status === status)),
      )
      .sort(sortLots);
    return { from, to, alertPct, rows };
  },

  /** Estimated against actual per lot, part and day, the recovery % trend and the loss by reason. */
  async "recon.get"(c, b) {
    c.need("lots.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const alertPct = alertPctOf(c.settings);
    const part = codeKey(text(b.part, 60));
    const lots = (await lotsBetween(c.db, from, to))
      .map((r) => lotOut(r, alertPct))
      .filter((l) => !part || codeKey(l.part_no) === part)
      .sort(sortLots);
    const estimated = lots.reduce((s, l) => s + l.estimated_pieces, 0);
    const recovered = lots.reduce((s, l) => s + l.recovered_pieces, 0);
    return {
      from,
      to,
      alertPct,
      lots,
      by_lot: byLot(lots, alertPct),
      by_part: byPart(lots, alertPct),
      by_day: byDay(lots, alertPct),
      loss: lossByReason(lots),
      totals: { lots: lots.length, estimated, recovered, rejected: lots.reduce((s, l) => s + l.rejected_pieces, 0), unaccounted: lots.reduce((s, l) => s + l.unaccounted, 0), pct: recoveryPct(recovered, estimated), typed: lots.filter((l) => l.typed).length },
    };
  },
};

// ---- read API v1: casting lots for Fettling, Heat Treatment, Quality and WIP ----
const readShape = (l: Lot) => ({
  lot_id: l.lot_id,
  date: l.date,
  pour_id: l.pour_id,
  heat_no: l.heat_no,
  pattern_code: l.pattern_code,
  pair_group_id: l.pair_group_id,
  part_no: l.part_no,
  estimated_pieces: l.estimated_pieces,
  recovered_pieces: l.recovered_pieces,
  rejected_pieces: l.rejected_pieces,
  status: l.status,
});
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Casting lots made between from and to (production dates of the shakeout; default today; at most 92 days). */
  async casting_lots(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.readDays);
    return (await lotsBetween(c.db, from, to)).map((r) => readShape(lotOut(r, alertPctOf(c.settings)))).sort((a, b) => (a.date === b.date ? a.lot_id.localeCompare(b.lot_id) : a.date.localeCompare(b.date)));
  },
  /** One casting lot, with its mould count and notes. */
  async casting_lot(c, p) {
    const id = text(p.get("lot_id"), 40);
    if (!id) throw fail(400, "lot_id is required.");
    const r = await lotByLotId(c.db, id);
    if (!r) throw fail(404, `No casting lot ${id}.`);
    const l = lotOut(r, alertPctOf(c.settings));
    return { ...readShape(l), mould_count: l.mould_count, notes: l.notes };
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const alertPct = alertPctOf(c.settings);
  const lots = (await all(c.db, "casting_lots", `?date=eq.${q(date)}`)).map((r) => lotOut(r, alertPct));
  const estimated = lots.reduce((s, l) => s + l.estimated_pieces, 0);
  const recovered = lots.reduce((s, l) => s + l.recovered_pieces, 0);
  const rejected = lots.reduce((s, l) => s + l.rejected_pieces, 0);
  const pct = recoveryPct(recovered, estimated);
  const low = lots.filter((l) => l.low);
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const l of low.slice(0, 5)) alerts.push({ text: `Lot ${l.lot_id} (${l.part_no}) recovered ${l.recovery_pct}% of the estimate`, level: "warn" });
  if (low.length > 5) alerts.push({ text: `${low.length - 5} more lot(s) under ${alertPct}% recovery today`, level: "warn" });
  const typed = lots.filter((l) => l.typed).length;
  if (typed) alerts.push({ text: `${typed} lot(s) today were typed, not taken from Pouring`, level: "info" });
  return {
    asOf: now(),
    kpis: [
      { label: "Recovered pieces today", value: recovered },
      { label: "Rejected at shakeout today", value: rejected, tone: rejected ? ("warn" as const) : ("good" as const) },
      ...(pct !== null ? [{ label: "Recovery today", value: pct, unit: "%", target: alertPct, tone: pct < alertPct ? ("warn" as const) : ("good" as const), hint: "recovered ÷ estimated pieces" }] : []),
      { label: "Casting lots today", value: lots.length },
      { label: "Lots under recovery target", value: low.length, tone: low.length ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
    facts: {
      date,
      recovered_pieces_today: recovered,
      recovery_by_part: byPart(lots, alertPct)
        .slice(0, 200)
        .map((p) => ({ key: p.key, value: p.recovered, pieces: p.estimated })),
    },
  };
}

export default serve({
  id: "shakeout-recovery",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["casting_lots"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "cooling_hours") return String(cleanInt(v, "Cooling time (hours)", 0, LIMITS.coolingHours));
    if (key === "recovery_alert_pct") return String(cleanInt(v, "Recovery alert (%)", 0, 100));
    if (key === "schedule_days") return String(cleanInt(v, "Schedule looks back (days)", 1, LIMITS.scheduleDays));
    if (key === "require_pour_link") return v === "1" ? "1" : "0";
    if (key === "reject_reasons") {
      const l = parseList(v);
      if (!l.length) throw fail(400, "Keep at least one reject reason.");
      return l.join(", ");
    }
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

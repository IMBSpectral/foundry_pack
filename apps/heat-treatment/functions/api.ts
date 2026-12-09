// Heat Treatment (Foundry OS app 13). Accounts, roles, audit, suite sign-in, the read API, EC2 and the local copy
// of approved parts come from the shared kit (functions/_kit).
//
// Optional links (the app works without them; a typed lot is allowed when a link is missing):
// - Shakeout & Recovery (11): RECOVERY_URL, RECOVERY_READ_KEY, RECOVERY_ANON_KEY → casting lots and recovered pieces
//   (read "casting_lots" ?from&to, and "casting_lot" ?lot_id).
// - Fettling (12): FETTLING_URL, FETTLING_READ_KEY, FETTLING_ANON_KEY → cleaned pieces of a fettled lot
//   (read "fettling" ?from&to, and "lot_cleaned" ?lot_id).
// - Product & Engineering (02): PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY → part routes (read "parts"),
//   which say whether a part needs heat treatment.
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  addDays,
  cleanCode,
  cleanCompletion,
  cleanCycles,
  cleanDate,
  cleanInt,
  cleanLots,
  cleanRange,
  codeKey,
  cyclesOf,
  dayConfig,
  nextBatchId,
  parseList,
  PERMS,
  piecesAvailable,
  piecesTaken,
  productionDate,
  ROLES,
  routeHasFettling,
  SETTINGS,
  sourcePieces,
  STATUSES,
  tempDeviation,
  treatedByPart,
  treatedPieces,
  treatmentNeed,
  type LoadLine,
  type Need,
  type Status,
} from "./_shared/model.ts";

/** Approved parts (with routes) from Product & Engineering. */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", table: "part_refs", refOf: (r) => String(r.part_no ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const furnacesOf = (s: Record<string, string>) => parseList(s.furnaces);

// ---- links to other apps (short timeouts; "not connected" is never shown as 0) ----
type Link<T> = { data: T | null; connected: boolean; error: string | null };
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
const state = (l: Link<unknown>) => ({ connected: l.connected, error: l.error });

// ---- part routes ----
async function partNeeds(db: Db) {
  const { items, state: st } = await readMaster(db, PARTS);
  const map = new Map<string, Row>();
  for (const p of items) map.set(masterKey(String(p.part_no ?? "")), p);
  const need = (part: string): Need => {
    if (!part) return "unknown";
    const p = map.get(masterKey(part));
    return p ? treatmentNeed(p.route) : "unknown";
  };
  const fettlingFirst = (part: string) => {
    const p = map.get(masterKey(part));
    return !!p && routeHasFettling(p.route);
  };
  return { need, fettlingFirst, state: st };
}

// ---- shapes ----
function lotLineOut(r: Row) {
  return {
    lot_id: r.lot_id as string,
    part_no: (r.part_no ?? "") as string,
    pieces: Number(r.pieces) || 0,
    weight_kg: num(r.weight_kg),
    from_link: Number(r.from_link) === 1,
    source_pieces: num(r.source_pieces),
    source_stage: (r.source_stage || null) as string | null,
  };
}
function batchOut(b: Row, lines: Row[]) {
  const lots = lines.map(lotLineOut).sort((a, c) => a.lot_id.localeCompare(c.lot_id, undefined, { numeric: true }));
  const status = (STATUSES.includes(b.status) ? b.status : "loaded") as Status;
  const set = num(b.set_temp_c);
  const actual = num(b.actual_temp_c);
  return {
    id: b.id as string,
    batch_id: b.batch_id as string,
    date: b.date as string,
    furnace: (b.furnace ?? "") as string,
    cycle: (b.cycle ?? "") as string,
    process: (b.process ?? "") as string,
    set_temp_c: set,
    soak_min: num(b.soak_min),
    cooling: (b.cooling ?? "") as string,
    status,
    actual_temp_c: actual,
    temp_deviation: tempDeviation(set, actual),
    actual_soak_min: num(b.actual_soak_min),
    cooling_actual: (b.cooling_actual ?? "") as string,
    start_at: (b.start_at || null) as string | null,
    end_at: (b.end_at || null) as string | null,
    operator: (b.operator ?? "") as string,
    notes: (b.notes ?? "") as string,
    result_note: (b.result_note ?? "") as string,
    done_date: (b.done_date || null) as string | null,
    completed_at: (b.completed_at || null) as string | null,
    completed_by: (b.completed_by ?? "") as string,
    lots,
    pieces: lots.reduce((s, l) => s + l.pieces, 0),
    weight_kg: lots.some((l) => l.weight_kg !== null) ? lots.reduce((s, l) => s + (l.weight_kg ?? 0), 0) : null,
    treated_pieces: treatedPieces(status, lots),
    by: (b.updated_by || b.created_by_name || "") as string,
    created_at: b.created_at ?? null,
  };
}
type Batch = ReturnType<typeof batchOut>;

function group(rows: Row[], key: string) {
  const m = new Map<string, Row[]>();
  for (const r of rows) m.set(r[key], [...(m.get(r[key]) ?? []), r]);
  return m;
}
async function withLots(db: Db, batches: Row[], from?: string, to?: string): Promise<Batch[]> {
  if (!batches.length) return [];
  // Lot lines carry the batch's date, so a date range fetches them in one go.
  const lines = from && to ? await all(db, "batch_lots", `?date=gte.${q(from)}&date=lte.${q(to)}`) : (await Promise.all(batches.map((b) => all(db, "batch_lots", `?batch_id=eq.${q(b.batch_id)}`)))).flat();
  const byBatch = group(lines, "batch_id");
  return batches.map((b) => batchOut(b, byBatch.get(b.batch_id) ?? [])).sort((a, c) => (a.date === c.date ? a.batch_id.localeCompare(c.batch_id) : a.date.localeCompare(c.date)));
}
async function batchesBetween(db: Db, from: string, to: string) {
  return withLots(db, await all(db, "batches", `?date=gte.${q(from)}&date=lte.${q(to)}`), from, to);
}
async function mustBatch(db: Db, id: unknown) {
  const batch_id = text(id, 40);
  const b = ((await db("GET", "batches", `?batch_id=eq.${q(batch_id)}`)) as Row[])[0];
  if (!b) throw fail(404, `There is no treatment batch ${batch_id}.`);
  return b;
}

/** Every load line of a lot, with its batch's status. */
async function loadLinesOf(db: Db, lotKey: string): Promise<LoadLine[]> {
  const lines = await all(db, "batch_lots", `?lot_key=eq.${q(lotKey)}`);
  const ids = [...new Set(lines.map((l) => String(l.batch_id)))];
  const st = new Map<string, Status>();
  for (const id of ids) {
    const b = ((await db("GET", "batches", `?batch_id=eq.${q(id)}`)) as Row[])[0];
    if (b) st.set(id, b.status as Status);
  }
  return lines.filter((l) => st.has(l.batch_id)).map((l) => ({ batch_id: l.batch_id, lot_key: l.lot_key, pieces: Number(l.pieces) || 0, status: st.get(l.batch_id)! }));
}

// ---- one casting lot: where it came from and how many pieces are free ----
type LotCheck = {
  lot_id: string;
  lot_key: string;
  /** "linked": found in Shakeout & Recovery; "missing": Recovery is connected but doesn't have it; "typed": no Recovery link or it couldn't be reached. */
  found: "linked" | "missing" | "typed";
  recovery: { connected: boolean; error: string | null };
  fettling: { connected: boolean; error: string | null };
  part_no: string;
  lot_date: string | null;
  recovered: number | null;
  cleaned: number | null;
  fettled: boolean | null;
  source_pieces: number | null;
  source_stage: "fettling" | "recovery" | null;
  taken: number;
  available: number | null;
  need: Need;
  warnings: string[];
};
async function checkLot(db: Db, lotIdIn: unknown, exceptBatch?: string, parts?: Awaited<ReturnType<typeof partNeeds>>): Promise<LotCheck> {
  const lot_id = cleanCode(lotIdIn, "Lot ID", 40);
  const lot_key = codeKey(lot_id);
  const [rec, fet, lines, pn] = await Promise.all([
    link<Row>("RECOVERY", "casting_lot", { lot_id }),
    link<Row>("FETTLING", "lot_cleaned", { lot_id }),
    loadLinesOf(db, lot_key),
    parts ? Promise.resolve(parts) : partNeeds(db),
  ]);
  const taken = piecesTaken(lines, lot_key, exceptBatch);
  const warnings: string[] = [];
  const recMissing = rec.connected && (rec.error ? NOT_FOUND.test(rec.error) : !rec.data || !rec.data.lot_id);
  const recovery = { connected: rec.connected, error: recMissing ? null : rec.error };
  const base = { lot_id, lot_key, recovery, fettling: state(fet), taken, warnings };
  if (!rec.connected || recovery.error || recMissing) {
    if (recovery.error) warnings.push(`Shakeout & Recovery couldn't be reached (${recovery.error}).`);
    return { ...base, found: recMissing ? "missing" : "typed", part_no: "", lot_date: null, recovered: null, cleaned: null, fettled: null, source_pieces: null, source_stage: null, available: null, need: "unknown" };
  }
  const lot = rec.data as Row;
  const part_no = String(lot.part_no ?? "");
  const recovered = Math.max(0, Number(lot.recovered_pieces) || 0);
  let cleaned: number | null = null;
  let fettled: boolean | null = null;
  if (fet.connected && !fet.error && fet.data) {
    cleaned = Math.max(0, Number(fet.data.cleaned_pieces) || 0);
    fettled = cleaned + Math.max(0, Number(fet.data.rejected_pieces) || 0) > 0;
  } else if (fet.connected && fet.error && NOT_FOUND.test(fet.error)) {
    fettled = false;
  } else if (fet.connected && !fet.error) {
    fettled = false;
  }
  if (fet.connected && fet.error && fettled === null) {
    // Fettling is linked but didn't answer: the lot may have fewer cleaned than recovered pieces, so don't guess.
    warnings.push(`Fettling couldn't be reached (${fet.error}). Try again before loading this lot.`);
    return { ...base, found: "linked", part_no, lot_date: String(lot.date ?? "") || null, recovered, cleaned: null, fettled: null, source_pieces: null, source_stage: null, available: null, need: pn.need(part_no) };
  }
  const src = sourcePieces({ recovered, cleaned, fettled: !!fettled });
  if (!fettled && fet.connected && pn.fettlingFirst(part_no)) warnings.push(`Lot ${lot_id} hasn't been through Fettling yet; recovered pieces are used.`);
  if (!fet.connected) warnings.push("Fettling isn't connected; recovered pieces are used.");
  const need = pn.need(part_no);
  if (need === "not_required") warnings.push(`Part ${part_no} doesn't need heat treatment (its route in Product & Engineering).`);
  return { ...base, found: "linked", part_no, lot_date: String(lot.date ?? "") || null, recovered, cleaned, fettled, source_pieces: src.pieces, source_stage: src.stage, available: piecesAvailable(src.pieces, taken), need };
}

// ---- save a batch ----
async function resolveLots(c: Ctx, lotsIn: unknown, exceptBatch?: string) {
  const lots = cleanLots(lotsIn);
  const parts = await partNeeds(c.db);
  const out: Row[] = [];
  for (const l of lots) {
    const chk = await checkLot(c.db, l.lot_id, exceptBatch, parts);
    if (chk.found === "linked") {
      if (chk.available === null) throw fail(400, chk.warnings[0] ?? `The pieces of lot ${l.lot_id} couldn't be worked out. Try again.`);
      if (l.pieces > chk.available)
        throw fail(400, `Lot ${l.lot_id} has ${chk.available} piece(s) free for treatment (${chk.source_pieces} ${chk.source_stage === "fettling" ? "cleaned" : "recovered"}, ${chk.taken} already in other batches). You entered ${l.pieces}.`);
      out.push({ lot_id: l.lot_id, lot_key: chk.lot_key, part_no: chk.part_no || l.part_no, pieces: l.pieces, weight_kg: l.weight_kg, from_link: 1, source_pieces: chk.source_pieces, source_stage: chk.source_stage });
      continue;
    }
    if (c.settings.require_lot_link === "1")
      throw fail(400, chk.found === "missing" ? `${l.lot_id} isn't a casting lot in Shakeout & Recovery.` : chk.recovery.error ? `Shakeout & Recovery couldn't be reached, and Settings say lots must come from it. Try again.` : "Shakeout & Recovery isn't connected, and Settings say lots must come from it.");
    if (!l.part_no) throw fail(400, `Lot ${l.lot_id} isn't in Shakeout & Recovery, so type its part number.`);
    out.push({ lot_id: l.lot_id, lot_key: chk.lot_key, part_no: l.part_no, pieces: l.pieces, weight_kg: l.weight_kg, from_link: 0, source_pieces: null, source_stage: null });
  }
  return out;
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: batches loaded that day, batches still in a furnace, and what was treated. */
  async "day.get"(c, b) {
    c.need("treatment.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const [loadedOn, doneOn, inFurnace] = await Promise.all([
      all(c.db, "batches", `?date=eq.${q(date)}`),
      all(c.db, "batches", `?done_date=eq.${q(date)}`),
      all(c.db, "batches", `?status=eq.loaded`),
    ]);
    const ids = new Map<string, Row>();
    for (const r of [...loadedOn, ...doneOn, ...inFurnace]) ids.set(r.batch_id, r);
    const list = await withLots(c.db, [...ids.values()]);
    const day = list.filter((x) => x.date === date);
    const finished = list.filter((x) => x.done_date === date && x.status !== "loaded");
    const open = list.filter((x) => x.status === "loaded");
    const done = finished.filter((x) => x.status === "done");
    return {
      date,
      today,
      batches: day,
      in_furnace: open,
      finished,
      parts: treatedByPart(done),
      stats: {
        batches_loaded: day.length,
        pieces_loaded: day.reduce((s, x) => s + x.pieces, 0),
        treated_pieces: done.reduce((s, x) => s + x.treated_pieces, 0),
        batches_done: done.length,
        batches_failed: finished.filter((x) => x.status === "failed").length,
        in_furnace: open.length,
      },
    };
  },

  /** What the load form offers: furnaces, cycle recipes, and recent casting lots with the pieces still free. */
  async options(c) {
    c.need("treatment.view");
    const today = todayOf(c.settings);
    const days = cleanInt(c.settings.lot_days, "Lot days", 1, 92, true) ?? 30;
    const from = addDays(today, -(days - 1));
    const [rec, fet, parts, lines, batches] = await Promise.all([
      link<Row[]>("RECOVERY", "casting_lots", { from, to: today }),
      link<Row[]>("FETTLING", "fettling", { from, to: today }),
      partNeeds(c.db),
      all(c.db, "batch_lots", `?date=gte.${q(addDays(from, -7))}`),
      all(c.db, "batches", `?date=gte.${q(addDays(from, -7))}`),
    ]);
    const st = new Map(batches.map((x) => [x.batch_id as string, x.status as Status]));
    const load: LoadLine[] = lines.filter((l) => st.has(l.batch_id)).map((l) => ({ batch_id: l.batch_id, lot_key: l.lot_key, pieces: Number(l.pieces) || 0, status: st.get(l.batch_id)! }));
    const fetOk = fet.connected && !fet.error && Array.isArray(fet.data);
    const cleanedBy = new Map<string, { cleaned: number; rejected: number }>();
    if (fetOk)
      for (const r of fet.data as Row[]) {
        const k = codeKey(String(r.lot_id ?? ""));
        const t = cleanedBy.get(k) ?? { cleaned: 0, rejected: 0 };
        t.cleaned += Math.max(0, Number(r.cleaned_pieces) || 0);
        t.rejected += Math.max(0, Number(r.rejected_pieces) || 0);
        cleanedBy.set(k, t);
      }
    const lots =
      rec.connected && !rec.error && Array.isArray(rec.data)
        ? (rec.data as Row[])
            .filter((l) => l.lot_id)
            .map((l) => {
              const lot_key = codeKey(String(l.lot_id));
              const f = cleanedBy.get(lot_key);
              const fettled = fetOk ? !!f && f.cleaned + f.rejected > 0 : null;
              const recovered = Math.max(0, Number(l.recovered_pieces) || 0);
              const src = fet.connected && !fetOk ? null : sourcePieces({ recovered, cleaned: f ? f.cleaned : fetOk ? 0 : null, fettled: !!fettled });
              const taken = piecesTaken(load, lot_key);
              const part_no = String(l.part_no ?? "");
              return {
                lot_id: String(l.lot_id),
                date: String(l.date ?? ""),
                part_no,
                heat_no: String(l.heat_no ?? ""),
                recovered,
                cleaned: f ? f.cleaned : fetOk ? 0 : null,
                fettled,
                source_pieces: src?.pieces ?? null,
                source_stage: src?.stage ?? null,
                taken,
                available: src ? piecesAvailable(src.pieces, taken) : null,
                need: parts.need(part_no),
              };
            })
            .sort((a, b) => b.date.localeCompare(a.date) || a.lot_id.localeCompare(b.lot_id, undefined, { numeric: true }))
        : [];
    return {
      today,
      from,
      furnaces: furnacesOf(c.settings),
      cycles: cyclesOf(c.settings),
      lots,
      recovery: state(rec),
      fettling: state(fet),
      parts: parts.state,
      requireLotLink: c.settings.require_lot_link === "1",
    };
  },

  /** One lot's pieces (for the load form when a lot is typed or picked). */
  async "lots.check"(c, b) {
    c.need("treatment.view");
    return { lot: await checkLot(c.db, b.lot_id, text(b.batch_id, 40) || undefined) };
  },

  async "parts.sync"(c) {
    c.need("treatment.edit");
    return { state: await syncMaster(c.db, PARTS) };
  },

  async "batches.get"(c, b) {
    c.need("treatment.view");
    const r = await mustBatch(c.db, b.batch_id);
    const [batch] = await withLots(c.db, [r]);
    const parts = await partNeeds(c.db);
    return { batch: { ...batch, lots: batch.lots.map((l) => ({ ...l, need: parts.need(l.part_no) })) } };
  },

  /** Load a new batch, or change a loaded one (furnace, cycle, lots). The cycle's set values are copied onto it. */
  async "batches.save"(c, b) {
    c.need("treatment.edit");
    const ex = b.batch_id ? await mustBatch(c.db, b.batch_id) : null;
    if (ex && ex.status !== "loaded") throw fail(400, `Batch ${ex.batch_id} is ${ex.status}. Reopen it before changing it.`);
    const furnaces = furnacesOf(c.settings);
    const furnace = cleanCode(b.furnace, "Furnace", 40);
    if (furnaces.length && !furnaces.some((f) => codeKey(f) === codeKey(furnace)) && codeKey(furnace) !== codeKey(ex?.furnace ?? "")) throw fail(400, `Furnace must be one of: ${furnaces.join(", ")}.`);
    const cycleName = required(b.cycle, "Cycle", 40);
    const cycle = cyclesOf(c.settings).find((x) => codeKey(x.name) === codeKey(cycleName));
    const keepCycle = ex && codeKey(ex.cycle) === codeKey(cycleName);
    if (!cycle && !keepCycle) throw fail(400, `${cycleName} isn't a cycle recipe. Pick one from the list (Admin → Settings has the recipes).`);
    // An unchanged cycle keeps the values copied when the batch was loaded.
    const cyc = keepCycle ? { name: ex!.cycle, process: ex!.process, temp_c: num(ex!.set_temp_c), soak_min: num(ex!.soak_min), cooling: ex!.cooling } : cycle!;
    const date = ex ? (ex.date as string) : b.date ? cleanDate(b.date, "Batch date") : todayOf(c.settings);
    const notes = text(b.notes, 1000);
    const lots = await resolveLots(c, b.lots, ex?.batch_id);
    const fields = { furnace, cycle: cyc.name, process: cyc.process, set_temp_c: cyc.temp_c, soak_min: cyc.soak_min, cooling: cyc.cooling, notes };
    const detail = { furnace, cycle: cyc.name, lots: lots.map((l) => ({ lot: l.lot_id, part: l.part_no, pieces: l.pieces, typed: !l.from_link })) };
    const writeLines = async (batch_id: string) => {
      for (const l of lots) await c.db("POST", "batch_lots", "", { ...l, part_key: codeKey(l.part_no), batch_id, date });
    };
    if (ex) {
      await c.db("PATCH", "batches", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now(), updated_by: c.me.name });
      for (const old of await all(c.db, "batch_lots", `?batch_id=eq.${q(ex.batch_id)}`)) await c.db("DELETE", "batch_lots", `?id=eq.${q(old.id)}`);
      await writeLines(ex.batch_id);
      await c.audit("batches.update", ex.batch_id, detail);
      return { batch_id: ex.batch_id };
    }
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "batches", `?date=eq.${q(date)}`)).map((r) => String(r.batch_id));
      const batch_id = nextBatchId(date, ids);
      try {
        await c.db("POST", "batches", "", { ...fields, batch_id, date, status: "loaded", created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
        continue;
      }
      await writeLines(batch_id);
      await c.audit("batches.create", batch_id, detail);
      return { batch_id };
    }
  },

  /** Finish a batch: done (its pieces are heat-treated) or failed (its pieces are free again for re-treatment). */
  async "batches.complete"(c, b) {
    c.need("treatment.edit");
    const ex = await mustBatch(c.db, b.batch_id);
    if (ex.status !== "loaded") throw fail(400, `Batch ${ex.batch_id} is already ${ex.status}.`);
    const { tz, startHour } = dayConfig(c.settings);
    const v = cleanCompletion(b, tz);
    const done_date = productionDate(Date.parse(v.end_at), tz, startHour);
    await c.db("PATCH", "batches", `?id=eq.${q(ex.id)}`, {
      status: v.status,
      actual_temp_c: v.actual_temp_c,
      actual_soak_min: v.actual_soak_min,
      cooling_actual: v.cooling_actual,
      start_at: v.start_at,
      end_at: v.end_at,
      operator: v.operator,
      result_note: v.note,
      done_date,
      completed_at: now(),
      completed_by: c.me.name,
      updated_at: now(),
      updated_by: c.me.name,
    });
    await c.audit(v.status === "done" ? "batches.done" : "batches.failed", ex.batch_id, { ...v, done_date });
    return { ok: true };
  },

  /** Put a done or failed batch back to loaded (a mistake). A failed batch's pieces must still be free. */
  async "batches.reopen"(c, b) {
    c.need("treatment.approve");
    const ex = await mustBatch(c.db, b.batch_id);
    if (ex.status === "loaded") return { ok: true };
    const note = required(b.note, "A reason", 300);
    if (ex.status === "failed") {
      const parts = await partNeeds(c.db);
      for (const l of await all(c.db, "batch_lots", `?batch_id=eq.${q(ex.batch_id)}`)) {
        if (Number(l.from_link) !== 1) continue;
        const chk = await checkLot(c.db, l.lot_id, ex.batch_id, parts);
        if (chk.available !== null && Number(l.pieces) > chk.available) throw fail(400, `Lot ${l.lot_id}'s pieces have been loaded into another batch since this one failed (${chk.available} free, this batch had ${l.pieces}).`);
      }
    }
    await c.db("PATCH", "batches", `?id=eq.${q(ex.id)}`, { status: "loaded", done_date: null, completed_at: null, completed_by: null, updated_at: now(), updated_by: c.me.name });
    await c.audit("batches.reopen", ex.batch_id, { note, was: ex.status, was_completed_by: ex.completed_by, was_completed_at: ex.completed_at });
    return { ok: true };
  },

  /** Delete a loaded batch (loaded by mistake). Its pieces are free again. */
  async "batches.remove"(c, b) {
    c.need("treatment.approve");
    const ex = await mustBatch(c.db, b.batch_id);
    if (ex.status !== "loaded") throw fail(400, `Batch ${ex.batch_id} is ${ex.status}. Reopen it first.`);
    const note = required(b.note, "A reason", 300);
    const lines = await all(c.db, "batch_lots", `?batch_id=eq.${q(ex.batch_id)}`);
    for (const l of lines) await c.db("DELETE", "batch_lots", `?id=eq.${q(l.id)}`);
    await c.db("DELETE", "batches", `?id=eq.${q(ex.id)}`);
    await c.audit("batches.remove", ex.batch_id, { note, furnace: ex.furnace, cycle: ex.cycle, lots: lines.map((l) => ({ lot: l.lot_id, pieces: l.pieces })) });
    return { ok: true };
  },

  /** Batch-wise cycle history over a date range (treatment reports). */
  async "records.list"(c, b) {
    c.need("treatment.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const furnace = codeKey(text(b.furnace, 40));
    const cycle = codeKey(text(b.cycle, 40));
    const part = codeKey(text(b.part, 60));
    const lot = codeKey(text(b.lot, 40));
    const status = text(b.status, 10);
    const rows = (await batchesBetween(c.db, from, to)).filter(
      (r) =>
        (!furnace || codeKey(r.furnace) === furnace) &&
        (!cycle || codeKey(r.cycle) === cycle) &&
        (!status || r.status === status) &&
        (!part || r.lots.some((l) => codeKey(l.part_no) === part)) &&
        (!lot || r.lots.some((l) => codeKey(l.lot_id) === lot)),
    );
    return { from, to, rows, parts: treatedByPart(rows), furnaces: furnacesOf(c.settings), cycles: cyclesOf(c.settings).map((x) => x.name) };
  },
};

// ---- read API v1 ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Treatment batches loaded between from and to (production dates; default today). treated_pieces is 0 unless done. */
  async batches(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings));
    return (await batchesBetween(c.db, from, to)).map((b) => ({
      batch_id: b.batch_id,
      date: b.date,
      furnace: b.furnace,
      cycle: b.cycle,
      status: b.status,
      lots: b.lots.map((l) => ({ lot_id: l.lot_id, part_no: l.part_no, pieces: l.pieces })),
      treated_pieces: b.treated_pieces,
    }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [doneRows, openRows] = await Promise.all([all(c.db, "batches", `?done_date=eq.${q(date)}`), all(c.db, "batches", `?status=eq.loaded`)]);
  const finished = await withLots(c.db, doneRows);
  const done = finished.filter((b) => b.status === "done");
  const failed = finished.filter((b) => b.status === "failed");
  const treated = done.reduce((s, b) => s + b.treated_pieces, 0);
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  const old = openRows.filter((b) => String(b.date) < addDays(date, -1)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const b of old.slice(0, 5)) alerts.push({ text: `Batch ${b.batch_id} (${b.furnace}) loaded on ${b.date} isn't completed yet`, level: "warn" });
  if (old.length > 5) alerts.push({ text: `${old.length - 5} more batch(es) from earlier days aren't completed`, level: "warn" });
  for (const b of failed.slice(0, 3)) alerts.push({ text: `Batch ${b.batch_id} failed today${b.result_note ? `: ${b.result_note}` : ""}`, level: "bad" });
  return {
    asOf: now(),
    kpis: [
      { label: "Heat-treated pieces today", value: treated },
      { label: "Batches done today", value: done.length },
      { label: "Batches failed today", value: failed.length, tone: failed.length ? ("bad" as const) : ("good" as const) },
      { label: "Batches in a furnace", value: openRows.length },
    ],
    alerts,
    facts: { date, treated_pieces_today: treated },
  };
}

export default serve({
  id: "heat-treatment",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["batches", "batch_lots", "part_refs"],
  setting(key, value) {
    const v = typeof value === "string" ? value.trim() : value;
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "lot_days") return String(cleanInt(v, "Days of casting lots to offer", 1, 92));
    if (key === "require_lot_link") return v === "1" ? "1" : "0";
    if (key === "furnaces") {
      const l = parseList(String(v ?? ""));
      if (!l.length) throw fail(400, "Keep at least one treatment furnace.");
      for (const f of l) cleanCode(f, "Furnace", 40);
      return l.join(", ");
    }
    if (key === "cycles") return JSON.stringify(cleanCycles(v));
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});


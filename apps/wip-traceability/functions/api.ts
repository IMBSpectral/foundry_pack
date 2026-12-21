// WIP & Traceability (Foundry OS app 16). Accounts, roles, audit, suite sign-in, the read API, EC2 and cron come
// from the shared kit (functions/_kit). This app reads every other app and keeps a copy (table source_cache),
// refreshed on demand and by cron; it stores nothing else but notes and "on watch" marks.
//
// Optional links (each <PREFIX>_URL, <PREFIX>_READ_KEY, <PREFIX>_ANON_KEY):
// - POURING (10) "pours", RECOVERY (11) "casting_lots", FETTLING (12) "fettling", TREATMENT (13) "batches",
//   QUALITY (14) "inspection_lots", MACHINING (15) "jobs", DISPATCH (17) "fg_stock" and "dispatches".
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";

/** A dispatch line that names the FG lots it was picked from becomes one row per lot, so it traces to its lot. */
function splitByLot(r: Row): Row[] {
  const lots = Array.isArray(r.lots) ? (r.lots as Row[]).filter((l) => l && l.fg_lot_id && Number(l.pieces) > 0) : [];
  if (!lots.length || r.fg_lot_id) return [r];
  const { lots: _drop, ...rest } = r;
  return lots.map((l) => ({ ...rest, fg_lot_id: String(l.fg_lot_id), pieces: Number(l.pieces) }));
}
import {
  addDays,
  cleanCode,
  cleanDate,
  cleanInt,
  dayConfig,
  daysBetween,
  dispatchesOfPart,
  emptySnapshot,
  genealogy,
  genealogyOut,
  hasFgMovements,
  indexSnapshot,
  key,
  LIMITS,
  PERMS,
  productionDate,
  ROLES,
  search,
  SETTINGS,
  SOURCES,
  STAGES,
  summary,
  windows,
  wipByStage,
  type Snapshot,
} from "./_shared/model.ts";

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const syncDays = (s: Record<string, string>) => Math.min(LIMITS.syncDaysMax, Math.max(1, Number(s.sync_days) || 60));
const syncMinutes = (s: Record<string, string>) => Math.max(1, Number(s.sync_minutes) || 15);

type SourceState = { source: string; label: string; connected: boolean; count: number; synced_at: string | null; tried_at: string | null; error: string | null; from_date: string | null; to_date: string | null };

// ---- the copy ----
async function loadCache(db: Db) {
  const rows = await all(db, "source_cache");
  const snap = emptySnapshot();
  const states: SourceState[] = [];
  for (const s of SOURCES) {
    const r = rows.find((x) => x.source === s.key);
    let data: unknown = null;
    if (r?.data) {
      try {
        data = JSON.parse(r.data);
      } catch {}
    }
    (snap as Record<string, unknown>)[s.key] = Array.isArray(data) ? data : null;
    states.push({
      source: s.key,
      label: s.label,
      connected: r ? Number(r.connected) === 1 : !!process.env[`${s.prefix}_URL`],
      count: Number(r?.count) || 0,
      synced_at: r?.synced_at ?? null,
      tried_at: r?.tried_at ?? null,
      error: r?.error || null,
      from_date: r?.from_date ?? null,
      to_date: r?.to_date ?? null,
    });
  }
  const lastTried = states.reduce<string | null>((m, s) => (s.tried_at && (!m || s.tried_at > m) ? s.tried_at : m), null);
  const lastSynced = states.reduce<string | null>((m, s) => (s.synced_at && (!m || s.synced_at > m) ? s.synced_at : m), null);
  return { snap, states, rows, lastTried, lastSynced };
}

/** Read every source and refresh the copy. A source that fails keeps its last good copy and records the error. */
async function syncAll(db: Db, settings: Record<string, string>) {
  const today = todayOf(settings);
  const from = addDays(today, -(syncDays(settings) - 1));
  const existing = await all(db, "source_cache");
  const results = await Promise.all(
    SOURCES.map(async (s) => {
      const at = now();
      let data: Row[] | null = [];
      let error: string | null = null;
      try {
        if (s.ranged) {
          for (const w of windows(from, today)) {
            const part = await readModule<Row[]>(s.prefix, s.name, w);
            if (part === null) {
              data = null;
              break;
            }
            data.push(...(Array.isArray(part) ? part : []).flatMap((r) => (s.key === "dispatches" ? splitByLot(r) : [r])));
          }
        } else {
          const list = await readModule<Row[]>(s.prefix, s.name, s.params);
          data = list === null ? null : Array.isArray(list) ? list : [];
        }
      } catch (e: any) {
        error = String(e?.message ?? e).slice(0, 300);
      }
      const ex = existing.find((r) => r.source === s.key);
      const row: Row = error
        ? { connected: 1, tried_at: at, error }
        : data === null
          ? { connected: 0, data: null, count: 0, tried_at: at, error: null, synced_at: null, from_date: null, to_date: null }
          : { connected: 1, data: JSON.stringify(data), count: data.length, tried_at: at, synced_at: at, error: null, from_date: s.ranged ? from : null, to_date: s.ranged ? today : null };
      if (ex) await db("PATCH", "source_cache", `?id=eq.${q(ex.id)}`, row);
      else await db("POST", "source_cache", "", { source: s.key, ...row });
      return { source: s.key, connected: !!error || data !== null, count: data?.length ?? 0, error };
    }),
  );
  return { at: now(), from, to: today, results };
}

const isStale = (lastTried: string | null, settings: Record<string, string>) => !lastTried || Date.now() - Date.parse(lastTried) > syncMinutes(settings) * 60_000;
const anyLink = () => SOURCES.some((s) => !!process.env[`${s.prefix}_URL`]);

/** The copy, refreshed first when it has never been made. */
async function snapshot(db: Db, settings: Record<string, string>) {
  let c = await loadCache(db);
  if (anyLink() && (!c.lastTried || (c.snap.fg?.some((f) => !hasFgMovements(f)) && isStale(c.lastTried, settings)))) {
    await syncAll(db, settings);
    c = await loadCache(db);
  }
  return c;
}

// ---- watches and notes ----
const watchOut = (r: Row) => ({ id: r.id as string, lot_id: r.lot_id as string, note: r.note as string, active: Number(r.active) === 1, by: (r.by_name ?? "") as string, at: r.at as string, cleared_at: r.cleared_at ?? null, cleared_by: r.cleared_by ?? "", clear_note: r.clear_note ?? "" });
const noteOut = (r: Row) => ({ id: r.id as string, lot_id: r.lot_id as string, note: r.note as string, by: (r.by_name ?? "") as string, at: r.at as string });
const activeWatches = async (db: Db) => (await all(db, "watches", "?active=eq.1")).map(watchOut);

function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays: number) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : addDays(to, -6);
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** WIP by stage and part, the totals, lots with problems, lots on watch, and each source's state. */
  async overview(c) {
    c.need("wip.view");
    const today = todayOf(c.settings);
    const cache = await snapshot(c.db, c.settings);
    const idx = indexSnapshot(cache.snap);
    const wip = wipByStage(idx, today);
    const watches = await activeWatches(c.db);
    const flagged = [...idx.lotIds.values()]
      .map((id) => genealogy(id, idx, today))
      .filter((g) => g.flags.length)
      .map(summary)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 100);
    const warn = Number(c.settings.age_warn_days) || 7;
    return {
      today,
      wip,
      ageWarnDays: warn,
      old: wip.rows.filter((r) => r.age_days > warn).length,
      flagged,
      watches,
      sources: cache.states,
      lastSynced: cache.lastSynced,
      lastTried: cache.lastTried,
      stale: isStale(cache.lastTried, c.settings),
      lotsConnected: cache.snap.lots !== null,
      days: syncDays(c.settings),
    };
  },

  /** Read every source now. */
  async "sync.run"(c) {
    c.need("wip.view");
    const r = await syncAll(c.db, c.settings);
    await c.audit("sync.run", `${r.from}..${r.to}`, r.results.map((x) => `${x.source}:${x.error ? "error" : x.connected ? x.count : "not connected"}`).join(" "));
    return r;
  },

  /** Find lots by lot, heat, pour, part, or any record ID along the way (backwards from a dispatch too). */
  async "lots.search"(c, b) {
    c.need("wip.view");
    const qx = text(b.q, 60);
    if (!qx) throw fail(400, "Type a lot, heat, pour, part or dispatch.");
    const today = todayOf(c.settings);
    const cache = await snapshot(c.db, c.settings);
    const idx = indexSnapshot(cache.snap);
    const watched = new Set((await activeWatches(c.db)).map((w) => key(w.lot_id)));
    const r = search(qx, idx, today);
    return { ...r, lots: r.lots.map((l) => ({ ...l, watched: watched.has(key(l.lot_id)) })), lastSynced: cache.lastSynced };
  },

  /** Lots dated in a range, with filters (part, stage they're waiting at, problems only, on watch only). */
  async "lots.list"(c, b) {
    c.need("wip.view");
    const today = todayOf(c.settings);
    const { from, to } = cleanRange(b.from, b.to, today, LIMITS.syncDaysMax + 1);
    const cache = await snapshot(c.db, c.settings);
    const idx = indexSnapshot(cache.snap);
    const watched = new Set((await activeWatches(c.db)).map((w) => key(w.lot_id)));
    const part = key(text(b.part, 60));
    const stage = (STAGES as readonly string[]).includes(String(b.stage)) ? String(b.stage) : "";
    const rows = [...idx.lotIds.values()]
      .map((id) => ({ ...summary(genealogy(id, idx, today)), watched: false }))
      .map((l) => ({ ...l, watched: watched.has(key(l.lot_id)) }))
      .filter(
        (l) =>
          (!l.date || (l.date >= from && l.date <= to)) &&
          (!part || key(l.part_no) === part) &&
          (!stage || l.wip_stage === stage) &&
          (!b.flagged || l.flags.length > 0) &&
          (!b.watched || l.watched) &&
          (!b.in_wip || l.wip > 0),
      )
      .sort((a, b2) => b2.date.localeCompare(a.date) || a.lot_id.localeCompare(b2.lot_id));
    return { from, to, today, rows, lastSynced: cache.lastSynced, coverFrom: addDays(today, -(syncDays(c.settings) - 1)) };
  },

  /** One lot's genealogy, its watch and notes, and dispatches of its part that don't name a lot. */
  async "lots.get"(c, b) {
    c.need("wip.view");
    const lot_id = cleanCode(b.lot_id, "Lot ID", 40);
    const today = todayOf(c.settings);
    const cache = await snapshot(c.db, c.settings);
    const idx = indexSnapshot(cache.snap);
    const g = genealogy(lot_id, idx, today);
    const lk = key(lot_id);
    const [w, notes] = await Promise.all([all(c.db, "watches", `?lot_key=eq.${q(lk)}`), all(c.db, "lot_notes", `?lot_key=eq.${q(lk)}`)]);
    const known = idx.lotIds.has(lk);
    return {
      known,
      genealogy: g,
      watch: w.map(watchOut).filter((x) => x.active)[0] ?? null,
      watchHistory: w.map(watchOut).sort((a, b2) => b2.at.localeCompare(a.at)),
      notes: notes.map(noteOut).sort((a, b2) => b2.at.localeCompare(a.at)),
      partDispatches: g.part_no && g.fg_available + g.dispatched > 0 ? dispatchesOfPart(g.part_no, cache.snap).slice(0, 50) : [],
      sources: cache.states,
      lastSynced: cache.lastSynced,
    };
  },

  /** Put a lot on watch with a note (local only: other apps aren't blocked). */
  async "watch.set"(c, b) {
    c.need("wip.edit");
    const lot_id = cleanCode(b.lot_id, "Lot ID", 40);
    const note = required(b.note, "A note on why it's on watch", 500);
    const lk = key(lot_id);
    const ex = (await all(c.db, "watches", `?lot_key=eq.${q(lk)}&active=eq.1`))[0];
    if (ex) {
      await c.db("PATCH", "watches", `?id=eq.${q(ex.id)}`, { note });
      await c.audit("watch.update", lot_id, { note, was: ex.note });
      return { ok: true };
    }
    await c.db("POST", "watches", "", { lot_id, lot_key: lk, note, active: 1, by_uid: c.me.uid, by_name: c.me.name, at: now() });
    await c.audit("watch.set", lot_id, { note });
    return { ok: true };
  },

  async "watch.clear"(c, b) {
    c.need("wip.edit");
    const lot_id = cleanCode(b.lot_id, "Lot ID", 40);
    const ex = (await all(c.db, "watches", `?lot_key=eq.${q(key(lot_id))}&active=eq.1`))[0];
    if (!ex) return { ok: true };
    const clear_note = text(b.note, 500);
    await c.db("PATCH", "watches", `?id=eq.${q(ex.id)}`, { active: 0, cleared_at: now(), cleared_by: c.me.name, clear_note });
    await c.audit("watch.clear", lot_id, { note: clear_note, was: ex.note });
    return { ok: true };
  },

  async "watch.list"(c) {
    c.need("wip.view");
    const today = todayOf(c.settings);
    const cache = await snapshot(c.db, c.settings);
    const idx = indexSnapshot(cache.snap);
    const list = await activeWatches(c.db);
    return { rows: list.sort((a, b) => b.at.localeCompare(a.at)).map((w) => ({ ...w, lot: idx.lotIds.has(key(w.lot_id)) ? summary(genealogy(w.lot_id, idx, today)) : null })), lastSynced: cache.lastSynced };
  },

  async "notes.add"(c, b) {
    c.need("wip.edit");
    const lot_id = cleanCode(b.lot_id, "Lot ID", 40);
    const note = required(b.note, "The note", 1000);
    await c.db("POST", "lot_notes", "", { lot_id, lot_key: key(lot_id), note, by_uid: c.me.uid, by_name: c.me.name, at: now() });
    await c.audit("notes.add", lot_id, { note });
    return { ok: true };
  },

  /** Remove a note: its writer, or someone who can see the audit log. */
  async "notes.remove"(c, b) {
    c.need("wip.edit");
    const r = ((await c.db("GET", "lot_notes", `?id=eq.${q(text(b.id, 60))}`)) as Row[])[0];
    if (!r) throw fail(404, "That note doesn't exist any more.");
    if (r.by_uid !== c.me.uid && !c.isAdmin && !c.can("admin.audit")) throw fail(403, "Only the person who wrote a note (or a manager) can remove it.");
    await c.db("DELETE", "lot_notes", `?id=eq.${q(r.id)}`);
    await c.audit("notes.remove", r.lot_id, { note: r.note, by: r.by_name });
    return { ok: true };
  },
};

// ---- read API v1 (from the copy) ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** A lot's history: heat, pour, pattern, and each stage's records with pieces in and out. */
  async genealogy(c, p) {
    const lot_id = cleanCode(p.get("lot_id"), "lot_id", 40);
    const idx = indexSnapshot((await snapshot(c.db, c.settings)).snap);
    if (!idx.lotIds.has(key(lot_id))) throw fail(404, `No lot ${lot_id} in the WIP copy.`);
    return genealogyOut(genealogy(lot_id, idx, todayOf(c.settings)));
  },
  /** Pieces sitting at each stage per part. */
  async wip_by_stage(c) {
    const idx = indexSnapshot((await snapshot(c.db, c.settings)).snap);
    return wipByStage(idx, todayOf(c.settings)).rows.map((r) => ({ stage: r.stage, part_no: r.part_no, pieces: r.pieces }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const cache = await loadCache(c.db);
  const idx = indexSnapshot(cache.snap);
  const wip = wipByStage(idx, date);
  const watches = await activeWatches(c.db);
  const flagged = [...idx.lotIds.values()].filter((id) => genealogy(id, idx, date).flags.length).length;
  const warn = Number(c.settings.age_warn_days) || 7;
  const old = wip.rows.filter((r) => r.age_days > warn);
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const s of cache.states.filter((x) => x.error)) alerts.push({ text: `${s.label} couldn't be read: ${s.error}`, level: "warn" });
  if (cache.lastTried && isStale(cache.lastTried, c.settings) && Date.now() - Date.parse(cache.lastTried) > 4 * syncMinutes(c.settings) * 60_000) alerts.push({ text: `WIP data last refreshed ${cache.lastTried}`, level: "warn" });
  if (flagged) alerts.push({ text: `${flagged} lot(s) have pieces that don't add up`, level: "warn" });
  for (const r of old.slice(0, 3)) alerts.push({ text: `${r.pieces} × ${r.part_no} waiting at ${r.stage.replace("_", " ")} for ${r.age_days} days (oldest ${r.oldest_lot})`, level: "info" });
  // wip_pieces only when Shakeout & Recovery (the lots) has been read: otherwise it would be a wrong 0.
  const known = cache.snap.lots !== null;
  return {
    asOf: now(),
    kpis: [
      ...(known ? [{ label: "WIP pieces", value: wip.total }, { label: "Lots in WIP", value: wip.lots }] : []),
      { label: "Lots that don't add up", value: flagged, tone: flagged ? ("warn" as const) : ("good" as const) },
      { label: "Lots on watch", value: watches.length },
    ],
    alerts,
    facts: { date, ...(known ? { wip_pieces: wip.total } : {}) },
  };
}

export default serve({
  id: "wip-traceability",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["source_cache", "watches", "lot_notes"],
  setting(k, value) {
    const v = String(value ?? "").trim();
    if (k === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (k === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (k === "sync_days") return String(cleanInt(v, "Days of history to copy", 7, LIMITS.syncDaysMax));
    if (k === "sync_minutes") return String(cleanInt(v, "Refresh every (minutes)", 5, 1440));
    if (k === "age_warn_days") return String(cleanInt(v, "Old after (days)", 1, 90));
    return text(v, 200);
  },
  actions,
  read,
  ec2,
  /** Scheduled refresh: read every source when the copy is older than sync_minutes. */
  async cron(c) {
    const cache = await loadCache(c.db);
    if (!isStale(cache.lastTried, c.settings)) return { skipped: "fresh", lastTried: cache.lastTried };
    return syncAll(c.db, c.settings);
  },
});

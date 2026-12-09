// Pouring & Heat Allocation (Foundry OS app 10). Accounts, roles, audit, suite sign-in, the read API, EC2
// and the local copy of approved layouts come from the shared kit (functions/_kit).
//
// Optional links (the app works without them):
// - Pattern & Tooling (03): PATTERN_URL, PATTERN_READ_KEY, PATTERN_ANON_KEY → approved layouts (read "patterns").
// - Melting (08): HEAT_URL, HEAT_READ_KEY, HEAT_ANON_KEY → the day's heats (read "heats", ?date=YYYY-MM-DD).
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import {
  addDays,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanLayout,
  cleanPour,
  codeKey,
  dayConfig,
  daysBetween,
  estimatePieces,
  heatKey,
  LIMITS,
  nextPourId,
  pairGroupId,
  pairTotals,
  parseList,
  partTotals,
  PERMS,
  productionDate,
  reconcile,
  ROLES,
  SETTINGS,
  totalEstimate,
  type Cavity,
} from "./_shared/model.ts";

/** Approved layouts from Pattern & Tooling. */
const PATTERNS: MasterSpec = { prefix: "PATTERN", name: "patterns", table: "pattern_refs", refOf: (r) => String(r.pattern_code ?? "") };

const now = () => new Date().toISOString();
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = dayConfig(settings);
  return productionDate(Date.now(), tz, startHour);
};
const parseLayout = (s: unknown): Cavity[] => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return Array.isArray(v) ? v.map((x) => ({ part_no: String(x.part_no), cavities: Number(x.cavities) || 0 })) : [];
  } catch {
    return [];
  }
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

// ---- shapes ----
function pourOut(r: Row) {
  const layout = parseLayout(r.layout);
  const moulds = Number(r.moulds_poured) || 0;
  const lines = estimatePieces(moulds, layout);
  return {
    id: r.id as string,
    pour_id: r.pour_id as string,
    date: r.date as string,
    heat_no: r.heat_no as string,
    heat_key: r.heat_key as string,
    furnace: (r.furnace ?? "") as string,
    pattern_code: r.pattern_code as string,
    pair_group_id: (r.pair_group_id || null) as string | null,
    from_pattern: Number(r.from_pattern) === 1,
    layout,
    lines,
    estimated_pieces: totalEstimate(lines),
    moulds_poured: moulds,
    moulds_scrapped: Number(r.moulds_scrapped) || 0,
    temp_c: num(r.temp_c),
    ladle: (r.ladle ?? "") as string,
    operator: (r.operator ?? "") as string,
    start_at: (r.start_at || null) as string | null,
    end_at: (r.end_at || null) as string | null,
    metal_kg: num(r.metal_kg),
    notes: (r.notes ?? "") as string,
    by: (r.updated_by || r.created_by_name || "") as string,
    created_at: r.created_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}
type Pour = ReturnType<typeof pourOut>;

const allocOut = (r: Row) => ({ id: r.id as string, heat_no: r.heat_no as string, date: r.date as string, pattern_code: r.pattern_code as string, pair_group_id: (r.pair_group_id || null) as string | null, from_pattern: Number(r.from_pattern) === 1, layout: parseLayout(r.layout), moulds: Number(r.moulds) || 0, note: (r.note ?? "") as string });
const excOut = (r: Row) => ({ id: r.id as string, heat_no: r.heat_no as string, date: r.date as string, pour_id: (r.pour_id || null) as string | null, reason: r.reason as string, note: (r.note ?? "") as string, moulds_affected: Number(r.moulds_affected) || 0, by: r.by_name as string, at: r.at as string });

function heatOut(h: Row, allocs: Row[], pours: Row[], excs: Row[]) {
  const lines = pours.map(pourOut).sort((a, b) => a.pour_id.localeCompare(b.pour_id));
  const allocations = allocs.map(allocOut);
  const tapped = num(h.tapped_kg);
  let closedRecon = null;
  try {
    closedRecon = h.recon ? JSON.parse(h.recon) : null;
  } catch {}
  return {
    heat_no: h.heat_no as string,
    date: h.date as string,
    heat_key: h.heat_key as string,
    furnace: (h.furnace ?? "") as string,
    grade: (h.grade ?? "") as string,
    tapped_kg: tapped,
    from_melting: Number(h.from_melting) === 1,
    status: (h.status ?? "open") as "open" | "closed",
    close_note: (h.close_note ?? "") as string,
    closed_at: h.closed_at ?? null,
    closed_by: (h.closed_by ?? "") as string,
    closed_recon: closedRecon,
    allocations,
    pours: lines,
    exceptions: excs.map(excOut).sort((a, b) => a.at.localeCompare(b.at)),
    recon: reconcile(allocations, lines, tapped),
    moulds_poured: lines.reduce((s, l) => s + l.moulds_poured, 0),
    estimated_pieces: lines.reduce((s, l) => s + l.estimated_pieces, 0),
    parts: partTotals(lines),
    pair_groups: pairTotals(lines),
  };
}

// ---- lookups ----
const byKey = (rows: Row[]) => {
  const m = new Map<string, Row[]>();
  for (const r of rows) m.set(r.heat_key, [...(m.get(r.heat_key) ?? []), r]);
  return m;
};
async function findHeat(db: Db, key: string) {
  return ((await db("GET", "heats", `?heat_key=eq.${q(key)}`)) as Row[])[0] ?? null;
}
async function mustHeat(db: Db, b: Row) {
  const key = heatKey(cleanDate(b.date, "Heat date"), cleanCode(b.heat_no, "Heat number"));
  const h = await findHeat(db, key);
  if (!h) throw fail(404, `There is no heat ${text(b.heat_no)} on ${text(b.date)}.`);
  return h;
}
const assertOpen = (h: Row) => {
  if (h.status === "closed") throw fail(400, `Heat ${h.heat_no} is closed. Someone who can close heats must reopen it first.`);
};
async function mustRow(db: Db, table: string, id: unknown, what: string) {
  const r = ((await db("GET", table, `?id=eq.${q(id)}`)) as Row[])[0];
  if (!r) throw fail(404, `That ${what} doesn't exist any more.`);
  return r;
}

/** Today's heats from Melting. heats is null when Melting isn't connected. */
async function meltingHeats(date: string): Promise<{ heats: Row[] | null; error: string | null }> {
  try {
    const list = await readModule<Row[]>("HEAT", "heats", { date });
    if (list === null) return { heats: null, error: null };
    return { heats: Array.isArray(list) ? list : [], error: null };
  } catch (e: any) {
    return { heats: [], error: String(e?.message ?? e).slice(0, 300) };
  }
}
const meltingOut = (m: Row) => ({ heat_no: String(m.heat_no ?? ""), date: String(m.date ?? ""), furnace: String(m.furnace ?? ""), grade: m.grade ?? null, status: m.status ?? "", tapped_at: m.tapped_at ?? null, weight_kg: num(m.weight_kg) });

/** The heat a pour, allocation or exception is for; made on first use (from Melting when it knows the heat). */
async function ensureHeat(c: Ctx, b: Row) {
  const date = cleanDate(b.date, "Heat date");
  const heat_no = cleanCode(b.heat_no, "Heat number");
  const key = heatKey(date, heat_no);
  const ex = await findHeat(c.db, key);
  if (ex) {
    assertOpen(ex);
    return ex;
  }
  const { heats } = await meltingHeats(date);
  const m = heats?.find((h) => codeKey(String(h.heat_no ?? "")) === codeKey(heat_no));
  const row: Row = m
    ? { heat_no: String(m.heat_no), furnace: text(m.furnace, 40), grade: text(m.grade, 40), tapped_kg: m.weight_kg === null || m.weight_kg === undefined ? null : Math.round(Number(m.weight_kg)) || null, from_melting: 1 }
    : { heat_no, furnace: required(b.furnace, "Furnace", 40), grade: text(b.grade, 40), tapped_kg: cleanInt(b.tapped_kg, "Tapped weight (kg)", 1, LIMITS.metalKg, true), from_melting: 0 };
  const saved = ((await c.db("POST", "heats", "", { ...row, heat_key: key, date, status: "open", created_at: now(), updated_at: now(), updated_by: c.me.name })) as Row[])[0];
  await c.audit("heats.create", `${row.heat_no} ${date}`, row);
  return saved ?? (await findHeat(c.db, key));
}

/** The pattern's approved layout from Pattern & Tooling, or a typed one when allowed. */
async function resolvePattern(c: Ctx, codeIn: unknown, layoutIn: unknown) {
  const code = cleanCode(codeIn);
  const { items, state } = await readMaster(c.db, PATTERNS, 60_000);
  const hit = items.find((p) => masterKey(String(p.pattern_code ?? "")) === masterKey(code));
  if (hit) {
    let layout: Cavity[];
    try {
      layout = cleanLayout(hit.layout);
    } catch {
      layout = [];
    }
    if (!layout.length) throw fail(400, `Pattern ${code} has no usable parts and cavities in Pattern & Tooling.`);
    const pc = String(hit.pattern_code);
    return { pattern_code: pc, pattern_key: codeKey(pc), layout, pair_group_id: (hit.pair_group_id as string) || pairGroupId(pc, layout), from_pattern: 1 };
  }
  if (c.settings.require_pattern_link === "1")
    throw fail(400, state.connected ? `${code} isn't an approved pattern in Pattern & Tooling.${state.error ? " (Pattern & Tooling couldn't be reached just now.)" : ""}` : "Pattern & Tooling isn't connected, and Settings say patterns must come from it.");
  const layout = cleanLayout(layoutIn);
  if (!layout.length) throw fail(400, `${code} isn't in Pattern & Tooling, so type its parts and cavities.`);
  return { pattern_code: code, pattern_key: codeKey(code), layout, pair_group_id: pairGroupId(code, layout), from_pattern: 0 };
}

async function rowsOn(db: Db, table: string, date: string) {
  return all(db, table, `?date=eq.${q(date)}`);
}
async function rowsOfHeat(db: Db, key: string) {
  const f = `?heat_key=eq.${q(key)}`;
  const [allocs, pours, excs] = await Promise.all([all(db, "allocations", f), all(db, "pours", f), all(db, "pour_exceptions", f)]);
  return { allocs, pours, excs };
}

function cleanRange(fromIn: unknown, toIn: unknown, today: string) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= LIMITS.rangeDays) throw fail(400, `Pick at most ${LIMITS.rangeDays} days.`);
  return { from, to };
}
async function poursBetween(db: Db, from: string, to: string) {
  return (await all(db, "pours", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map(pourOut).sort((a, b) => (a.date === b.date ? a.pour_id.localeCompare(b.pour_id) : a.date.localeCompare(b.date)));
}

const reasonsOf = (c: Ctx) => parseList(c.settings.exception_reasons);
const ladlesOf = (c: Ctx) => parseList(c.settings.ladles);

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** A production day: heats with their lines, schedule against allocated and poured, and totals. */
  async "day.get"(c, b) {
    c.need("pours.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const [heats, pours, allocs, excs, sched] = await Promise.all(["heats", "pours", "allocations", "pour_exceptions", "pour_schedule"].map((t) => rowsOn(c.db, t, date)));
    const pa = byKey(allocs);
    const pp = byKey(pours);
    const pe = byKey(excs);
    const list = heats.map((h) => heatOut(h, pa.get(h.heat_key) ?? [], pp.get(h.heat_key) ?? [], pe.get(h.heat_key) ?? [])).sort((a, b) => a.heat_no.localeCompare(b.heat_no, undefined, { numeric: true }));
    const lines = pours.map(pourOut);
    const sum = (rows: Row[], k: string, f: string) => rows.filter((r) => r.pattern_key === k).reduce((s, r) => s + (Number(r[f]) || 0), 0);
    const schedule = sched
      .map((s) => ({
        id: s.id as string,
        pattern_code: s.pattern_code as string,
        pair_group_id: (s.pair_group_id || null) as string | null,
        from_pattern: Number(s.from_pattern) === 1,
        layout: parseLayout(s.layout),
        moulds_planned: Number(s.moulds_planned) || 0,
        note: (s.note ?? "") as string,
        allocated: sum(allocs, s.pattern_key, "moulds"),
        poured: sum(pours, s.pattern_key, "moulds_poured"),
      }))
      .sort((a, b) => a.pattern_code.localeCompare(b.pattern_code, undefined, { numeric: true }));
    return {
      date,
      today,
      heats: list,
      schedule,
      parts: partTotals(lines),
      pair_groups: pairTotals(lines),
      stats: {
        moulds_poured: lines.reduce((s, l) => s + l.moulds_poured, 0),
        estimated_pieces: lines.reduce((s, l) => s + l.estimated_pieces, 0),
        heats_poured: list.filter((h) => h.pours.length).length,
        exceptions: excs.length,
        open_heats: list.filter((h) => h.status === "open").length,
      },
    };
  },

  /** What the forms offer: approved patterns, the day's heats from Melting, ladles and exception reasons. */
  async options(c, b) {
    c.need("pours.view");
    const date = b.date ? cleanDate(b.date) : todayOf(c.settings);
    const [{ items, state }, melt] = await Promise.all([readMaster(c.db, PATTERNS), meltingHeats(date)]);
    const patterns = items
      .map((p) => ({ pattern_code: String(p.pattern_code ?? ""), description: String(p.description ?? ""), layout: (Array.isArray(p.layout) ? p.layout : []) as Cavity[], total_cavities: Number(p.total_cavities) || 0, pair_group_id: (p.pair_group_id || null) as string | null }))
      .filter((p) => p.pattern_code && p.layout.length)
      .sort((a, b) => a.pattern_code.localeCompare(b.pattern_code, undefined, { numeric: true }));
    return {
      date,
      patterns,
      patternsState: state,
      heats: (melt.heats ?? []).map(meltingOut).filter((h) => h.heat_no),
      heatsState: { connected: melt.heats !== null, error: melt.error },
      ladles: ladlesOf(c),
      reasons: reasonsOf(c),
      requirePatternLink: c.settings.require_pattern_link === "1",
    };
  },

  async "patterns.sync"(c) {
    c.need("pours.edit");
    return { state: await syncMaster(c.db, PATTERNS) };
  },

  async "heats.get"(c, b) {
    c.need("pours.view");
    let h = await mustHeat(c.db, b);
    // A heat taken from Melting before its weight was known: pick the weight up when it is.
    if (Number(h.from_melting) === 1 && (h.tapped_kg === null || h.tapped_kg === undefined) && h.status !== "closed") {
      const { heats } = await meltingHeats(h.date);
      const m = heats?.find((x) => codeKey(String(x.heat_no ?? "")) === codeKey(h.heat_no));
      const w = m && m.weight_kg !== null && m.weight_kg !== undefined ? Math.round(Number(m.weight_kg)) : null;
      if (w) {
        await c.db("PATCH", "heats", `?id=eq.${q(h.id)}`, { tapped_kg: w, updated_at: now() });
        h = { ...h, tapped_kg: w };
      }
    }
    const { allocs, pours, excs } = await rowsOfHeat(c.db, h.heat_key);
    return { heat: heatOut(h, allocs, pours, excs) };
  },

  /** Furnace, grade and tapped weight of a typed heat (heats from Melting keep Melting's figures). */
  async "heats.update"(c, b) {
    c.need("pours.edit");
    const h = await mustHeat(c.db, b);
    assertOpen(h);
    if (Number(h.from_melting) === 1) throw fail(400, "This heat comes from Melting; change it there.");
    const patch = { furnace: required(b.furnace, "Furnace", 40), grade: text(b.grade, 40), tapped_kg: cleanInt(b.tapped_kg, "Tapped weight (kg)", 1, LIMITS.metalKg, true) };
    await c.db("PATCH", "heats", `?id=eq.${q(h.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await c.audit("heats.update", `${h.heat_no} ${h.date}`, patch);
    return { ok: true };
  },

  /** Close (reconcile) a heat. Differences need a reason. A closed heat can't be changed. */
  async "heats.close"(c, b) {
    c.need("pours.approve");
    const h = await mustHeat(c.db, b);
    if (h.status === "closed") return { ok: true };
    const { allocs, pours, excs } = await rowsOfHeat(c.db, h.heat_key);
    const out = heatOut(h, allocs, pours, excs);
    const note = text(b.note, 500);
    if (!out.recon.balanced && !note) throw fail(400, `Say why the heat is closed with differences: ${out.recon.issues.join("; ")}.`);
    const recon = JSON.stringify({ ...out.recon, moulds_poured: out.moulds_poured, estimated_pieces: out.estimated_pieces, exceptions: out.exceptions.length });
    await c.db("PATCH", "heats", `?id=eq.${q(h.id)}`, { status: "closed", close_note: note, closed_at: now(), closed_by: c.me.name, recon, updated_at: now(), updated_by: c.me.name });
    await c.audit("heats.close", `${h.heat_no} ${h.date}`, { note, balanced: out.recon.balanced, allocated: out.recon.allocated, poured: out.recon.poured, scrapped: out.recon.scrapped });
    return { ok: true };
  },

  async "heats.reopen"(c, b) {
    c.need("pours.approve");
    const h = await mustHeat(c.db, b);
    if (h.status !== "closed") return { ok: true };
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "heats", `?id=eq.${q(h.id)}`, { status: "open", updated_at: now(), updated_by: c.me.name });
    await c.audit("heats.reopen", `${h.heat_no} ${h.date}`, { note, was_closed_by: h.closed_by, was_closed_at: h.closed_at });
    return { ok: true };
  },

  /** Record or edit a pour line. The layout (parts × cavities) is copied onto the line when it's recorded. */
  async "pours.save"(c, b) {
    c.need("pours.edit");
    const { tz } = dayConfig(c.settings);
    const ex = b.id ? await mustRow(c.db, "pours", b.id, "pour") : null;
    const heat = ex ? await findHeat(c.db, ex.heat_key) : await ensureHeat(c, b);
    if (!heat) throw fail(404, "That heat doesn't exist any more.");
    assertOpen(heat);
    const ladles = ladlesOf(c);
    const p = cleanPour(b, { tz, ladles: ex?.ladle && ladles.length ? [...new Set([...ladles, ex.ladle])] : ladles });
    // Keep the snapshot when the pattern is unchanged, so later layout changes don't rewrite history.
    const wanted = codeKey(cleanCode(b.pattern_code ?? ex?.pattern_code));
    let pat: { pattern_code: string; pattern_key: string; layout: Cavity[]; pair_group_id: string | null; from_pattern: number };
    if (ex && wanted === ex.pattern_key) {
      const typed = Number(ex.from_pattern) !== 1 && Array.isArray(b.layout);
      const layout = typed ? cleanLayout(b.layout) : parseLayout(ex.layout);
      // A typed (not from Pattern & Tooling) layout can be corrected; one from Pattern & Tooling stays as recorded.
      pat = { pattern_code: ex.pattern_code, pattern_key: ex.pattern_key, layout, pair_group_id: typed ? pairGroupId(ex.pattern_code, layout) : ex.pair_group_id || null, from_pattern: Number(ex.from_pattern) === 1 ? 1 : 0 };
    } else pat = await resolvePattern(c, b.pattern_code, b.layout);
    if (!pat.layout.length) throw fail(400, "Add the pattern's parts and cavities.");
    const fields = { ...p, pattern_code: pat.pattern_code, pattern_key: pat.pattern_key, layout: JSON.stringify(pat.layout), pair_group_id: pat.pair_group_id, from_pattern: pat.from_pattern };
    const detail = { heat: heat.heat_no, pattern: pat.pattern_code, moulds_poured: p.moulds_poured, moulds_scrapped: p.moulds_scrapped, layout: pat.layout, temp_c: p.temp_c, ladle: p.ladle };
    if (ex) {
      await c.db("PATCH", "pours", `?id=eq.${q(ex.id)}`, { ...fields, updated_at: now(), updated_by: c.me.name });
      await c.audit("pours.update", ex.pour_id, detail);
      return { pour_id: ex.pour_id };
    }
    for (let tries = 0; ; tries++) {
      const ids = (await rowsOn(c.db, "pours", heat.date)).map((r) => String(r.pour_id));
      const pour_id = nextPourId(heat.date, ids);
      try {
        await c.db("POST", "pours", "", { ...fields, pour_id, heat_key: heat.heat_key, heat_no: heat.heat_no, date: heat.date, furnace: heat.furnace ?? "", created_by: c.me.uid, created_by_name: c.me.name, created_at: now(), updated_at: now(), updated_by: c.me.name });
        await c.audit("pours.create", pour_id, detail);
        return { pour_id, heat_no: heat.heat_no, date: heat.date };
      } catch (e) {
        if (tries >= 3) throw e; // someone else took the same number: try the next one
      }
    }
  },

  async "pours.remove"(c, b) {
    c.need("pours.edit");
    const r = await mustRow(c.db, "pours", b.id, "pour");
    const h = await findHeat(c.db, r.heat_key);
    if (h) assertOpen(h);
    const note = required(b.note, "A reason", 300);
    await c.db("DELETE", "pours", `?id=eq.${q(r.id)}`);
    await c.audit("pours.remove", r.pour_id, { note, heat: r.heat_no, date: r.date, pattern: r.pattern_code, moulds_poured: r.moulds_poured, moulds_scrapped: r.moulds_scrapped });
    return { ok: true };
  },

  /** Mould allocation: moulds of a pattern assigned to a heat. */
  async "alloc.save"(c, b) {
    c.need("pours.edit");
    const ex = b.id ? await mustRow(c.db, "allocations", b.id, "allocation") : null;
    const heat = ex ? await findHeat(c.db, ex.heat_key) : await ensureHeat(c, b);
    if (!heat) throw fail(404, "That heat doesn't exist any more.");
    assertOpen(heat);
    const moulds = cleanInt(b.moulds, "Moulds allocated", 1, LIMITS.moulds) as number;
    const note = text(b.note, 300);
    if (ex) {
      await c.db("PATCH", "allocations", `?id=eq.${q(ex.id)}`, { moulds, note, updated_at: now() });
      await c.audit("alloc.update", `${heat.heat_no} ${heat.date}`, { pattern: ex.pattern_code, moulds, was: ex.moulds });
      return { ok: true };
    }
    const pat = await resolvePattern(c, b.pattern_code, b.layout);
    const dup = ((await c.db("GET", "allocations", `?heat_key=eq.${q(heat.heat_key)}&pattern_key=eq.${q(pat.pattern_key)}`)) as Row[])[0];
    if (dup) throw fail(400, `${pat.pattern_code} already has moulds allocated to heat ${heat.heat_no}. Change that line instead.`);
    await c.db("POST", "allocations", "", { heat_key: heat.heat_key, heat_no: heat.heat_no, date: heat.date, pattern_code: pat.pattern_code, pattern_key: pat.pattern_key, pair_group_id: pat.pair_group_id, layout: JSON.stringify(pat.layout), from_pattern: pat.from_pattern, moulds, note, created_at: now(), created_by: c.me.name, updated_at: now() });
    await c.audit("alloc.create", `${heat.heat_no} ${heat.date}`, { pattern: pat.pattern_code, moulds });
    return { ok: true, heat_no: heat.heat_no, date: heat.date };
  },

  async "alloc.remove"(c, b) {
    c.need("pours.edit");
    const r = await mustRow(c.db, "allocations", b.id, "allocation");
    const h = await findHeat(c.db, r.heat_key);
    if (h) assertOpen(h);
    await c.db("DELETE", "allocations", `?id=eq.${q(r.id)}`);
    await c.audit("alloc.remove", `${r.heat_no} ${r.date}`, { pattern: r.pattern_code, moulds: r.moulds });
    return { ok: true };
  },

  /** Pouring schedule: moulds planned for a production date, per pattern. */
  async "schedule.save"(c, b) {
    c.need("pours.edit");
    const moulds_planned = cleanInt(b.moulds_planned, "Moulds planned", 1, LIMITS.moulds) as number;
    const note = text(b.note, 300);
    if (b.id) {
      const ex = await mustRow(c.db, "pour_schedule", b.id, "schedule line");
      await c.db("PATCH", "pour_schedule", `?id=eq.${q(ex.id)}`, { moulds_planned, note, updated_at: now() });
      await c.audit("schedule.update", `${ex.pattern_code} ${ex.date}`, { moulds_planned, was: ex.moulds_planned });
      return { ok: true };
    }
    const date = cleanDate(b.date);
    const pat = await resolvePattern(c, b.pattern_code, b.layout);
    const dup = ((await c.db("GET", "pour_schedule", `?date=eq.${q(date)}&pattern_key=eq.${q(pat.pattern_key)}`)) as Row[])[0];
    if (dup) throw fail(400, `${pat.pattern_code} is already scheduled on ${date}. Change that line instead.`);
    await c.db("POST", "pour_schedule", "", { date, pattern_code: pat.pattern_code, pattern_key: pat.pattern_key, pair_group_id: pat.pair_group_id, layout: JSON.stringify(pat.layout), from_pattern: pat.from_pattern, moulds_planned, note, created_at: now(), created_by: c.me.name, updated_at: now() });
    await c.audit("schedule.create", `${pat.pattern_code} ${date}`, { moulds_planned });
    return { ok: true };
  },

  async "schedule.remove"(c, b) {
    c.need("pours.edit");
    const r = await mustRow(c.db, "pour_schedule", b.id, "schedule line");
    await c.db("DELETE", "pour_schedule", `?id=eq.${q(r.id)}`);
    await c.audit("schedule.remove", `${r.pattern_code} ${r.date}`, { moulds_planned: r.moulds_planned });
    return { ok: true };
  },

  /** Pouring exceptions: spillage, an interrupted or short pour…, with a note and the moulds affected. */
  async "exceptions.save"(c, b) {
    c.need("pours.edit");
    const ex = b.id ? await mustRow(c.db, "pour_exceptions", b.id, "exception") : null;
    const heat = ex ? await findHeat(c.db, ex.heat_key) : await ensureHeat(c, b);
    if (!heat) throw fail(404, "That heat doesn't exist any more.");
    assertOpen(heat);
    const reasons = reasonsOf(c);
    const reason = text(b.reason, 60);
    if (!reason || (reasons.length && !reasons.includes(reason) && reason !== ex?.reason)) throw fail(400, `Reason must be one of: ${reasons.join(", ")}.`);
    const note = required(b.note, "A note on what happened", 1000);
    const moulds_affected = cleanInt(b.moulds_affected, "Moulds affected", 0, LIMITS.moulds, true) ?? 0;
    const pourId = text(b.pour_id, 40) || null;
    if (pourId) {
      const p = ((await c.db("GET", "pours", `?pour_id=eq.${q(pourId)}`)) as Row[])[0];
      if (!p || p.heat_key !== heat.heat_key) throw fail(400, `${pourId} isn't a pour of heat ${heat.heat_no}.`);
    }
    const row = { reason, note, moulds_affected, pour_id: pourId };
    if (ex) {
      await c.db("PATCH", "pour_exceptions", `?id=eq.${q(ex.id)}`, row);
      await c.audit("exceptions.update", `${heat.heat_no} ${heat.date}`, row);
      return { ok: true };
    }
    await c.db("POST", "pour_exceptions", "", { ...row, heat_key: heat.heat_key, heat_no: heat.heat_no, date: heat.date, by_uid: c.me.uid, by_name: c.me.name, at: now() });
    await c.audit("exceptions.create", `${heat.heat_no} ${heat.date}`, row);
    return { ok: true, heat_no: heat.heat_no, date: heat.date };
  },

  async "exceptions.remove"(c, b) {
    c.need("pours.edit");
    const r = await mustRow(c.db, "pour_exceptions", b.id, "exception");
    const h = await findHeat(c.db, r.heat_key);
    if (h) assertOpen(h);
    await c.db("DELETE", "pour_exceptions", `?id=eq.${q(r.id)}`);
    await c.audit("exceptions.remove", `${r.heat_no} ${r.date}`, { reason: r.reason, note: r.note, moulds_affected: r.moulds_affected });
    return { ok: true };
  },

  /** Heat-, part- and mould-wise records over a date range. */
  async "records.list"(c, b) {
    c.need("pours.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const part = codeKey(text(b.part, 60));
    const pattern = codeKey(text(b.pattern, 40));
    const heat = codeKey(text(b.heat, 40));
    const rows = (await poursBetween(c.db, from, to)).filter(
      (r) => (!part || r.layout.some((l) => codeKey(l.part_no) === part)) && (!pattern || codeKey(r.pattern_code) === pattern) && (!heat || codeKey(r.heat_no) === heat),
    );
    return { from, to, rows, parts: partTotals(rows), pair_groups: pairTotals(rows) };
  },
};

// ---- read API v1: pour lines and moulds poured by part, for Fettling, Quality, Planning and analytics ----
const readShape = (p: Pour) => ({
  pour_id: p.pour_id,
  date: p.date,
  heat_no: p.heat_no,
  furnace: p.furnace,
  pattern_code: p.pattern_code,
  pair_group_id: p.pair_group_id,
  moulds_poured: p.moulds_poured,
  moulds_scrapped: p.moulds_scrapped,
  lines: p.lines,
});
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** One row per pour line between from and to (YYYY-MM-DD, production dates; default today). */
  async pours(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings));
    return (await poursBetween(c.db, from, to)).map(readShape);
  },
  /** Moulds poured and estimated pieces per part. A pair pattern's moulds count against each part it makes. */
  async poured_by_part(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings));
    return partTotals(await poursBetween(c.db, from, to));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [pourRows, excs, open] = await Promise.all([
    rowsOn(c.db, "pours", date),
    rowsOn(c.db, "pour_exceptions", date),
    all(c.db, "heats", `?status=eq.open&date=gte.${q(addDays(date, -60))}&date=lt.${q(date)}`),
  ]);
  const pours = pourRows.map(pourOut);
  const moulds = pours.reduce((s, p) => s + p.moulds_poured, 0);
  const pieces = pours.reduce((s, p) => s + p.estimated_pieces, 0);
  const heats = new Set(pours.map((p) => p.heat_key)).size;
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  const old = open.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const h of old.slice(0, 5)) alerts.push({ text: `Heat ${h.heat_no} of ${h.date} isn't reconciled yet`, level: "warn" });
  if (old.length > 5) alerts.push({ text: `${old.length - 5} more heat(s) from earlier days aren't reconciled`, level: "warn" });
  if (excs.length) alerts.push({ text: `${excs.length} pouring exception(s) today`, level: "info" });
  return {
    asOf: now(),
    kpis: [
      { label: "Moulds poured today", value: moulds },
      { label: "Estimated pieces today", value: pieces, hint: "estimate: moulds × cavities" },
      { label: "Heats poured today", value: heats },
      { label: "Pouring exceptions today", value: excs.length, tone: excs.length ? ("warn" as const) : ("good" as const) },
      { label: "Heats not reconciled", value: old.length, tone: old.length ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
    facts: {
      date,
      moulds_poured_today: moulds,
      estimated_pieces_today: pieces,
      poured_by_part: partTotals(pours).map((p) => ({ key: p.part_no, value: p.moulds_poured, pieces: p.estimated_pieces })),
      poured_by_pair: pairTotals(pours),
      heats_poured_today: heats,
    },
  };
}

export default serve({
  id: "pouring",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["heats", "pour_schedule", "allocations", "pours", "pour_exceptions", "pattern_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "require_pattern_link") return v === "1" ? "1" : "0";
    if (key === "exception_reasons") {
      const l = parseList(v);
      if (!l.length) throw fail(400, "Keep at least one exception reason.");
      return l.join(", ");
    }
    if (key === "ladles") return parseList(v).join(", ");
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});

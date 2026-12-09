// Pattern & Tooling Management (Foundry OS app 03). Accounts, roles, audit, suite sign-in, the read API,
// EC2, change control and the local copy of approved parts come from the shared kit (functions/_kit).
import { all, fail, q, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import { masterKey, readMaster, syncMaster, type MasterSpec } from "./_kit/masters.ts";
import { approve, createRecord, dataOf, discard, history, propose, reject, type RevSpec } from "./_kit/revisions.ts";
import {
  approvalGaps,
  cleanCode,
  cleanPatternData,
  codeKey,
  CONDITIONS,
  EVENT_KINDS,
  JSON_FIELDS,
  lifeTone,
  lifeUsed,
  pairGroupId,
  parseList,
  PATTERN_FIELDS,
  PATTERN_MATERIALS,
  PATTERN_TYPES,
  PERMS,
  piecesPerMould,
  ROLES,
  SETTINGS,
  totalCavities,
  type Cavity,
  type Condition,
  type PatternData,
} from "./_shared/model.ts";

const SPEC: RevSpec = { table: "patterns", revTable: "pattern_revisions", keyCol: "pattern_key", refCol: "pattern_code", fields: PATTERN_FIELDS, jsonFields: JSON_FIELDS, auditPrefix: "patterns" };
/** Approved and draft parts from Product & Engineering (env PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY). */
const PARTS: MasterSpec = { prefix: "PRODUCT", name: "parts", params: { status: "approved,draft" }, table: "part_refs", refOf: (r) => String(r.part_no ?? "") };

const now = () => new Date().toISOString();

function out(r: Row) {
  const d = dataOf(SPEC, r) as unknown as PatternData;
  const layout: Cavity[] = Array.isArray(d.layout) ? d.layout : [];
  const cycles = Number(r.cycles) || 0;
  return {
    pattern_code: r.pattern_code as string,
    ...d,
    layout,
    status: r.status as string,
    rev: r.rev ?? "",
    pending_rev: r.pending_rev ?? "",
    condition: (r.condition ?? "available") as Condition,
    location: r.location ?? "",
    owner: r.owner ?? "own",
    owner_customer: r.owner_customer ?? "",
    cycles,
    life_used: lifeUsed(cycles, d.life_limit),
    life_tone: lifeTone(cycles, d.life_limit, d.warn_pct ?? 80),
    total_cavities: totalCavities(layout),
    pair_group_id: pairGroupId(r.pattern_code, layout),
    approved_at: r.approved_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}

async function findPattern(db: Db, code: unknown) {
  return ((await db("GET", "patterns", `?pattern_key=eq.${q(codeKey(cleanCode(code)))}`)) as Row[])[0] ?? null;
}
async function mustPattern(db: Db, code: unknown) {
  const r = await findPattern(db, code);
  if (!r) throw fail(404, `There is no pattern ${text(code)}.`);
  return r;
}

function cleanInfo(b: Row, locations: string[]) {
  const location = text(b.location, 60);
  if (location && locations.length && !locations.includes(location)) throw fail(400, `Location must be one of: ${locations.join(", ")}.`);
  const owner = b.owner === "customer" ? "customer" : "own";
  return { location, owner, owner_customer: owner === "customer" ? required(b.owner_customer, "The customer who owns this pattern", 60) : "" };
}

/** Every part in the layout must be approved in Product & Engineering (unless switched off in Settings). */
async function checkParts(c: Ctx, d: PatternData) {
  if (c.settings.require_approved_parts !== "1") return;
  const { items, state } = await readMaster(c.db, PARTS, 60_000);
  if (!state.connected) throw fail(400, "Product & Engineering isn't connected, so the parts can't be checked. Connect it, or switch the check off in Settings.");
  const ok = new Map(items.map((p) => [masterKey(String(p.part_no)), p]));
  const missing = d.layout.filter((l) => ok.get(masterKey(l.part_no))?.status !== "approved").map((l) => l.part_no);
  if (missing.length) throw fail(400, `Not approved in Product & Engineering: ${missing.join(", ")}.${state.error ? " (Product & Engineering couldn't be reached just now; this is from the last copy.)" : ""}`);
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  async "patterns.list"(c) {
    c.need("patterns.view");
    return { patterns: (await all(c.db, "patterns")).map(out).sort((a, b) => a.pattern_code.localeCompare(b.pattern_code, undefined, { numeric: true })) };
  },

  async "patterns.get"(c, b) {
    c.need("patterns.view");
    const r = await mustPattern(c.db, b.code);
    const events = (await c.db("GET", "pattern_events", `?pattern_key=eq.${q(r.pattern_key)}&order=at.desc&limit=200`)) as Row[];
    const { items, state } = await readMaster(c.db, PARTS);
    const parts = Object.fromEntries(items.map((p) => [masterKey(String(p.part_no)), { description: p.description, status: p.status, rev: p.rev }]));
    return {
      pattern: out(r),
      revisions: await history(c.db, SPEC, r.pattern_key),
      events: events.map((e) => ({ id: e.id, kind: e.kind, note: e.note, cycles: e.cycles, location: e.location, condition: e.condition, by: e.by_name, at: e.at })),
      parts,
      partsState: state,
      fourEyes: c.settings.four_eyes === "1",
    };
  },

  async "patterns.create"(c, b) {
    c.need("patterns.edit");
    const code = cleanCode(b.code);
    if (await findPattern(c.db, code)) throw fail(400, `Pattern ${code} already exists.`);
    const d = cleanPatternData((b.data ?? {}) as Row);
    const info = cleanInfo(b, parseList(c.settings.locations));
    await createRecord(c, SPEC, codeKey(code), code, d as unknown as Row, { ...info, condition: "available", cycles: 0 }, text(b.note, 300) || "New pattern");
    return { code };
  },

  async "patterns.propose"(c, b) {
    c.need("patterns.edit");
    const r = await mustPattern(c.db, b.code);
    return propose(c, SPEC, r, cleanPatternData((b.data ?? {}) as Row) as unknown as Row, text(b.note, 300));
  },

  async "patterns.approve"(c, b) {
    c.need("patterns.approve");
    const r = await mustPattern(c.db, b.code);
    return approve(c, SPEC, r, text(b.note, 300), async (d) => {
      const pd = cleanPatternData(d);
      const gaps = approvalGaps(pd);
      if (gaps.length) throw fail(400, `Add ${gaps.join(" and ")} before approving.`);
      await checkParts(c, pd);
    });
  },

  async "patterns.reject"(c, b) {
    c.need("patterns.approve");
    await reject(c, SPEC, await mustPattern(c.db, b.code), text(b.note, 300));
    return { ok: true };
  },

  async "patterns.discard"(c, b) {
    c.need("patterns.edit");
    await discard(c, SPEC, await mustPattern(c.db, b.code), "patterns.approve");
    return { ok: true };
  },

  /** Retire: the layout stays in history but no module may use it. */
  async "patterns.retire"(c, b) {
    c.need("patterns.approve");
    const r = await mustPattern(c.db, b.code);
    const note = required(b.note, "A reason", 300);
    if (r.status === "obsolete") return { ok: true };
    await c.db("PATCH", "patterns", `?id=eq.${q(r.id)}`, { status: "obsolete", condition: "retired", updated_at: now(), updated_by: c.me.name });
    await logEvent(c, r, { kind: "condition", note: `Retired: ${note}`, condition: "retired" });
    await c.audit("patterns.retire", r.pattern_code, { note });
    return { ok: true };
  },

  async "patterns.reinstate"(c, b) {
    c.need("patterns.approve");
    const r = await mustPattern(c.db, b.code);
    if (r.status !== "obsolete") return { ok: true };
    const status = r.rev ? "approved" : "draft";
    await c.db("PATCH", "patterns", `?id=eq.${q(r.id)}`, { status, condition: "available", updated_at: now(), updated_by: c.me.name });
    await logEvent(c, r, { kind: "condition", note: "Reinstated", condition: "available" });
    await c.audit("patterns.reinstate", r.pattern_code, { status });
    return { ok: true };
  },

  /** Where it's kept and who owns it: not part of the approved layout. */
  async "patterns.info"(c, b) {
    c.need("patterns.edit");
    const r = await mustPattern(c.db, b.code);
    const info = cleanInfo(b, parseList(c.settings.locations));
    await c.db("PATCH", "patterns", `?id=eq.${q(r.id)}`, { ...info, updated_at: now(), updated_by: c.me.name });
    if (info.location !== (r.location ?? "")) await logEvent(c, r, { kind: "move", note: `${r.location || "—"} → ${info.location || "—"}`, location: info.location });
    await c.audit("patterns.info", r.pattern_code, info);
    return { ok: true };
  },

  /** Repairs, damage, inspections, moves, condition changes and mould cycles. */
  async "tooling.log"(c, b) {
    c.need("tooling.log");
    const r = await mustPattern(c.db, b.code);
    const kind = String(b.kind ?? "");
    if (!(EVENT_KINDS as readonly string[]).includes(kind)) throw fail(400, "Pick what happened.");
    if (r.status === "obsolete" && kind !== "inspection") throw fail(400, "This pattern is retired.");
    const note = text(b.note, 500);
    const patch: Row = {};
    const ev: Row = { kind, note };
    if (kind === "cycles") {
      const n = Number(b.cycles);
      if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 1_000_000) throw fail(400, "Mould cycles must be a whole number (negative to correct a mistake).");
      const total = (Number(r.cycles) || 0) + n;
      if (total < 0) throw fail(400, "That would make the total below zero.");
      patch.cycles = total;
      ev.cycles = n;
    }
    if (kind === "move") {
      const loc = text(b.location, 60);
      const locs = parseList(c.settings.locations);
      if (!loc || (locs.length && !locs.includes(loc))) throw fail(400, `Location must be one of: ${locs.join(", ")}.`);
      patch.location = loc;
      ev.location = loc;
      ev.note = note || `${r.location || "—"} → ${loc}`;
    }
    if (kind === "condition" || ((kind === "repair" || kind === "damage") && b.condition)) {
      const cond = String(b.condition ?? "");
      if (!(CONDITIONS as readonly string[]).includes(cond) || cond === "retired") throw fail(400, "Pick the pattern's condition (retire it with Retire).");
      patch.condition = cond;
      ev.condition = cond;
    }
    if ((kind === "repair" || kind === "damage" || kind === "inspection") && !note) throw fail(400, "Say what was found or done.");
    if (Object.keys(patch).length) await c.db("PATCH", "patterns", `?id=eq.${q(r.id)}`, { ...patch, updated_at: now(), updated_by: c.me.name });
    await logEvent(c, r, ev);
    await c.audit("tooling.log", r.pattern_code, ev);
    return { ok: true };
  },

  async "parts.list"(c) {
    c.need("patterns.view");
    const { items, state } = await readMaster(c.db, PARTS);
    return { parts: items.map((p) => ({ part_no: p.part_no, description: p.description, status: p.status, rev: p.rev })), state };
  },

  async "parts.sync"(c) {
    c.need("patterns.edit");
    return { state: await syncMaster(c.db, PARTS) };
  },
};

async function logEvent(c: Ctx, r: Row, ev: Row) {
  await c.db("POST", "pattern_events", "", { pattern_key: r.pattern_key, pattern_code: r.pattern_code, kind: ev.kind, note: ev.note ?? "", cycles: ev.cycles ?? null, location: ev.location ?? null, condition: ev.condition ?? null, by_uid: c.me.uid, by_name: c.me.name, at: now() });
}

// ---- read API v1: approved layouts for Moulding (06), Pouring (10) and analytics ----
const usable = (r: Row) => r.status === "approved";
function layoutOut(r: Row) {
  const o = out(r);
  return { pattern_code: o.pattern_code, rev: o.rev, description: o.description, pattern_type: o.pattern_type, flask_size: o.flask_size, layout: o.layout, pieces_per_mould: piecesPerMould(o.layout), total_cavities: o.total_cavities, pair_group_id: o.pair_group_id, condition: o.condition, location: o.location };
}
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  async patterns(c) {
    return (await all(c.db, "patterns")).filter(usable).map(layoutOut);
  },
  async pattern(c, p) {
    const r = await findPattern(c.db, p.get("code"));
    return r && usable(r) ? layoutOut(r) : null;
  },
  /** Every approved layout that makes a part, with its cavities for that part. */
  async layouts_for_part(c, p) {
    const want = masterKey(p.get("part_no") ?? "");
    return (await all(c.db, "patterns"))
      .filter(usable)
      .map(layoutOut)
      .flatMap((l) => {
        const cav = l.layout.find((x) => masterKey(x.part_no) === want);
        return cav ? [{ ...l, cavities: cav.cavities }] : [];
      });
  },
};

async function ec2(c: SysCtx) {
  const rows = (await all(c.db, "patterns")).map(out);
  const live = rows.filter((r) => r.status === "approved");
  const repair = live.filter((r) => r.condition === "repair" || r.condition === "hold");
  const worn = live.filter((r) => r.life_tone === "warn" || r.life_tone === "bad");
  const over = live.filter((r) => r.life_tone === "bad");
  const waiting = rows.filter((r) => r.pending_rev).length;
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const r of over.slice(0, 5)) alerts.push({ text: `Pattern ${r.pattern_code} is past its life (${r.life_used}% used)`, level: "bad" });
  for (const r of worn.filter((x) => x.life_tone === "warn").slice(0, 5)) alerts.push({ text: `Pattern ${r.pattern_code} at ${r.life_used}% of its life`, level: "warn" });
  for (const r of repair.slice(0, 5)) alerts.push({ text: `Pattern ${r.pattern_code} ${r.condition === "repair" ? "under repair" : "on hold"}`, level: "warn" });
  if (waiting) alerts.push({ text: `${waiting} layout change(s) waiting for approval`, level: "info" });
  return {
    asOf: now(),
    kpis: [
      { label: "Approved patterns", value: live.length },
      { label: "Under repair or on hold", value: repair.length, tone: repair.length ? ("warn" as const) : ("good" as const) },
      { label: "Near or past end of life", value: worn.length, tone: over.length ? ("bad" as const) : worn.length ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
  };
}

export default serve({
  id: "pattern-tooling",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["patterns", "pattern_revisions", "pattern_events", "part_refs"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "rev_scheme") {
      if (v !== "letters" && v !== "numbers") throw fail(400, "Revisions are letters or numbers.");
      return v;
    }
    if (key === "four_eyes" || key === "require_approved_parts") return v === "1" ? "1" : "0";
    if (key === "locations") {
      const l = parseList(v);
      if (!l.length) throw fail(400, "Keep at least one location.");
      return l.join(", ");
    }
    return text(v, 200);
  },
  actions: {
    ...actions,
    async summary(c) {
      c.need("patterns.view");
      return { types: PATTERN_TYPES, materials: PATTERN_MATERIALS };
    },
  },
  read,
  ec2,
});

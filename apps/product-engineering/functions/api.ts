// Product & Engineering Master (Foundry OS app 02). Accounts, roles, audit, suite sign-in,
// the read API and EC2 come from the shared kit (functions/_kit). This file is the module's own work.
import { all, fail, q, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import {
  approvalGaps,
  changedFields,
  cleanLimits,
  cleanMechanical,
  cleanPartData,
  cleanPartNo,
  MATERIAL_FAMILIES,
  nextRev,
  parseCategories,
  PART_FIELDS,
  partKey,
  PERMS,
  ROLES,
  SETTINGS,
  TABLES,
  type PartData,
} from "./_shared/model.ts";

const now = () => new Date().toISOString();
const parse = <T>(s: unknown, fallback: T): T => {
  try {
    return s ? (JSON.parse(String(s)) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** A part row as the app and other modules see it (JSON columns parsed). */
function partOut(r: Row) {
  return {
    part_no: r.part_no as string,
    description: r.description ?? "",
    category: r.category ?? "",
    material_code: r.material_code ?? "",
    net_wt: r.net_wt ?? null,
    gross_wt: r.gross_wt ?? null,
    target_wt: r.target_wt ?? null,
    route: parse(r.route, []),
    quality: parse(r.quality, []),
    spec_notes: r.spec_notes ?? "",
    status: r.status as string,
    rev: r.rev ?? "",
    pending_rev: r.pending_rev ?? "",
    approved_at: r.approved_at ?? null,
    updated_at: r.updated_at ?? null,
  };
}
const dataOf = (r: Row): PartData => {
  const p = partOut(r);
  return Object.fromEntries(PART_FIELDS.map((f) => [f, p[f]])) as unknown as PartData;
};
const dataRow = (d: PartData) => ({ ...d, route: JSON.stringify(d.route), quality: JSON.stringify(d.quality) });

async function findPart(db: Db, partNo: unknown) {
  const key = partKey(cleanPartNo(partNo));
  const r = ((await db("GET", "parts", `?part_key=eq.${q(key)}`)) as Row[])[0];
  return r ?? null;
}
async function mustPart(db: Db, partNo: unknown) {
  const r = await findPart(db, partNo);
  if (!r) throw fail(404, `There is no part ${text(partNo)}.`);
  return r;
}
async function draftOf(db: Db, key: string) {
  return ((await db("GET", "part_revisions", `?part_key=eq.${q(key)}&status=eq.draft`)) as Row[])[0] ?? null;
}
const firstRev = (scheme: string) => (scheme === "numbers" ? "1" : "A");

async function materialCodes(db: Db) {
  return new Map((await all(db, "materials")).map((m) => [String(m.code).toUpperCase(), m]));
}

async function createPart(c: Ctx, partNoIn: unknown, input: Row, note: string) {
  const part_no = cleanPartNo(partNoIn);
  const key = partKey(part_no);
  if (await findPart(c.db, part_no)) throw fail(400, `Part ${part_no} already exists.`);
  const d = cleanPartData(input, parseCategories(c.settings.categories));
  const rev = firstRev(c.settings.rev_scheme);
  const at = now();
  await c.db("POST", "parts", "", { part_no, part_key: key, ...dataRow(d), status: "draft", rev: "", pending_rev: rev, created_at: at, updated_at: at, updated_by: c.me.name });
  await c.db("POST", "part_revisions", "", {
    part_key: key,
    part_no,
    rev,
    status: "draft",
    snapshot: JSON.stringify(d),
    changed: JSON.stringify(PART_FIELDS),
    note: note || "New part",
    created_by: c.me.uid,
    created_by_name: c.me.name,
    created_at: at,
  });
  await c.audit("parts.create", part_no, { rev });
  return { part_no, rev };
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  async summary(c) {
    c.need("parts.view");
    const parts = await all(c.db, "parts");
    const drafts = parts.filter((p) => p.pending_rev);
    return {
      parts: parts.length,
      approved: parts.filter((p) => p.status === "approved").length,
      draft: parts.filter((p) => p.status === "draft").length,
      obsolete: parts.filter((p) => p.status === "obsolete").length,
      awaiting: drafts.length,
      materials: (await all(c.db, "materials")).length,
    };
  },

  async "parts.list"(c) {
    c.need("parts.view");
    const rows = await all(c.db, "parts");
    return {
      parts: rows
        .map((r) => {
          const p = partOut(r);
          return { part_no: p.part_no, description: p.description, category: p.category, material_code: p.material_code, status: p.status, rev: p.rev, pending_rev: p.pending_rev, net_wt: p.net_wt, gross_wt: p.gross_wt, updated_at: p.updated_at };
        })
        .sort((a, b) => a.part_no.localeCompare(b.part_no, undefined, { numeric: true })),
    };
  },

  async "parts.get"(c, b) {
    c.need("parts.view");
    const r = await mustPart(c.db, b.part_no);
    const key = r.part_key;
    const [revs, drawings, customers] = await Promise.all([
      c.db("GET", "part_revisions", `?part_key=eq.${q(key)}&order=created_at.desc&limit=200`) as Promise<Row[]>,
      c.db("GET", "drawings", `?part_key=eq.${q(key)}&order=added_at.desc&limit=200`) as Promise<Row[]>,
      c.db("GET", "customer_parts", `?part_key=eq.${q(key)}&limit=200`) as Promise<Row[]>,
    ]);
    const mats = await materialCodes(c.db);
    const material = mats.get(String(r.material_code ?? "").toUpperCase());
    return {
      part: partOut(r),
      material: material ? { code: material.code, family: material.family, standard: material.standard, description: material.description } : null,
      revisions: revs.map((v) => ({
        id: v.id,
        rev: v.rev,
        status: v.status,
        note: v.note ?? "",
        changed: parse<string[]>(v.changed, []),
        snapshot: parse<PartData | null>(v.snapshot, null),
        created_by: v.created_by,
        created_by_name: v.created_by_name,
        created_at: v.created_at,
        decided_by_name: v.decided_by_name ?? "",
        decided_at: v.decided_at ?? null,
        decision_note: v.decision_note ?? "",
      })),
      drawings: drawings.map((d) => ({ id: d.id, drawing_no: d.drawing_no, rev: d.rev, title: d.title, url: d.url, status: d.status, added_by: d.added_by, added_at: d.added_at })),
      customers: customers.map((x) => ({ id: x.id, customer_code: x.customer_code, customer_name: x.customer_name, customer_part_no: x.customer_part_no, customer_drawing_no: x.customer_drawing_no, notes: x.notes })),
      fourEyes: c.settings.four_eyes === "1",
    };
  },

  async "parts.create"(c, b) {
    c.need("parts.edit");
    return createPart(c, b.part_no, (b.data ?? {}) as Row, text(b.note, 300));
  },

  /** Propose a change. A never-approved part is edited in place; an approved part gets a draft revision. */
  async "parts.propose"(c, b) {
    c.need("parts.edit");
    const r = await mustPart(c.db, b.part_no);
    if (r.status === "obsolete") throw fail(400, "This part is obsolete. Reinstate it before changing it.");
    const d = cleanPartData((b.data ?? {}) as Row, parseCategories(c.settings.categories));
    const note = text(b.note, 300);
    const at = now();
    const draft = await draftOf(c.db, r.part_key);
    const base = r.status === "approved" ? dataOf(r) : null;
    const changed = changedFields(base, d);
    if (base && !changed.length) throw fail(400, "Nothing changed compared with the approved revision.");
    const rev = draft?.rev ?? (r.status === "approved" ? nextRev(r.rev, c.settings.rev_scheme) : firstRev(c.settings.rev_scheme));
    const row = { snapshot: JSON.stringify(d), changed: JSON.stringify(changed), note: note || draft?.note || "", created_by: c.me.uid, created_by_name: c.me.name, created_at: at };
    if (draft) await c.db("PATCH", "part_revisions", `?id=eq.${q(draft.id)}`, row);
    else await c.db("POST", "part_revisions", "", { part_key: r.part_key, part_no: r.part_no, rev, status: "draft", ...row });
    // Never approved: the part shows the draft values. Approved: the part keeps its approved values until approval.
    const patch: Row = { pending_rev: rev, updated_at: at, updated_by: c.me.name };
    if (r.status !== "approved") Object.assign(patch, dataRow(d));
    await c.db("PATCH", "parts", `?id=eq.${q(r.id)}`, patch);
    await c.audit("parts.propose", r.part_no, { rev, changed });
    return { ok: true, rev, changed };
  },

  async "parts.approve"(c, b) {
    c.need("parts.approve");
    const r = await mustPart(c.db, b.part_no);
    const draft = await draftOf(c.db, r.part_key);
    if (!draft) throw fail(400, "There is no change waiting for approval.");
    if (c.settings.four_eyes === "1" && draft.created_by === c.me.uid) throw fail(403, "Someone else must approve a change you made (four-eyes rule in Settings).");
    const d = parse<PartData | null>(draft.snapshot, null);
    if (!d) throw fail(400, "This draft is damaged. Discard it and propose the change again.");
    const gaps = approvalGaps(d);
    if (gaps.length) throw fail(400, `Add the ${gaps.join(", ")} before approving.`);
    const mat = (await materialCodes(c.db)).get(d.material_code.toUpperCase());
    if (!mat) throw fail(400, `Material grade ${d.material_code} isn't in the material list. Add it under Materials first.`);
    if (mat.active === 0 || mat.active === "0") throw fail(400, `Material grade ${d.material_code} is switched off.`);
    const at = now();
    for (const old of (await c.db("GET", "part_revisions", `?part_key=eq.${q(r.part_key)}&status=eq.approved`)) as Row[]) {
      await c.db("PATCH", "part_revisions", `?id=eq.${q(old.id)}`, { status: "superseded" });
    }
    await c.db("PATCH", "part_revisions", `?id=eq.${q(draft.id)}`, { status: "approved", decided_by: c.me.uid, decided_by_name: c.me.name, decided_at: at, decision_note: text(b.note, 300) });
    await c.db("PATCH", "parts", `?id=eq.${q(r.id)}`, { ...dataRow(d), status: "approved", rev: draft.rev, pending_rev: "", approved_at: at, updated_at: at, updated_by: c.me.name });
    await c.audit("parts.approve", r.part_no, { rev: draft.rev });
    return { ok: true, rev: draft.rev };
  },

  async "parts.reject"(c, b) {
    c.need("parts.approve");
    const r = await mustPart(c.db, b.part_no);
    const draft = await draftOf(c.db, r.part_key);
    if (!draft) throw fail(400, "There is no change waiting for approval.");
    const note = required(b.note, "A reason", 300);
    const at = now();
    await c.db("PATCH", "part_revisions", `?id=eq.${q(draft.id)}`, { status: "rejected", decided_by: c.me.uid, decided_by_name: c.me.name, decided_at: at, decision_note: note });
    await c.db("PATCH", "parts", `?id=eq.${q(r.id)}`, { pending_rev: "", updated_at: at, updated_by: c.me.name });
    await c.audit("parts.reject", r.part_no, { rev: draft.rev, note });
    return { ok: true };
  },

  async "parts.discard"(c, b) {
    c.need("parts.edit");
    const r = await mustPart(c.db, b.part_no);
    const draft = await draftOf(c.db, r.part_key);
    if (!draft) throw fail(400, "There is no draft to discard.");
    if (draft.created_by !== c.me.uid && !c.can("parts.approve")) throw fail(403, "Only the person who made the draft or an approver can discard it.");
    await c.db("DELETE", "part_revisions", `?id=eq.${q(draft.id)}`);
    await c.db("PATCH", "parts", `?id=eq.${q(r.id)}`, { pending_rev: "", updated_at: now(), updated_by: c.me.name });
    await c.audit("parts.discard", r.part_no, { rev: draft.rev });
    return { ok: true };
  },

  async "parts.obsolete"(c, b) {
    c.need("parts.approve");
    const r = await mustPart(c.db, b.part_no);
    if (r.status === "obsolete") return { ok: true };
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "parts", `?id=eq.${q(r.id)}`, { status: "obsolete", prev_status: r.status, updated_at: now(), updated_by: c.me.name });
    await c.audit("parts.obsolete", r.part_no, { note });
    return { ok: true };
  },

  async "parts.reinstate"(c, b) {
    c.need("parts.approve");
    const r = await mustPart(c.db, b.part_no);
    if (r.status !== "obsolete") return { ok: true };
    const status = r.rev ? "approved" : "draft";
    await c.db("PATCH", "parts", `?id=eq.${q(r.id)}`, { status, updated_at: now(), updated_by: c.me.name });
    await c.audit("parts.reinstate", r.part_no, { status });
    return { ok: true, status };
  },

  /** Bulk load from a pasted sheet: new part numbers become drafts; existing ones are skipped. */
  async "parts.import"(c, b) {
    c.need("parts.edit");
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 2000) as Row[];
    const existing = new Set((await all(c.db, "parts")).map((p) => p.part_key));
    const created: string[] = [];
    const skipped: string[] = [];
    const errors: { row: number; part_no: string; error: string }[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const raw = row.part_no ?? row.part_number ?? row.part ?? "";
      try {
        const pn = cleanPartNo(raw);
        if (existing.has(partKey(pn))) {
          skipped.push(pn);
          continue;
        }
        const data = { description: row.description ?? row.part_name ?? row.name, category: row.category, material_code: row.material_code ?? row.material ?? row.grade, net_wt: row.net_wt ?? row.net_weight, gross_wt: row.gross_wt ?? row.gross_weight, target_wt: row.target_wt ?? row.target_weight, route: undefined, quality: [], spec_notes: "" };
        await createPart(c, pn, data, "Imported");
        existing.add(partKey(pn));
        created.push(pn);
      } catch (e: any) {
        errors.push({ row: i + 2, part_no: String(raw), error: e?.message ?? "Couldn't add" });
      }
    }
    return { created: created.length, skipped: skipped.length, errors };
  },

  async "materials.list"(c) {
    c.need("parts.view");
    const rows = await all(c.db, "materials");
    return {
      families: MATERIAL_FAMILIES,
      materials: rows
        .map((m) => ({ id: m.id, code: m.code, family: m.family, standard: m.standard ?? "", description: m.description ?? "", chemistry: parse(m.chemistry, {}), mechanical: parse(m.mechanical, {}), active: m.active !== 0 && m.active !== "0", updated_at: m.updated_at }))
        .sort((a, b) => String(a.code).localeCompare(String(b.code))),
    };
  },

  async "materials.save"(c, b) {
    c.need("materials.edit");
    const code = required(b.code, "Grade code", 40);
    if (!/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/.test(code)) throw fail(400, "Grade code can only use letters, digits, spaces and . _ / -");
    const family = String(b.family ?? "");
    if (!(MATERIAL_FAMILIES as readonly string[]).includes(family)) throw fail(400, "Pick a material family.");
    const row = {
      code,
      family,
      standard: text(b.standard, 80),
      description: text(b.description, 200),
      chemistry: JSON.stringify(cleanLimits(b.chemistry)),
      mechanical: JSON.stringify(cleanMechanical(b.mechanical)),
      active: b.active === false ? 0 : 1,
      updated_at: now(),
      updated_by: c.me.name,
    };
    const mats = await materialCodes(c.db);
    const same = mats.get(code.toUpperCase());
    if (b.id) {
      if (same && same.id !== b.id) throw fail(400, `Grade ${code} already exists.`);
      const cur = [...mats.values()].find((m) => m.id === b.id);
      if (!cur) throw fail(404, "Grade not found.");
      if (String(cur.code).toUpperCase() !== code.toUpperCase()) {
        const used = (await all(c.db, "parts")).filter((p) => String(p.material_code).toUpperCase() === String(cur.code).toUpperCase());
        if (used.length) throw fail(400, `${used.length} part(s) use ${cur.code}, so its code can't change. Add a new grade instead.`);
      }
      await c.db("PATCH", "materials", `?id=eq.${q(b.id)}`, row);
    } else {
      if (same) throw fail(400, `Grade ${code} already exists.`);
      await c.db("POST", "materials", "", row);
    }
    await c.audit("materials.save", code, { family, active: row.active });
    return { ok: true };
  },

  async "drawings.add"(c, b) {
    c.need("drawings.edit");
    const r = await mustPart(c.db, b.part_no);
    const drawing_no = required(b.drawing_no, "Drawing number", 60);
    const rev = required(b.rev, "Drawing revision", 20);
    const url = text(b.url, 500);
    if (url && !/^https?:\/\//i.test(url)) throw fail(400, "The link must start with http:// or https://");
    const existing = (await c.db("GET", "drawings", `?part_key=eq.${q(r.part_key)}&limit=500`)) as Row[];
    if (existing.some((d) => d.drawing_no === drawing_no && d.rev === rev)) throw fail(400, `Drawing ${drawing_no} revision ${rev} is already listed.`);
    for (const d of existing.filter((d) => d.drawing_no === drawing_no && d.status === "current")) await c.db("PATCH", "drawings", `?id=eq.${q(d.id)}`, { status: "superseded" });
    await c.db("POST", "drawings", "", { part_key: r.part_key, part_no: r.part_no, drawing_no, rev, title: text(b.title, 120), url, status: "current", added_by: c.me.name, added_at: now() });
    await c.audit("drawings.add", r.part_no, { drawing_no, rev });
    return { ok: true };
  },

  async "drawings.remove"(c, b) {
    c.need("drawings.edit");
    const d = ((await c.db("GET", "drawings", `?id=eq.${q(b.id)}`)) as Row[])[0];
    if (!d) throw fail(404, "Drawing not found.");
    await c.db("DELETE", "drawings", `?id=eq.${q(d.id)}`);
    await c.audit("drawings.remove", d.part_no, { drawing_no: d.drawing_no, rev: d.rev });
    return { ok: true };
  },

  async "customers.save"(c, b) {
    c.need("drawings.edit");
    const r = await mustPart(c.db, b.part_no);
    const row = {
      part_key: r.part_key,
      part_no: r.part_no,
      customer_code: required(b.customer_code, "Customer code", 40),
      customer_name: text(b.customer_name, 120),
      customer_part_no: required(b.customer_part_no, "Customer part number", 60),
      customer_drawing_no: text(b.customer_drawing_no, 60),
      notes: text(b.notes, 300),
    };
    const list = (await c.db("GET", "customer_parts", `?part_key=eq.${q(r.part_key)}&limit=500`)) as Row[];
    if (list.some((x) => x.id !== b.id && x.customer_code.toUpperCase() === row.customer_code.toUpperCase())) throw fail(400, `This part already has a number for customer ${row.customer_code}.`);
    if (b.id) await c.db("PATCH", "customer_parts", `?id=eq.${q(b.id)}`, row);
    else await c.db("POST", "customer_parts", "", row);
    await c.audit("customers.save", r.part_no, { customer_code: row.customer_code, customer_part_no: row.customer_part_no });
    return { ok: true };
  },

  async "customers.remove"(c, b) {
    c.need("drawings.edit");
    const x = ((await c.db("GET", "customer_parts", `?id=eq.${q(b.id)}`)) as Row[])[0];
    if (!x) throw fail(404, "Not found.");
    await c.db("DELETE", "customer_parts", `?id=eq.${q(x.id)}`);
    await c.audit("customers.remove", x.part_no, { customer_code: x.customer_code });
    return { ok: true };
  },
};

// ---- read API v1 for other modules (approved data only, unless asked) ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  async parts(c, p) {
    const want = (p.get("status") ?? "approved").split(",");
    const rows = (await all(c.db, "parts")).filter((r) => want.includes(r.status));
    // A part that was approved and has a pending change is served with its approved values.
    return rows.map((r) => {
      const o = partOut(r);
      return { part_no: o.part_no, description: o.description, category: o.category, material_code: o.material_code, rev: o.rev, status: o.status, net_wt: o.net_wt, gross_wt: o.gross_wt, target_wt: o.target_wt, route: o.route };
    });
  },
  async part(c, p) {
    const r = await findPart(c.db, p.get("part_no"));
    if (!r) return null;
    const o = partOut(r);
    const customers = (await c.db("GET", "customer_parts", `?part_key=eq.${q(r.part_key)}&limit=200`)) as Row[];
    const drawings = ((await c.db("GET", "drawings", `?part_key=eq.${q(r.part_key)}&status=eq.current&limit=200`)) as Row[]).map((d) => ({ drawing_no: d.drawing_no, rev: d.rev, title: d.title, url: d.url }));
    const { pending_rev: _p, updated_at: _u, ...rest } = o;
    return { ...rest, drawings, customers: customers.map((x) => ({ customer_code: x.customer_code, customer_part_no: x.customer_part_no, customer_drawing_no: x.customer_drawing_no })) };
  },
  async materials(c) {
    return (await all(c.db, "materials")).filter((m) => m.active !== 0 && m.active !== "0").map((m) => ({ code: m.code, family: m.family, standard: m.standard, description: m.description, chemistry: parse(m.chemistry, {}), mechanical: parse(m.mechanical, {}) }));
  },
  async customer_parts(c, p) {
    const code = (p.get("customer_code") ?? "").toUpperCase();
    return (await all(c.db, "customer_parts"))
      .filter((x) => !code || String(x.customer_code).toUpperCase() === code)
      .map((x) => ({ part_no: x.part_no, customer_code: x.customer_code, customer_name: x.customer_name, customer_part_no: x.customer_part_no, customer_drawing_no: x.customer_drawing_no }));
  },
};

async function ec2(c: SysCtx) {
  const parts = await all(c.db, "parts");
  const drafts = (await all(c.db, "part_revisions", "?status=eq.draft")) as Row[];
  const approved = parts.filter((p) => p.status === "approved");
  const oldest = drafts.reduce((m, d) => Math.max(m, Date.now() - Date.parse(d.created_at)), 0);
  const waitingDays = Math.floor(oldest / 86_400_000);
  const noWeight = approved.filter((p) => p.net_wt === null || p.gross_wt === null).length;
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  if (drafts.length) alerts.push({ text: `${drafts.length} part change(s) waiting for approval${waitingDays ? `, oldest ${waitingDays} day(s)` : ""}`, level: waitingDays >= 3 ? "warn" : "info" });
  if (noWeight) alerts.push({ text: `${noWeight} approved part(s) without weights`, level: "warn" });
  return {
    asOf: now(),
    kpis: [
      { label: "Approved parts", value: approved.length },
      { label: "Changes awaiting approval", value: drafts.length, tone: drafts.length ? ("warn" as const) : ("good" as const) },
      { label: "Draft parts", value: parts.filter((p) => p.status === "draft").length },
    ],
    alerts,
  };
}

export default serve({
  id: "product-engineering",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: TABLES,
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "categories") {
      const list = parseCategories(v);
      if (!list.length) throw fail(400, "Keep at least one category.");
      return list.join(", ");
    }
    if (key === "rev_scheme") {
      if (v !== "letters" && v !== "numbers") throw fail(400, "Revisions are letters or numbers.");
      return v;
    }
    if (key === "four_eyes") return v === "1" ? "1" : "0";
    if (key === "weight_unit") {
      if (!["kg", "lb"].includes(v)) throw fail(400, "Weight unit is kg or lb.");
      return v;
    }
    return text(v, 200);
  },
  actions,
  read,
  ec2,
});


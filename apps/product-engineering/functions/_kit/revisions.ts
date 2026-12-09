// GENERATED from kit/functions/_kit/revisions.ts by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: change control for master records (a part, a pattern…).
// Copied into each app as functions/_kit/ by scripts/sync-kit.mjs. Edit kit/, never the copies.
//
// A record is edited as a draft revision. Approving the draft makes it the record's current revision;
// until then the approved values stay what every other module sees.
//
// The record's table needs: <keyCol>, status ('draft' | 'approved' | anything else = not editable),
// rev, pending_rev, approved_at, updated_at, updated_by, plus the controlled fields.
// The revisions table needs the columns in REV_TABLE_SQL.
import { fail, q, text, type Ctx, type Db, type Row } from "./core.ts";

export const REV_TABLE_SQL = (name: string) =>
  `CREATE TABLE IF NOT EXISTS ${name} (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
CREATE INDEX IF NOT EXISTS ${name}_ekey ON ${name} (ekey, status);`;

export interface RevSpec {
  /** The record table and its revisions table. */
  table: string;
  revTable: string;
  /** Column holding the record's normalised key (e.g. pattern_key). */
  keyCol: string;
  /** Column shown to people (e.g. pattern_code). */
  refCol: string;
  /** Controlled fields; JSON fields are stored as text. */
  fields: string[];
  jsonFields: string[];
  /** For the audit log, e.g. "patterns". */
  auditPrefix: string;
}

/** The revision after `rev`: A, B … Z, AA … (letters) or 1, 2 … (numbers). */
export function nextRev(rev: string, scheme: string): string {
  if (scheme === "numbers") {
    const n = Number(rev);
    return String(Number.isInteger(n) && n > 0 ? n + 1 : 1);
  }
  if (!/^[A-Z]+$/.test(rev)) return "A";
  const chars = rev.split("");
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i] !== "Z") {
      chars[i] = String.fromCharCode(chars[i].charCodeAt(0) + 1);
      return chars.join("");
    }
    chars[i] = "A";
  }
  return "A" + chars.join("");
}
export const firstRev = (scheme: string) => (scheme === "numbers" ? "1" : "A");

const parse = (s: unknown) => {
  try {
    return s ? JSON.parse(String(s)) : null;
  } catch {
    return null;
  }
};

/** The controlled values of a stored record (JSON fields parsed). */
export function dataOf(spec: RevSpec, r: Row): Row {
  return Object.fromEntries(spec.fields.map((f) => [f, spec.jsonFields.includes(f) ? parse(r[f]) : (r[f] ?? null)]));
}
/** Controlled values ready to store (JSON fields as text). */
export function dataRow(spec: RevSpec, d: Row): Row {
  return Object.fromEntries(spec.fields.map((f) => [f, spec.jsonFields.includes(f) ? JSON.stringify(d[f] ?? null) : (d[f] ?? null)]));
}
export function changedFields(spec: RevSpec, a: Row | null, b: Row): string[] {
  if (!a) return [...spec.fields];
  return spec.fields.filter((f) => JSON.stringify(a[f] ?? null) !== JSON.stringify(b[f] ?? null));
}

export async function draftOf(db: Db, spec: RevSpec, key: string) {
  return ((await db("GET", spec.revTable, `?ekey=eq.${q(key)}&status=eq.draft`)) as Row[])[0] ?? null;
}

/** A new record: stored as a draft with revision A (or 1) waiting for approval. */
export async function createRecord(c: Ctx, spec: RevSpec, key: string, ref: string, data: Row, extra: Row, note: string) {
  const at = new Date().toISOString();
  const rev = firstRev(c.settings.rev_scheme);
  await c.db("POST", spec.table, "", { [spec.keyCol]: key, [spec.refCol]: ref, ...dataRow(spec, data), ...extra, status: "draft", rev: "", pending_rev: rev, created_at: at, updated_at: at, updated_by: c.me.name });
  await c.db("POST", spec.revTable, "", { ekey: key, ref, rev, status: "draft", snapshot: JSON.stringify(data), changed: JSON.stringify(spec.fields), note: note || "New", created_by: c.me.uid, created_by_name: c.me.name, created_at: at });
  await c.audit(`${spec.auditPrefix}.create`, ref, { rev });
  return { rev };
}

/** Propose a change. A never-approved record is edited in place; an approved one gets a draft revision. */
export async function propose(c: Ctx, spec: RevSpec, r: Row, data: Row, note: string) {
  if (r.status !== "draft" && r.status !== "approved") throw fail(400, "This record can't be changed in its current state.");
  const key = r[spec.keyCol];
  const at = new Date().toISOString();
  const draft = await draftOf(c.db, spec, key);
  const base = r.status === "approved" ? dataOf(spec, r) : null;
  const changed = changedFields(spec, base, data);
  if (base && !changed.length) throw fail(400, "Nothing changed compared with the approved revision.");
  const rev = draft?.rev ?? (r.status === "approved" ? nextRev(r.rev, c.settings.rev_scheme) : firstRev(c.settings.rev_scheme));
  const row = { snapshot: JSON.stringify(data), changed: JSON.stringify(changed), note: text(note, 300) || draft?.note || "", created_by: c.me.uid, created_by_name: c.me.name, created_at: at };
  if (draft) await c.db("PATCH", spec.revTable, `?id=eq.${q(draft.id)}`, row);
  else await c.db("POST", spec.revTable, "", { ekey: key, ref: r[spec.refCol], rev, status: "draft", ...row });
  const patch: Row = { pending_rev: rev, updated_at: at, updated_by: c.me.name };
  if (r.status !== "approved") Object.assign(patch, dataRow(spec, data));
  await c.db("PATCH", spec.table, `?id=eq.${q(r.id)}`, patch);
  await c.audit(`${spec.auditPrefix}.propose`, r[spec.refCol], { rev, changed });
  return { rev, changed };
}

/** Approve the waiting draft. `check` throws when the draft can't be approved yet. */
export async function approve(c: Ctx, spec: RevSpec, r: Row, note: string, check?: (d: Row) => Promise<void> | void) {
  const key = r[spec.keyCol];
  const draft = await draftOf(c.db, spec, key);
  if (!draft) throw fail(400, "There is no change waiting for approval.");
  if (c.settings.four_eyes === "1" && draft.created_by === c.me.uid) throw fail(403, "Someone else must approve a change you made (four-eyes rule in Settings).");
  const d = parse(draft.snapshot);
  if (!d) throw fail(400, "This draft is damaged. Discard it and propose the change again.");
  if (check) await check(d);
  const at = new Date().toISOString();
  for (const old of (await c.db("GET", spec.revTable, `?ekey=eq.${q(key)}&status=eq.approved`)) as Row[]) await c.db("PATCH", spec.revTable, `?id=eq.${q(old.id)}`, { status: "superseded" });
  await c.db("PATCH", spec.revTable, `?id=eq.${q(draft.id)}`, { status: "approved", decided_by: c.me.uid, decided_by_name: c.me.name, decided_at: at, decision_note: text(note, 300) });
  await c.db("PATCH", spec.table, `?id=eq.${q(r.id)}`, { ...dataRow(spec, d), status: "approved", rev: draft.rev, pending_rev: "", approved_at: at, updated_at: at, updated_by: c.me.name });
  await c.audit(`${spec.auditPrefix}.approve`, r[spec.refCol], { rev: draft.rev });
  return { rev: draft.rev as string };
}

export async function reject(c: Ctx, spec: RevSpec, r: Row, note: string) {
  const draft = await draftOf(c.db, spec, r[spec.keyCol]);
  if (!draft) throw fail(400, "There is no change waiting for approval.");
  const why = text(note, 300);
  if (!why) throw fail(400, "A reason is required.");
  const at = new Date().toISOString();
  await c.db("PATCH", spec.revTable, `?id=eq.${q(draft.id)}`, { status: "rejected", decided_by: c.me.uid, decided_by_name: c.me.name, decided_at: at, decision_note: why });
  await c.db("PATCH", spec.table, `?id=eq.${q(r.id)}`, { pending_rev: "", updated_at: at, updated_by: c.me.name });
  await c.audit(`${spec.auditPrefix}.reject`, r[spec.refCol], { rev: draft.rev, note: why });
}

export async function discard(c: Ctx, spec: RevSpec, r: Row, approverPerm: string) {
  const draft = await draftOf(c.db, spec, r[spec.keyCol]);
  if (!draft) throw fail(400, "There is no draft to discard.");
  if (draft.created_by !== c.me.uid && !c.can(approverPerm)) throw fail(403, "Only the person who made the draft or an approver can discard it.");
  await c.db("DELETE", spec.revTable, `?id=eq.${q(draft.id)}`);
  await c.db("PATCH", spec.table, `?id=eq.${q(r.id)}`, { pending_rev: "", updated_at: new Date().toISOString(), updated_by: c.me.name });
  await c.audit(`${spec.auditPrefix}.discard`, r[spec.refCol], { rev: draft.rev });
}

/** Revision history, newest first, for the record's page. */
export async function history(db: Db, spec: RevSpec, key: string) {
  const revs = (await db("GET", spec.revTable, `?ekey=eq.${q(key)}&order=created_at.desc&limit=200`)) as Row[];
  return revs.map((v) => ({
    id: v.id,
    rev: v.rev,
    status: v.status,
    note: v.note ?? "",
    changed: parse(v.changed) ?? [],
    snapshot: parse(v.snapshot),
    created_by: v.created_by,
    created_by_name: v.created_by_name,
    created_at: v.created_at,
    decided_by_name: v.decided_by_name ?? "",
    decided_at: v.decided_at ?? null,
    decision_note: v.decision_note ?? "",
  }));
}

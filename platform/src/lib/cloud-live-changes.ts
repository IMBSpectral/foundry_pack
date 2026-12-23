import crypto from "node:crypto";
import fs from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { CloudError, cloudDbFile, cloudDir, cloudEngine, getCloud, openDatabase, pgTarget, updateCloud, type CloudConfig } from "./cloud";
import { withSqlite, type CloudDb, type Param } from "./cloud-db";
import { cloneDatabase, pgBackupName } from "./cloud-pg";
import { hasLive, liveId } from "./cloud-envs";
import { checkImport, describeImport, keepPreviewRowsOut, runImport, type ImportPart } from "./cloud-import";

/**
 * Changes to the live app's data (the database the published site uses), asked for by the
 * Builder agent and approved by a person: clear test data before launch, fix a wrong record,
 * delete rows someone asked to remove.
 *
 * Only row changes (INSERT / UPDATE / DELETE) on the app's own tables; never the schema (that's
 * a migration), sign-in accounts or the platform's own tables. Proposing rehearses the change on
 * Live and rolls it back, so the approval card shows how many rows each statement touches.
 * Approving backs Live up first (kept apart from the Test backups in the Cloud tab), then runs
 * every statement in one transaction: all or nothing.
 */

export type LiveChange = {
  id: string;
  description: string;
  sql: string;
  statements: { sql: string; rows: number }[];
  status: "pending" | "applied" | "rejected" | "failed";
  requestedAt: string;
  requestedBy: string | null;
  decidedAt?: string;
  decidedBy?: string | null;
  backup?: string;
  error?: string;
  /** An import_rows change: its rows are kept in a file beside the config, not in the SQL. */
  importFile?: string;
  /** A restore_live_data change: tables put back from a live backup, or rows a publish copied in taken out. */
  restore?: LiveRestore;
};

export type LiveRestore =
  | { kind: "tables"; backup: string; tables: string[]; withoutPublishCopies: boolean }
  | { kind: "publish-copy"; copiedAt: string; tables?: string[] };

type WithChanges = CloudConfig & { liveChanges?: LiveChange[] };

/** Statements of a script, split on semicolons outside quotes and comments. */
export function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q: string | null = null;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (q) {
      cur += c;
      if (c === q) {
        if (sql[i + 1] === q) cur += sql[++i];
        else q = null;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      q = c;
      cur += c;
    } else if (c === "-" && sql[i + 1] === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
    } else if (c === "/" && sql[i + 1] === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end < 0 ? sql.length : end + 1;
    } else if (c === ";") {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const PROTECTED = /(^|[^\w])("?)(_forge_\w*|auth_users|sqlite_\w*|pg_catalog|information_schema)\2([^\w]|$)/i;
const FORBIDDEN = /\b(attach|detach|pragma|vacuum|create|drop|alter|truncate|grant|revoke|copy|begin|commit|rollback|savepoint|reindex|analyze)\b/i;

/** Why a statement can't be a live data change, or null when it can. */
function refuse(stmt: string): string | null {
  const s = stmt.replace(/'(?:[^']|'')*'/g, "''");
  if (!/^\s*(with\b[\s\S]+?\)\s*)?(insert|update|delete)\b/i.test(s)) return "Only INSERT, UPDATE and DELETE are allowed here; table changes go through a migration.";
  if (FORBIDDEN.test(s)) return "Only row changes are allowed here (no table, index or transaction commands).";
  if (PROTECTED.test(s)) return "Sign-in accounts and the platform's own tables can't be changed here.";
  return null;
}

async function live(projectId: string): Promise<CloudDb> {
  const cfg = await getCloud(projectId);
  if (!cfg?.enabled) throw new CloudError("This app has no backend.", 409);
  if (!(await hasLive(projectId))) throw new CloudError("The app hasn't been published yet, so there's no live data. Change the preview's data instead.", 409);
  return openDatabase(liveId(projectId));
}

class Rehearsal extends Error {}

/** Run the statements on Live in one transaction and roll back: rows each would change. */
async function rehearse(projectId: string, statements: string[]) {
  const db = await live(projectId);
  const counts: number[] = [];
  try {
    await db.transaction(async (tx) => {
      for (const s of statements) counts.push((await tx.run(s)).changes);
      throw new Rehearsal();
    });
  } catch (e) {
    if (!(e instanceof Rehearsal)) throw new CloudError(`The change doesn't run on the live data: ${e instanceof Error ? e.message : String(e)}`, 400);
  }
  return counts;
}

/** Propose a change to the live data: checked and rehearsed, then waiting for approval. */
export async function proposeLiveChange(projectId: string, description: string, sql: string, requestedBy: string | null) {
  const statements = splitStatements(sql);
  if (!statements.length) throw new CloudError("No SQL to run.");
  if (statements.length > 50) throw new CloudError("At most 50 statements in one change.");
  for (const s of statements) {
    const why = refuse(s);
    if (why) throw new CloudError(`${why} (${s.slice(0, 80)})`);
  }
  const counts = await rehearse(projectId, statements);
  const change: LiveChange = {
    id: crypto.randomUUID().slice(0, 12),
    description: description.trim().slice(0, 300) || "Change the live data",
    sql: statements.join(";\n") + ";",
    statements: statements.map((s, i) => ({ sql: s, rows: counts[i] ?? 0 })),
    status: "pending",
    requestedAt: new Date().toISOString(),
    requestedBy,
  };
  await updateCloud(projectId, (c) => {
    const w = c as WithChanges;
    w.liveChanges = [...(w.liveChanges ?? []), change].slice(-30);
  });
  return change;
}

const importDir = (projectId: string) => path.join(cloudDir(projectId), "imports-live");
const importPath = (projectId: string, id: string) => path.join(importDir(projectId), `${id.replace(/[^\w-]/g, "")}.json`);
const COPIED_DDL = `CREATE TABLE IF NOT EXISTS _forge_copied (tbl TEXT NOT NULL, pk TEXT NOT NULL, copied_at TEXT NOT NULL, PRIMARY KEY (tbl, pk))`;

/** Everything an import does on Live, in one transaction: the rows, and keeping the preview's replaced rows from coming back on publish. */
async function importOnLive(projectId: string, tx: CloudDb, parts: ImportPart[]) {
  const counts = await runImport(tx, parts);
  await keepPreviewRowsOut(openDatabase(projectId), tx, parts);
  return counts;
}

/** Propose loading rows into the live data (import_rows): checked and rehearsed, then waiting for approval like any live change. */
export async function proposeLiveImport(projectId: string, description: string, parts: ImportPart[], requestedBy: string | null) {
  const db = await live(projectId);
  await checkImport(db, parts);
  await db.ensure(COPIED_DDL);
  let counts: number[] = [];
  try {
    await db.transaction(async (tx) => {
      counts = await importOnLive(projectId, tx, parts);
      throw new Rehearsal();
    });
  } catch (e) {
    if (!(e instanceof Rehearsal)) throw new CloudError(`The import doesn't run on the live data: ${e instanceof Error ? e.message : String(e)}`, 400);
  }
  const id = crypto.randomUUID().slice(0, 12);
  await fs.mkdir(importDir(projectId), { recursive: true });
  await fs.writeFile(importPath(projectId, id), JSON.stringify(parts));
  const lines = describeImport(parts);
  const change: LiveChange = {
    id,
    description: description.trim().slice(0, 300) || "Load rows into the live data",
    sql: lines.join(";\n") + ";",
    statements: lines.map((s, i) => ({ sql: s, rows: counts[i] ?? 0 })),
    status: "pending",
    requestedAt: new Date().toISOString(),
    requestedBy,
    importFile: id,
  };
  await updateCloud(projectId, (c) => {
    const w = c as WithChanges;
    w.liveChanges = [...(w.liveChanges ?? []), change].slice(-30);
  });
  return change;
}

export async function liveChanges(projectId: string): Promise<LiveChange[]> {
  return ((await getCloud(projectId)) as WithChanges | null)?.liveChanges ?? [];
}

const liveBackupDir = (projectId: string) => path.join(cloudDir(projectId), "backups-live");

/** A copy of Live as it is now, kept apart from the Test backups (never offered as a Test restore). */
async function backupLive(projectId: string, label: string) {
  const id = `${new Date().toISOString().replace(/[:.]/g, "-")}-${label}`;
  await fs.mkdir(liveBackupDir(projectId), { recursive: true });
  if ((await cloudEngine(projectId)) === "postgres") {
    const t = await pgTarget(liveId(projectId));
    const database = pgBackupName(projectId, `${projectId}:live:${id}`);
    await cloneDatabase(t.database, database, t.user);
    await fs.writeFile(path.join(liveBackupDir(projectId), `${id}.pgbackup.json`), JSON.stringify({ database, from: liveId(projectId), at: new Date().toISOString() }, null, 2));
  } else {
    await withSqlite(cloudDbFile(liveId(projectId)), (h) => h.prepare("VACUUM INTO ?").run(path.join(liveBackupDir(projectId), `${id}.sqlite`)));
  }
  return id;
}

async function setChange(projectId: string, id: string, patch: Partial<LiveChange>) {
  await updateCloud(projectId, (c) => {
    const w = c as WithChanges;
    w.liveChanges = (w.liveChanges ?? []).map((x) => (x.id === id ? { ...x, ...patch } : x));
  });
}

/** Approve: back Live up, then run the change in one transaction. */
export async function applyLiveChange(projectId: string, id: string, by: string | null) {
  const ch = (await liveChanges(projectId)).find((x) => x.id === id);
  if (!ch) throw new CloudError("That change doesn't exist.", 404);
  if (ch.status !== "pending") throw new CloudError(`That change was already ${ch.status}.`, 409);
  const db = await live(projectId);
  const parts = ch.importFile ? (JSON.parse(await fs.readFile(importPath(projectId, ch.importFile), "utf8")) as ImportPart[]) : null;
  if (parts) {
    await checkImport(db, parts);
    await db.ensure(COPIED_DDL);
  }
  const backup = await backupLive(projectId, "before-change");
  try {
    let applied: number[] = [];
    await db.transaction(async (tx) => {
      if (ch.restore) applied = await restoreOnLive(projectId, tx, ch.restore);
      else if (parts) applied = await importOnLive(projectId, tx, parts);
      else for (const s of ch.statements) applied.push((await tx.run(s.sql)).changes);
    });
    if (parts) await fs.rm(importPath(projectId, ch.importFile!), { force: true });
    await setChange(projectId, id, {
      status: "applied",
      decidedAt: new Date().toISOString(),
      decidedBy: by,
      backup,
      statements: ch.statements.map((s, i) => ({ ...s, rows: applied[i] ?? s.rows })),
    });
    return { backup, rows: applied.reduce((a, b) => a + b, 0) };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await setChange(projectId, id, { status: "failed", decidedAt: new Date().toISOString(), decidedBy: by, backup, error: error.slice(0, 500) });
    throw new CloudError(`The change failed and nothing was changed: ${error}`, 400);
  }
}

export async function rejectLiveChange(projectId: string, id: string, by: string | null) {
  const ch = (await liveChanges(projectId)).find((x) => x.id === id);
  if (!ch) throw new CloudError("That change doesn't exist.", 404);
  if (ch.status !== "pending") throw new CloudError(`That change was already ${ch.status}.`, 409);
  await setChange(projectId, id, { status: "rejected", decidedAt: new Date().toISOString(), decidedBy: by });
  if (ch.importFile) await fs.rm(importPath(projectId, ch.importFile), { force: true });
}

// ── Live backups: automatic copies, history, restore ─────────────────────

const quoteName = (n: string) => `"${n.replace(/"/g, '""')}"`;
const appTable = (n: string) => !/^(_forge_|sqlite_)/.test(n);
const countIn = (h: DatabaseSync, t: string) => Number((h.prepare(`SELECT COUNT(*) AS n FROM ${quoteName(t)}`).get() as { n: number }).n);
const backupTables = (h: DatabaseSync) =>
  (h.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name).filter(appTable);

async function liveBackupFile(projectId: string, backup: string) {
  if (!/^[\w.-]+$/.test(backup)) throw new CloudError(`There's no live backup "${backup}".`, 404);
  const file = path.join(liveBackupDir(projectId), `${backup}.sqlite`);
  await fs.access(file).catch(() => {
    throw new CloudError(`There's no live backup "${backup}". See live_data_history for the list.`, 404);
  });
  return file;
}

function readBackup<T>(file: string, fn: (h: DatabaseSync) => T): T {
  const h = new DatabaseSync(file, { readOnly: true });
  try {
    return fn(h);
  } finally {
    h.close();
  }
}

async function requireSqliteLive(projectId: string) {
  if ((await cloudEngine(projectId)) !== "sqlite") throw new CloudError("Restoring from a live backup is only available for SQLite backends; use the Cloud tab.", 400);
}

const gAuto = globalThis as unknown as { __forgeAutoLiveBackup?: Map<string, number> };
const lastAuto = (gAuto.__forgeAutoLiveBackup ??= new Map<string, number>());
const AUTO_KEEP = 30;

/**
 * A safety copy of Live before the live app itself changes data: a button that deletes rows or
 * "resets to demo data" runs through the app's own API and no approval card. At most one copy
 * every 5 minutes when rows are deleted (or a server function runs), every 6 hours for other
 * writes; the newest 30 are kept. They show in the Cloud tab's Live backups and can be restored.
 */
export async function autoBackupLive(projectId: string, risky: boolean) {
  const id = projectId.split("@")[0];
  if ((await cloudEngine(id)) !== "sqlite" || !(await hasLive(id))) return;
  const gap = risky ? 5 * 60_000 : 6 * 3600_000;
  const last = lastAuto.get(id) ?? 0;
  if (Date.now() - last < gap) return;
  lastAuto.set(id, Date.now());
  await backupLive(id, "auto");
  const dir = liveBackupDir(id);
  const autos = (await fs.readdir(dir)).filter((f) => f.endsWith("-auto.sqlite")).sort();
  for (const f of autos.slice(0, Math.max(0, autos.length - AUTO_KEEP))) await fs.rm(path.join(dir, f), { force: true });
}

/** What the live data holds now, its backups (newest first, rows per table), what publishes copied in, and recent live changes. */
export async function liveDataHistory(projectId: string) {
  const db = await live(projectId);
  const now: Record<string, number> = {};
  for (const t of (await db.tables()).filter(appTable)) now[t] = Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quoteName(t)}`))?.n ?? 0);
  const sqlite = (await cloudEngine(projectId)) === "sqlite";
  const names = (await fs.readdir(liveBackupDir(projectId)).catch(() => [] as string[])).filter((f) => f.endsWith(".sqlite") || f.endsWith(".pgbackup.json"));
  const backups = names
    .sort()
    .reverse()
    .slice(0, 20)
    .map((f) => {
      const id = f.replace(/\.(sqlite|pgbackup\.json)$/, "");
      if (!f.endsWith(".sqlite")) return { id, rows: null as Record<string, number> | null };
      try {
        return { id, rows: readBackup(path.join(liveBackupDir(projectId), f), (h) => Object.fromEntries(backupTables(h).map((t) => [t, countIn(h, t)]))) };
      } catch {
        return { id, rows: null };
      }
    });
  const publishCopies = await db
    .all<{ copied_at: string; tbl: string; n: number }>(`SELECT copied_at, tbl, COUNT(*) AS n FROM _forge_copied GROUP BY copied_at, tbl ORDER BY copied_at DESC LIMIT 40`)
    .catch(() => []);
  const changes = (await liveChanges(projectId)).slice(-10).map((c) => ({
    id: c.id,
    description: c.description,
    status: c.status,
    at: c.decidedAt ?? c.requestedAt,
    rows: c.statements.reduce((a, s) => a + s.rows, 0),
    backup: c.backup,
  }));
  return { now, backups, publishCopies, changes, canRestore: sqlite };
}

/** A read-only SELECT against one live backup (50 rows), to compare it with the live data before restoring. */
export async function queryLiveBackup(projectId: string, backup: string, sql: string) {
  await live(projectId);
  await requireSqliteLive(projectId);
  if (!/^\s*(SELECT|WITH)\b/i.test(sql) || /\b(attach|detach|pragma)\b/i.test(sql)) throw new CloudError("Only SELECT queries can be run on a backup.");
  const file = await liveBackupFile(projectId, backup);
  return readBackup(file, (h) =>
    (h.prepare(sql).all() as Record<string, unknown>[]).slice(0, 50).map((r) => ({ ...r, ...("password_hash" in r ? { password_hash: "[hidden]" } : {}) })),
  );
}

type Planned = { line: string; rows: number };

/** Rows of `table` in a backup, leaving out the ones a publish copied in from the preview. */
async function backupRows(projectId: string, file: string, table: string, cols: string[], keys: string[], skipCopies: boolean, db: CloudDb) {
  const rows = readBackup(file, (h) => h.prepare(`SELECT ${cols.map(quoteName).join(", ")} FROM ${quoteName(table)}`).all() as Record<string, unknown>[]);
  if (!skipCopies || !keys.length) return rows;
  const copied = new Set((await db.all<{ pk: string }>(`SELECT pk FROM _forge_copied WHERE tbl = ?`, [table]).catch(() => [])).map((r) => r.pk));
  if (!copied.size) return rows;
  return rows.filter((r) => !copied.has(JSON.stringify(keys.map((k) => String(r[k] ?? "")))));
}

async function sharedColumns(db: CloudDb, file: string, table: string) {
  const liveCols = await db.columns(table);
  const inBackup = readBackup(file, (h) => (h.prepare(`PRAGMA table_info(${quoteName(table)})`).all() as { name: string }[]).map((c) => c.name));
  if (!inBackup.length) throw new CloudError(`The backup has no table "${table}".`);
  const cols = liveCols.filter((c) => inBackup.includes(c.name));
  const keys = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
  return { cols: cols.map((c) => c.name), keys };
}

async function planRestore(projectId: string, db: CloudDb, r: LiveRestore): Promise<Planned[]> {
  const tables = new Set((await db.tables()).filter(appTable));
  if (r.kind === "tables") {
    const file = await liveBackupFile(projectId, r.backup);
    const out: Planned[] = [];
    for (const t of r.tables) {
      if (!tables.has(t)) throw new CloudError(`The live app has no table "${t}".`);
      if (t === "auth_users") throw new CloudError("Sign-in accounts (auth_users) can't be restored this way.");
      const { cols, keys } = await sharedColumns(db, file, t);
      const rows = await backupRows(projectId, file, t, cols, keys, r.withoutPublishCopies, db);
      const n = Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quoteName(t)}`))?.n ?? 0);
      out.push({ line: `Put ${t} back as it was in backup ${r.backup}: ${n} rows now, ${rows.length} after${r.withoutPublishCopies ? " (rows a publish copied from the preview left out)" : ""}`, rows: rows.length });
    }
    return out;
  }
  const groups = await db
    .all<{ tbl: string; pk: string }>(`SELECT tbl, pk FROM _forge_copied WHERE copied_at = ?`, [r.copiedAt])
    .catch(() => [] as { tbl: string; pk: string }[]);
  const byTable = new Map<string, string[]>();
  for (const g of groups) if (!r.tables || r.tables.includes(g.tbl)) byTable.set(g.tbl, [...(byTable.get(g.tbl) ?? []), g.pk]);
  if (!byTable.size) throw new CloudError(`No publish copied rows at ${r.copiedAt}. See live_data_history for the publish copies.`);
  const out: Planned[] = [];
  for (const [t, pks] of byTable) {
    if (!tables.has(t)) continue;
    const keys = (await db.columns(t)).filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    let present = 0;
    for (const pk of pks) {
      const vals = JSON.parse(pk) as string[];
      if (await db.get(`SELECT 1 AS x FROM ${quoteName(t)} WHERE ${keys.map((k) => `CAST(${quoteName(k)} AS TEXT) = ?`).join(" AND ")}`, vals)) present++;
    }
    out.push({ line: `Remove the ${present} ${t} row(s) the publish at ${r.copiedAt} copied in from the preview`, rows: present });
  }
  return out;
}

async function restoreOnLive(projectId: string, tx: CloudDb, r: LiveRestore): Promise<number[]> {
  await tx.exec("PRAGMA defer_foreign_keys = ON").catch(() => undefined);
  const out: number[] = [];
  if (r.kind === "tables") {
    const file = await liveBackupFile(projectId, r.backup);
    for (const t of r.tables) {
      const { cols, keys } = await sharedColumns(tx, file, t);
      const rows = await backupRows(projectId, file, t, cols, keys, r.withoutPublishCopies, tx);
      await tx.run(`DELETE FROM ${quoteName(t)}`);
      const insert = `INSERT INTO ${quoteName(t)} (${cols.map(quoteName).join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`;
      for (const row of rows) await tx.run(insert, cols.map((c) => (row[c] ?? null) as Param));
      out.push(rows.length);
    }
    return out;
  }
  const groups = await tx.all<{ tbl: string; pk: string }>(`SELECT tbl, pk FROM _forge_copied WHERE copied_at = ?`, [r.copiedAt]);
  const byTable = new Map<string, string[]>();
  for (const g of groups) if (!r.tables || r.tables.includes(g.tbl)) byTable.set(g.tbl, [...(byTable.get(g.tbl) ?? []), g.pk]);
  for (const [t, pks] of byTable) {
    const keys = (await tx.columns(t)).filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    let n = 0;
    // The _forge_copied markers stay, so the next publish doesn't copy these rows in again.
    for (const pk of pks) n += (await tx.run(`DELETE FROM ${quoteName(t)} WHERE ${keys.map((k) => `CAST(${quoteName(k)} AS TEXT) = ?`).join(" AND ")}`, JSON.parse(pk) as string[])).changes;
    out.push(n);
  }
  return out;
}

/** Propose putting live data back (tables from a live backup, or undoing a publish's copy): waits for approval like any live change. */
export async function proposeLiveRestore(projectId: string, description: string, restore: LiveRestore, requestedBy: string | null) {
  const db = await live(projectId);
  await requireSqliteLive(projectId);
  const planned = await planRestore(projectId, db, restore);
  const change: LiveChange = {
    id: crypto.randomUUID().slice(0, 12),
    description: description.trim().slice(0, 300) || "Put the live data back",
    sql: planned.map((p) => p.line).join(";\n") + ";",
    statements: planned.map((p) => ({ sql: p.line, rows: p.rows })),
    status: "pending",
    requestedAt: new Date().toISOString(),
    requestedBy,
    restore,
  };
  await updateCloud(projectId, (c) => {
    const w = c as WithChanges;
    w.liveChanges = [...(w.liveChanges ?? []), change].slice(-30);
  });
  return change;
}

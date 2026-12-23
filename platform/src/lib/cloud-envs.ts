import fs from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { cloudDbFile, cloudEngine, dataExists, getCloud, openDatabase, pgTarget, pgValue, type Migration } from "./cloud";
import type { CloudDb, Param } from "./cloud-db";
import { withSqlite } from "./cloud-db";
import { cloneDatabase, pgDatabaseName } from "./cloud-pg";
import { splitStatements } from "./cloud-live-changes";
import { SITES_HOST } from "./site-host";

/**
 * Test and Live environments for a Forge Cloud backend. Until the first
 * publish there is one database, Test. The first publish creates Live as a
 * copy of Test (schema and data); after that the published site and custom
 * domain use Live while the preview and drafts keep using Test, and each
 * publish applies to Live the database changes it hasn't had yet. Storage,
 * server functions, secrets and access rules are shared by both.
 *
 * SQLite: Live is a second file, first made with VACUUM INTO. Postgres: Live
 * is a second database (fc_<project>_live), first made with CREATE DATABASE
 * … TEMPLATE (an exact copy, sequences included). Later publishes replay the
 * migrations Live hasn't had, each in its own transaction, on both engines.
 */

export const liveId = (projectId: string) => `${projectId.split("@")[0]}@live`;

// Live, once made, stays: remember it so requests from the published site don't each ask the database server.
const gl = globalThis as unknown as { __forgeCloudLive?: Set<string> };
const knownLive = (gl.__forgeCloudLive ??= new Set<string>());

export async function hasLive(projectId: string) {
  const id = liveId(projectId);
  if (knownLive.has(id)) return true;
  const yes = await dataExists(id);
  if (yes) knownLive.add(id);
  return yes;
}

/** Forget that Live exists (the backend was turned off or moved to another engine). */
export function forgetLive(projectId: string) {
  knownLive.delete(liveId(projectId));
}

/** The data id for an environment name from the Cloud tab. */
export async function envDataId(projectId: string, env: string | null) {
  return env === "live" && (await hasLive(projectId)) ? liveId(projectId) : projectId;
}

/**
 * Called after a publish: create Live from Test the first time, otherwise
 * bring Live's schema up to date. Returns what happened, for the publish log.
 */
/**
 * A statement that removes data. Changes made in the preview are replayed on Live at publish, and
 * those are meant to be schema changes; a clean-up of the preview's rows (DELETE FROM heat_entries)
 * replayed on Live wipes the real data. So publishing never runs these on Live: they are left out,
 * reported, and a deliberate Live change (with its own backup) is the way to remove live data.
 * Dropping a table is allowed only when the same change first copies its rows elsewhere (the usual
 * "rebuild a table" pattern).
 */
export function removesData(statement: string, whole: string) {
  const s = statement.replace(/\s+/g, " ").trim();
  if (/^(WITH\b.*\b)?(DELETE\s+FROM|TRUNCATE)\b/i.test(s)) return true;
  if (/^(REPLACE\s+INTO|INSERT\s+OR\s+REPLACE\s+INTO)\b/i.test(s)) return true;
  if (/^ALTER\s+TABLE\b.*\bDROP\s+(COLUMN\s+)?(?!CONSTRAINT\b|DEFAULT\b|NOT\b)/i.test(s)) return true;
  const drop = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?["`]?([\w.]+)["`]?/i.exec(s);
  if (drop) {
    const name = drop[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const copied = new RegExp(`INSERT\\s+INTO\\b[\\s\\S]*?\\bSELECT\\b[\\s\\S]*?\\bFROM\\s+["\`]?${name}["\`]?\\b`, "i").test(whole);
    return !copied;
  }
  return false;
}

export async function syncLive(
  projectId: string,
): Promise<{ created: boolean; applied: string[]; failed: { id: string; error: string }[]; withheld: { description: string; statements: string[] }[] }> {
  const cfg = await getCloud(projectId);
  if (!cfg?.enabled) return { created: false, applied: [], failed: [], withheld: [] };
  if (!(await hasLive(projectId))) {
    if ((await cloudEngine(projectId)) === "postgres") {
      // An exact copy of Test's database, owned by the project's role.
      const t = await pgTarget(projectId);
      await cloneDatabase(t.database, pgDatabaseName(liveId(projectId)), t.user);
    } else {
      const target = cloudDbFile(liveId(projectId));
      await fs.mkdir(path.dirname(target), { recursive: true });
      // A consistent copy of Test, schema and data, migration history included.
      await withSqlite(cloudDbFile(projectId), (h) => h.prepare("VACUUM INTO ?").run(target));
    }
    return { created: true, applied: [], failed: [], withheld: [] };
  }
  const test = openDatabase(projectId);
  const live = openDatabase(liveId(projectId));
  const done = new Set((await live.all<{ id: string }>("SELECT id FROM _forge_migrations WHERE status = 'applied'")).map((r) => r.id));
  const todo = (await test.all<Migration>("SELECT * FROM _forge_migrations WHERE status = 'applied' ORDER BY applied_at ASC")).filter((m) => !done.has(m.id));
  const applied: string[] = [];
  const failed: { id: string; error: string }[] = [];
  const withheld: { description: string; statements: string[] }[] = [];
  for (const m of todo) {
    const statements = splitStatements(m.sql);
    const removing = statements.filter((s) => removesData(s, m.sql));
    const safe = statements.filter((s) => !removing.includes(s));
    if (removing.length) withheld.push({ description: m.description, statements: removing.map((s) => s.slice(0, 300)) });
    try {
      await live.transaction(async (tx) => {
        for (const s of safe) await tx.exec(s);
        await tx.run(
          `INSERT INTO _forge_migrations (id, description, sql, status, created_at, applied_at) VALUES (?, ?, ?, 'applied', ?, ?)
           ON CONFLICT (id) DO UPDATE SET status = 'applied', applied_at = excluded.applied_at, error = NULL`,
          [m.id, m.description, m.sql, m.created_at, new Date().toISOString()],
        );
      });
      applied.push(m.description);
    } catch (e) {
      failed.push({ id: m.id, error: e instanceof Error ? e.message : String(e) });
      // Later changes may depend on this one, so stop here.
      break;
    }
  }
  return { created: false, applied, failed, withheld };
}

/** Which environment a request to the app's API belongs to: the live site and custom domain use Live. */
export async function liveForOrigin(projectId: string, origin: string | null) {
  if (!origin || !(await hasLive(projectId))) return false;
  const p = await db.project.findUnique({ where: { id: projectId }, select: { subdomain: true, customDomain: true } });
  if (!p) return false;
  const host = SITES_HOST;
  try {
    const o = new URL(origin);
    return o.host === `${p.subdomain}.${host}` || (!!p.customDomain && o.host === p.customDomain);
  } catch {
    return false;
  }
}

// ── Records: Test → Live ──────────────────────────────────────────────────

export type RecordsCopied = { tables: { table: string; rows: number }[]; skipped: { table: string; reason: string }[] };

/** Rows a table may hold before it is left out of the copy (a bulk table is data, not setup). */
const COPY_LIMIT = 20_000;
/** Bookkeeping tables (logs, runs, codes, migrations) stay per environment. Accounts (auth_users) are copied. */
const NOT_COPIED = /^(_forge_|sqlite_)/;
const quoteName = (n: string) => `"${n.replace(/"/g, '""')}"`;
/** Sign-in and permission tables: a preview account or role still goes live, even once Live has its own. */
const ACCOUNT_TABLE = /(^|_)(auth|users?|accounts?|roles?|permissions?|members?|profiles?)(_|$)/i;
/** Activity tables stay per environment. */
const LOG_TABLE = /(^|_)(audit|logs?|events?|history|activity|sessions?)(_|$)/i;

/**
 * Called after a publish: copy into Live the records and accounts made in Test (the preview)
 * that Live doesn't have yet — an admin login, roles, and the rows of a table the live app has
 * nothing in yet (a new lookup list). Once the live app keeps its own records in a table, that
 * table is left alone: preview rows are test entries, and copying them duplicates live data.
 * Log tables are never copied.
 *
 * Only ever adds. A row already in Live (same key) is left as Live has it, so nothing the live
 * app's users did is overwritten or deleted. Each copied row is remembered in Live, so a record
 * someone later deletes on the live site isn't brought back by the next publish. Tables keyed by
 * a number are skipped: Test's row 5 and Live's row 5 are unrelated records, so copying by number
 * would attach rows to the wrong parent.
 */
export async function copyNewRecords(projectId: string): Promise<RecordsCopied> {
  const out: RecordsCopied = { tables: [], skipped: [] };
  const cfg = await getCloud(projectId);
  if (!cfg?.enabled || !(await hasLive(projectId))) return out;
  const test = openDatabase(projectId);
  const live = openDatabase(liveId(projectId));
  const pg = (await live.engine()) === "postgres";
  await live.ensure(`CREATE TABLE IF NOT EXISTS _forge_copied (tbl TEXT NOT NULL, pk TEXT NOT NULL, copied_at TEXT NOT NULL, PRIMARY KEY (tbl, pk))`);

  const liveTables = new Set(await live.tables());
  type Plan = { table: string; cols: string[]; types: Map<string, string>; keys: string[]; parents: string[] };
  const plans: Plan[] = [];
  for (const table of await test.tables()) {
    if (NOT_COPIED.test(table) || !liveTables.has(table)) continue;
    const [tc, lc] = await Promise.all([test.columns(table), live.columns(table)]);
    const lnames = new Set(lc.map((c) => c.name));
    const cols = tc.filter((c) => lnames.has(c.name));
    const keys = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk);
    const numbered = keys.length === 1 && /int|serial|number|numeric/i.test(keys[0].type);
    if (!keys.length || numbered) {
      // Said only when the preview holds more rows than the live app, i.e. something is being left behind.
      const n = async (d: CloudDb) => Number((await d.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${quoteName(table)}`))?.n ?? 0);
      if ((await n(test)) > (await n(live))) {
        out.skipped.push({
          table,
          reason: numbered ? "its rows are numbered, and the preview's numbers don't match the live app's" : "it has no key, so copied rows couldn't be told apart",
        });
      }
      continue;
    }
    // Logs are each environment's own history: the preview's page views aren't live activity.
    if (LOG_TABLE.test(table)) continue;
    // A table the live app already keeps records in is its data: the preview's rows are test entries
    // with their own ids, and copying them doubles every record (8 Dec: 374 preview heat entries landed
    // beside live's own). Only accounts and permissions are still added, by key.
    if (!ACCOUNT_TABLE.test(table) && (await live.get(`SELECT 1 AS x FROM ${quoteName(table)} LIMIT 1`))) continue;
    const fks = await test.foreignKeys(table).catch(() => []);
    plans.push({
      table,
      cols: cols.map((c) => c.name),
      types: new Map(cols.map((c) => [c.name, c.type])),
      keys: keys.map((c) => c.name),
      parents: [...new Set(fks.map((f) => f.table).filter((t) => t !== table))],
    });
  }
  // Parents before children, so a copied row's foreign keys find their target.
  const order: Plan[] = [];
  const placed = new Set<string>();
  const byName = new Map(plans.map((p) => [p.table, p]));
  const visit = (p: Plan, seen: Set<string>) => {
    if (placed.has(p.table) || seen.has(p.table)) return;
    seen.add(p.table);
    for (const parent of p.parents) {
      const pp = byName.get(parent);
      if (pp) visit(pp, seen);
    }
    placed.add(p.table);
    order.push(p);
  };
  for (const p of plans) visit(p, new Set());

  const value = (v: unknown, type: string): Param => {
    if (v instanceof Date) return v.toISOString();
    if (v instanceof Uint8Array) return v;
    if (!pg) return v === undefined ? null : typeof v === "boolean" ? (v ? 1 : 0) : typeof v === "object" && v !== null ? JSON.stringify(v) : (v as Param);
    return pgValue(v, type);
  };
  const keyOf = (row: Record<string, unknown>, keys: string[]) => JSON.stringify(keys.map((k) => String(row[k] ?? "")));
  const now = new Date().toISOString();

  for (const p of order) {
    const t = quoteName(p.table);
    const count = (await test.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t}`))?.n ?? 0;
    if (!count) continue;
    if (Number(count) > COPY_LIMIT) {
      out.skipped.push({ table: p.table, reason: `it has ${count} rows in Test; tables over ${COPY_LIMIT.toLocaleString()} aren't copied` });
      continue;
    }
    const keyList = p.keys.map(quoteName).join(", ");
    const [rows, inLive, done] = await Promise.all([
      test.all<Record<string, unknown>>(`SELECT ${p.cols.map(quoteName).join(", ")} FROM ${t}`),
      live.all<Record<string, unknown>>(`SELECT ${keyList} FROM ${t}`),
      live.all<{ pk: string }>(`SELECT pk FROM _forge_copied WHERE tbl = ?`, [p.table]),
    ]);
    const skip = new Set([...inLive.map((r) => keyOf(r, p.keys)), ...done.map((r) => r.pk)]);
    const todo = rows.filter((r) => !skip.has(keyOf(r, p.keys)));
    if (!todo.length) continue;
    const insert = `INSERT INTO ${t} (${p.cols.map(quoteName).join(", ")}) VALUES (${p.cols.map(() => "?").join(", ")}) ON CONFLICT DO NOTHING`;
    let n = 0;
    await live.transaction(async (tx: CloudDb) => {
      for (const r of todo) {
        const res = await tx.run(insert, p.cols.map((c) => value(r[c], p.types.get(c) ?? "")));
        await tx.run(`INSERT INTO _forge_copied (tbl, pk, copied_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, [p.table, keyOf(r, p.keys), now]);
        n += res.changes > 0 ? 1 : 0;
      }
    }).catch((e) => {
      out.skipped.push({ table: p.table, reason: `the copy failed and changed nothing: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300) });
      n = -1;
    });
    if (n > 0) out.tables.push({ table: p.table, rows: n });
  }
  return out;
}

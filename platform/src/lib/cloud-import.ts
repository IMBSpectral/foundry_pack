import crypto from "node:crypto";
import { CloudError, quoteIdent } from "./cloud";
import type { CloudDb, ColumnInfo, Param } from "./cloud-db";

/**
 * Loading rows from a file (Excel, CSV, JSON) into a Cloud project's tables, for the Builder
 * agent's import_rows tool: "replace the workers with this sheet", "load October's entries".
 *
 * An import is prepared once (columns checked against the table, ids filled in) and can then be
 * run on the preview database, the live one, or both with the same rows. Using the same ids on
 * both matters: publishing copies preview rows the live app doesn't have, so rows imported
 * separately into each would arrive twice.
 *
 * Every part of an import runs in one transaction on each database: all or nothing.
 */

export type ImportPart = {
  table: string;
  /** "replace" deletes every row of the table first; "append" only adds. */
  mode: "append" | "replace";
  columns: string[];
  rows: Param[][];
  /** Where the rows came from, for the approval card: "WELDER LIST in welders.xlsx". */
  source: string;
};

export const IMPORT_MAX_ROWS = 50_000;
const BLOCKED = /^(_forge_|auth_users$|sqlite_|pg_)/i;
const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** A column name as people write it in a sheet heading: "Worker Code" → "worker_code". */
export const normalName = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

function fillsId(c: ColumnInfo | undefined, pg: boolean) {
  if (!c) return false;
  return pg ? /^(text|uuid|character varying.*)$/i.test(c.type) && c.dflt_value === null : c.type.toUpperCase() === "TEXT";
}

function cell(v: unknown): Param {
  if (v === undefined || v === null) return null;
  if (typeof v === "string") return v.trim() === "" ? null : v;
  if (typeof v === "number" || typeof v === "boolean") return v;
  if (v instanceof Date) return v.toISOString();
  return JSON.stringify(v);
}

/**
 * Check records against the table and turn them into rows: unknown columns are an error
 * (naming the table's real ones), ids are filled in where the table expects the server to.
 */
export async function prepareImport(
  db: CloudDb,
  part: { table: string; mode: "append" | "replace"; records: Record<string, unknown>[]; source: string },
): Promise<ImportPart> {
  const { table } = part;
  if (!IDENT.test(table) || BLOCKED.test(table)) throw new CloudError(`"${table}" can't be imported into (sign-in accounts and the platform's own tables are off limits).`);
  if (!(await db.tables()).includes(table)) throw new CloudError(`There's no table "${table}". Create it with a migration first.`);
  if (part.records.length > IMPORT_MAX_ROWS) throw new CloudError(`At most ${IMPORT_MAX_ROWS.toLocaleString()} rows in one import (this has ${part.records.length.toLocaleString()}).`);
  const cols = await db.columns(table);
  const names = new Set(cols.map((c) => c.name));
  const unknown = new Set<string>();
  for (const r of part.records) for (const k of Object.keys(r)) if (!names.has(k)) unknown.add(k);
  if (unknown.size)
    throw new CloudError(`${[...unknown].slice(0, 10).join(", ")} ${unknown.size === 1 ? "isn't a column" : "aren't columns"} of ${table}. Its columns: ${cols.map((c) => c.name).join(", ")}.`);
  const pg = (await db.engine()) === "postgres";
  const idCol = cols.find((c) => c.name === "id");
  const fill = fillsId(idCol, pg);
  const used = new Set<string>();
  for (const r of part.records) for (const k of Object.keys(r)) used.add(k);
  if (fill) used.add("id");
  const columns = cols.map((c) => c.name).filter((n) => used.has(n));
  if (!columns.length && part.records.length) throw new CloudError(`None of the mapped columns are in ${table}.`);
  const rows = part.records.map((r) => columns.map((c) => (c === "id" && fill && (r.id === undefined || r.id === null || r.id === "") ? crypto.randomUUID() : cell(r[c]))));
  return { table, mode: part.mode, columns, rows, source: part.source };
}

/** Make sure a prepared import still fits the database it's about to run on (live may differ from preview). */
export async function checkImport(db: CloudDb, parts: ImportPart[]) {
  const tables = new Set(await db.tables());
  for (const p of parts) {
    if (!tables.has(p.table)) throw new CloudError(`The live database has no table "${p.table}" yet. Publish first, so the live app gets the preview's tables.`);
    const names = new Set((await db.columns(p.table)).map((c) => c.name));
    const missing = p.columns.filter((c) => !names.has(c));
    if (missing.length) throw new CloudError(`The live ${p.table} table has no ${missing.join(", ")} column yet. Publish first, so the live app gets the preview's tables.`);
  }
}

/** One line per statement, for the approval card and the Builder's report. */
export function describeImport(parts: ImportPart[]) {
  const out: string[] = [];
  for (const p of parts) {
    if (p.mode === "replace") out.push(`DELETE FROM ${p.table}`);
    out.push(`INSERT INTO ${p.table} (${p.columns.join(", ")}): ${p.rows.length.toLocaleString()} rows from ${p.source}`);
  }
  return out;
}

/** Run the import inside a transaction the caller holds; rows changed per statement, in describeImport's order. */
export async function runImport(tx: CloudDb, parts: ImportPart[]) {
  const counts: number[] = [];
  for (const p of parts) {
    const t = quoteIdent(p.table);
    if (p.mode === "replace") counts.push((await tx.run(`DELETE FROM ${t}`)).changes);
    let n = 0;
    if (p.rows.length) {
      // Several rows per INSERT, within both engines' limit on parameters.
      const per = Math.max(1, Math.min(500, Math.floor(30_000 / p.columns.length)));
      const head = `INSERT INTO ${t} (${p.columns.map(quoteIdent).join(", ")}) VALUES `;
      const one = `(${p.columns.map(() => "?").join(", ")})`;
      for (let i = 0; i < p.rows.length; i += per) {
        const chunk = p.rows.slice(i, i + per);
        n += (await tx.run(head + chunk.map(() => one).join(", "), chunk.flat())).changes;
      }
    }
    counts.push(n);
  }
  return counts;
}

/**
 * After a "replace" on the live database: the preview's current rows of that table must not come
 * back on the next publish (which copies preview rows the live app doesn't have). Mark them as
 * already copied, in the same bookkeeping table publishing uses.
 */
export async function keepPreviewRowsOut(test: CloudDb, liveTx: CloudDb, parts: ImportPart[]) {
  const now = new Date().toISOString();
  for (const p of parts) {
    if (p.mode !== "replace") continue;
    if (!(await test.tables()).includes(p.table)) continue;
    const keys = (await test.columns(p.table)).filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    if (!keys.length) continue;
    const rows = await test.all<Record<string, unknown>>(`SELECT ${keys.map(quoteIdent).join(", ")} FROM ${quoteIdent(p.table)}`);
    for (const r of rows) {
      await liveTx.run(`INSERT INTO _forge_copied (tbl, pk, copied_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, [
        p.table,
        JSON.stringify(keys.map((k) => String(r[k] ?? ""))),
        now,
      ]);
    }
  }
}

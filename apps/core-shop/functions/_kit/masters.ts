// GENERATED from kit/functions/_kit/masters.ts by scripts/sync-kit.mjs. Edit kit/, not this copy.
// Foundry module kit: a local copy of master data owned by another module (e.g. approved parts from
// Product & Engineering). The owner module stays the only place records are created; this copy lets
// the module keep working when the owner is unreachable, and says how old it is.
// Copied into each app as functions/_kit/ by scripts/sync-kit.mjs. Edit kit/, never the copies.
import { all, q, readModule, type Db, type Row } from "./core.ts";

export const MASTER_TABLE_SQL = (name: string) =>
  `CREATE TABLE IF NOT EXISTS ${name} (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS ${name}_key ON ${name} (ref_key);`;

export interface MasterSpec {
  /** Env prefix of the owner module: <PREFIX>_URL, <PREFIX>_READ_KEY, <PREFIX>_ANON_KEY. */
  prefix: string;
  /** Read API name on the owner, e.g. "parts". */
  name: string;
  /** Local cache table (MASTER_TABLE_SQL). */
  table: string;
  /** The record's id as shown, e.g. its part number. */
  refOf: (r: Row) => string;
  /** Extra query parameters for the read (e.g. { status: "approved,draft" }). */
  params?: Record<string, string>;
}
const META = "__meta__";
export const masterKey = (ref: string) => ref.trim().toUpperCase();

export type MasterState = { connected: boolean; syncedAt: string | null; error: string | null; count: number };

/** Fetch from the owner and update the copy. Records no longer served are marked gone, never deleted. */
export async function syncMaster(db: Db, spec: MasterSpec): Promise<MasterState> {
  const rows = await all(db, spec.table);
  const meta = rows.find((r) => r.ref_key === META);
  const at = new Date().toISOString();
  let list: Row[] | null;
  try {
    list = await readModule<Row[]>(spec.prefix, spec.name, spec.params);
  } catch (e: any) {
    const error = String(e?.message ?? e).slice(0, 300);
    const m = { data: JSON.stringify({ error, tried_at: at }) };
    if (meta) await db("PATCH", spec.table, `?id=eq.${q(meta.id)}`, m);
    else await db("POST", spec.table, "", { ref_key: META, ref: META, ...m });
    return { connected: true, syncedAt: meta?.synced_at ?? null, error, count: rows.filter((r) => r.ref_key !== META && !r.gone).length };
  }
  if (!list) return { connected: false, syncedAt: null, error: null, count: rows.filter((r) => r.ref_key !== META && !r.gone).length };
  const have = new Map(rows.filter((r) => r.ref_key !== META).map((r) => [r.ref_key, r]));
  const seen = new Set<string>();
  for (const item of list) {
    const ref = spec.refOf(item);
    if (!ref) continue;
    const key = masterKey(ref);
    seen.add(key);
    const data = JSON.stringify(item);
    const ex = have.get(key);
    if (!ex) await db("POST", spec.table, "", { ref_key: key, ref, data, gone: 0, synced_at: at });
    else if (ex.data !== data || ex.gone) await db("PATCH", spec.table, `?id=eq.${q(ex.id)}`, { ref, data, gone: 0, synced_at: at });
  }
  for (const [key, ex] of have) if (!seen.has(key) && !ex.gone) await db("PATCH", spec.table, `?id=eq.${q(ex.id)}`, { gone: 1, synced_at: at });
  const m = { data: JSON.stringify({ error: null, tried_at: at }), synced_at: at };
  if (meta) await db("PATCH", spec.table, `?id=eq.${q(meta.id)}`, m);
  else await db("POST", spec.table, "", { ref_key: META, ref: META, ...m });
  return { connected: true, syncedAt: at, error: null, count: seen.size };
}

/** The local copy (current records only) and its state. Syncs first when older than maxAgeMs. */
export async function readMaster(db: Db, spec: MasterSpec, maxAgeMs = 10 * 60_000): Promise<{ items: Row[]; state: MasterState }> {
  let rows = await all(db, spec.table);
  const meta = rows.find((r) => r.ref_key === META);
  const tried = (() => {
    try {
      return JSON.parse(meta?.data ?? "{}").tried_at as string | undefined;
    } catch {
      return undefined;
    }
  })();
  let state: MasterState | null = null;
  if (!tried || Date.now() - Date.parse(tried) > maxAgeMs) {
    state = await syncMaster(db, spec);
    rows = await all(db, spec.table);
  }
  const items = rows
    .filter((r) => r.ref_key !== META && !r.gone)
    .map((r) => {
      try {
        return JSON.parse(r.data);
      } catch {
        return null;
      }
    })
    .filter(Boolean) as Row[];
  if (!state) {
    let error: string | null = null;
    try {
      error = JSON.parse(meta?.data ?? "{}").error ?? null;
    } catch {}
    state = { connected: !!process.env[`${spec.prefix}_URL`], syncedAt: meta?.synced_at ?? null, error, count: items.length };
  }
  return { items, state };
}

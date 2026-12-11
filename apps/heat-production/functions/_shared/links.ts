// Optional links to other Foundry modules, read on the server so their keys never reach the browser.
// Nothing here runs unless the server secrets are set (docs/CONTRACTS.md, "Links"):
//   PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY   Product & Engineering (02): part weights and grade
//   PATTERN_URL, PATTERN_READ_KEY, PATTERN_ANON_KEY   Pattern & Tooling (03): cavities and parts made together
// Without them the app works as before and the tonnage shows "not connected".
import { emptyCtx, fromPatterns, partsFromProduct, type PatternInfo, type TonCtx } from "./tonnage.ts";

type Row = Record<string, any>;
export interface LinkState { linked: boolean; error: string | null }

/** On a PC test setup, localhost inside the function container is the container; use the PC's IP instead. */
async function reachable(u: string): Promise<string> {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(?=[:/])/.test(u)) return u;
  try {
    const dns = await import("node:dns");
    const { address } = await dns.promises.lookup("host.docker.internal", { family: 4 });
    return u.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)/, `$1${address}`);
  } catch {
    return u;
  }
}

export const isLinked = (prefix: string) => !!process.env[`${prefix}_URL`] && !!process.env[`${prefix}_READ_KEY`];

// Short in-memory cache, so the dashboards don't call the other module on every request.
const cache = new Map<string, { at: number; data: unknown }>();
async function read<T>(prefix: string, name: string): Promise<T> {
  const ck = `${prefix}|${name}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < 60_000) return hit.data as T;
  const u = new URL(await reachable(process.env[`${prefix}_URL`] ?? ""));
  u.searchParams.set("action", "read");
  u.searchParams.set("v", "1");
  u.searchParams.set("name", name);
  const r = await fetch(u, { headers: { "x-api-key": process.env[`${prefix}_READ_KEY`] ?? "", apikey: process.env[`${prefix}_ANON_KEY`] ?? "" }, signal: AbortSignal.timeout(8000) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error ?? `read failed (${r.status})`);
  cache.set(ck, { at: Date.now(), data: d.data });
  return d.data as T;
}

export interface Masters {
  product: LinkState;
  pattern: LinkState;
  /** approved parts from 02: part_no, description, material_code, gross_wt, net_wt */
  parts: Row[];
  /** approved patterns from 03: pattern_code, pair_group_id, layout */
  patterns: PatternInfo[];
}

/** Reads 02's parts and 03's patterns. Each link is optional and reports its own error. */
export async function readMasters(): Promise<Masters> {
  const one = async <T>(prefix: string, name: string): Promise<{ state: LinkState; data: T[] }> => {
    if (!isLinked(prefix)) return { state: { linked: false, error: null }, data: [] };
    try {
      const d = await read<T[]>(prefix, name);
      return { state: { linked: true, error: null }, data: Array.isArray(d) ? d : [] };
    } catch (e) {
      return { state: { linked: true, error: (e as Error).message }, data: [] };
    }
  };
  const [p, t] = await Promise.all([one<Row>("PRODUCT", "parts"), one<Row>("PATTERN", "patterns")]);
  return {
    product: p.state,
    pattern: t.state,
    parts: p.data.map((r) => ({ part_no: String(r.part_no ?? ""), description: String(r.description ?? ""), material_code: String(r.material_code ?? ""), gross_wt: r.gross_wt ?? null, net_wt: r.net_wt ?? null })),
    patterns: t.data.map((r) => ({ pattern_code: String(r.pattern_code ?? ""), pair_group_id: r.pair_group_id ?? null, layout: Array.isArray(r.layout) ? r.layout : [] })),
  };
}

/**
 * The tonnage context, or null when Product & Engineering (weights, grade) is not linked or not answering.
 * Without Pattern & Tooling the cavities are unknown: the grade is still sent, but weight_kg stays null.
 * A missing source sends null, never 0.
 */
export function ctxOf(m: Masters): TonCtx | null {
  if (!m.product.linked || m.product.error) return null;
  const ctx = emptyCtx();
  ctx.parts = partsFromProduct(m.parts);
  if (m.pattern.linked && !m.pattern.error) {
    const { cavities, pairs } = fromPatterns(m.patterns);
    ctx.cavities = cavities;
    ctx.pairs = pairs;
  }
  return ctx;
}

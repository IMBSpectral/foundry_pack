// Optional links to other Foundry modules. Nothing here runs unless the server secrets are set:
//   PRODUCT_URL, PRODUCT_READ_KEY, PRODUCT_ANON_KEY   Product & Engineering (approved parts)
//   PATTERN_URL, PATTERN_READ_KEY, PATTERN_ANON_KEY   Pattern & Tooling (approved cavity layouts)
// Without them the app works exactly as before, on its own parts list.
type Row = Record<string, any>;

export interface LinkState { linked: boolean; error: string | null }
export interface LinkedPart { part_no: string; part_name: string; customer: string }
export interface Layout { pattern_code: string; pair_group_id?: string | null; layout: { part_no: string; cavities: number }[] }
export type CavityInfo = { cavities: number; patterns: string[] } | { cavities: null; patterns: string[] };

const key = (s: unknown) => String(s ?? "").trim().toUpperCase();

/** On a PC test setup, localhost inside the function container is the container; use the PC's IP instead. */
export async function reachable(u: string): Promise<string> {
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

// Short in-memory cache, so a busy entry screen doesn't call the other module on every request.
const cache = new Map<string, { at: number; data: unknown }>();
async function read<T>(prefix: string, name: string, params: Record<string, string> = {}): Promise<T> {
  const ck = `${prefix}|${name}|${JSON.stringify(params)}`;
  const hit = cache.get(ck);
  if (hit && Date.now() - hit.at < 60_000) return hit.data as T;
  const u = new URL(await reachable(process.env[`${prefix}_URL`] ?? ""));
  u.searchParams.set("action", "read");
  u.searchParams.set("v", "1");
  u.searchParams.set("name", name);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { "x-api-key": process.env[`${prefix}_READ_KEY`] ?? "", apikey: process.env[`${prefix}_ANON_KEY`] ?? "" }, signal: AbortSignal.timeout(8000) });
  const d: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d?.error ?? `read failed (${r.status})`);
  cache.set(ck, { at: Date.now(), data: d.data });
  return d.data as T;
}

/** Approved parts from Product & Engineering, with the first customer listed for each. */
export async function productParts(): Promise<{ state: LinkState; parts: LinkedPart[] }> {
  if (!isLinked("PRODUCT")) return { state: { linked: false, error: null }, parts: [] };
  try {
    const [parts, customers] = await Promise.all([read<Row[]>("PRODUCT", "parts"), read<Row[]>("PRODUCT", "customer_parts").catch(() => [] as Row[])]);
    const cust = new Map<string, string>();
    for (const c of customers) if (!cust.has(key(c.part_no))) cust.set(key(c.part_no), String(c.customer_name || c.customer_code || ""));
    return {
      state: { linked: true, error: null },
      parts: (parts ?? []).map((p) => ({ part_no: String(p.part_no ?? ""), part_name: String(p.description ?? ""), customer: cust.get(key(p.part_no)) ?? "" })),
    };
  } catch (e) {
    return { state: { linked: true, error: (e as Error).message }, parts: [] };
  }
}

/** Approved cavity layouts from Pattern & Tooling. */
export async function patternLayouts(): Promise<{ state: LinkState; layouts: Layout[] }> {
  if (!isLinked("PATTERN")) return { state: { linked: false, error: null }, layouts: [] };
  try {
    const rows = await read<Row[]>("PATTERN", "patterns");
    return { state: { linked: true, error: null }, layouts: (rows ?? []).map((r) => ({ pattern_code: String(r.pattern_code), pair_group_id: r.pair_group_id ? String(r.pair_group_id) : null, layout: Array.isArray(r.layout) ? r.layout : [] })) };
  } catch (e) {
    return { state: { linked: true, error: (e as Error).message }, layouts: [] };
  }
}

/**
 * Local parts first; a part from Product & Engineering is added only when no local part has its number.
 * Linked parts get id "product:<part_no>" and source "product" so they can't be edited here.
 */
export function mergeParts<T extends { part_no: string }>(local: T[], linked: LinkedPart[]): (T | (LinkedPart & { id: string; mould_no: string; source: "product" }))[] {
  const have = new Set(local.map((p) => key(p.part_no)));
  const extra = linked.filter((p) => p.part_no && !have.has(key(p.part_no))).map((p) => ({ ...p, id: `product:${p.part_no}`, mould_no: "", source: "product" as const }));
  return [...local, ...extra];
}

/**
 * Cavities per mould for each part, from the approved layouts. A part made by layouts with different
 * cavity counts has no single number (cavities: null), so no estimate is shown for it.
 */
export function cavitiesByPart(layouts: Layout[]): Record<string, CavityInfo> {
  const out: Record<string, CavityInfo> = {};
  for (const l of layouts) {
    for (const c of l.layout) {
      const k = key(c.part_no);
      const n = Number(c.cavities);
      if (!k || !Number.isInteger(n) || n < 1) continue;
      const cur = out[k];
      if (!cur) out[k] = { cavities: n, patterns: [l.pattern_code] };
      else out[k] = { cavities: cur.cavities === n ? n : null, patterns: [...cur.patterns, l.pattern_code] } as CavityInfo;
    }
  }
  return out;
}

/** Estimated pieces: moulds × cavities, or null when the part has no single cavity count. */
export function estimatePieces(partNo: string, moulds: number, cav: Record<string, CavityInfo>): number | null {
  const c = cav[key(partNo)];
  return c && c.cavities ? moulds * c.cavities : null;
}

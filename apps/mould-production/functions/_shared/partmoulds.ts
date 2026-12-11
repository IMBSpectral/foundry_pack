import { hourPair } from "./pairing.ts";

type Row = Record<string, any>;
type Db = (method: string, table: string, query?: string, body?: unknown) => Promise<any>;

export interface PartTotal { part_no: string; part_name: string; total_moulds: number; hours_run: number; first_date: string; last_date: string }

/** Parses a saved per-part split ("[4,3]"). Returns null unless it has one whole number per part and adds up to the moulds. */
export function parseSplit(raw: unknown, parts: number, moulds: number): number[] | null {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { return null; } }
  if (!Array.isArray(v) || v.length !== parts) return null;
  const nums = v.map(Number);
  if (nums.some((n) => !Number.isInteger(n) || n < 0)) return null;
  return nums.reduce((a, b) => a + b, 0) === moulds ? nums : null;
}

/**
 * Total moulds per part number from hourly entries. An hour with several parts splits its moulds equally (remainder
 * to the first), unless per-part moulds were recorded. When every part of the hour is in one pair (pairOf: pair code
 * per part key, see pairing.ts), each part was in every mould, so each gets the hour's full mould count.
 */
export function aggregatePartMoulds(rows: Row[], pairOf?: Map<string, string>): PartTotal[] {
  const agg = new Map<string, PartTotal>();
  for (const r of rows) {
    const m = Number(r.moulds) || 0;
    if (m <= 0) continue;
    const nos = String(r.part_no ?? "").split(" | ").map((x) => x.trim());
    const names = String(r.part_name ?? "").split(" | ").map((x) => x.trim());
    const idx = nos.map((n, i) => ({ n, i })).filter((x) => x.n);
    if (!idx.length) continue;
    const base = Math.floor(m / idx.length);
    let extra = m - base * idx.length;
    // Recorded per-part moulds win over the equal split (only when they match the parts and add up to the hour).
    const isPair = !!hourPair(idx.map((x) => x.n), pairOf);
    const rec = !isPair && idx.length > 1 && idx.length === nos.length ? parseSplit(r.part_split, nos.length, m) : null;
    for (const { n, i } of idx) {
      const d = String(r.date);
      const a = agg.get(n) ?? { part_no: n, part_name: names[i] ?? "", total_moulds: 0, hours_run: 0, first_date: d, last_date: d };
      a.total_moulds += isPair ? m : rec ? rec[i] : base + (extra-- > 0 ? 1 : 0);
      a.hours_run += 1;
      if (d < a.first_date) a.first_date = d;
      if (d > a.last_date) a.last_date = d;
      if (!a.part_name && names[i]) a.part_name = names[i];
      agg.set(n, a);
    }
  }
  return [...agg.values()];
}

/** Rebuilds the part_moulds table from all hourly entries. */
export async function rebuildPartMoulds(db: Db, pairOf?: Map<string, string>) {
  const rows = (await db("GET", "hourly_entries", "?limit=5000")) as Row[];
  const agg = new Map(aggregatePartMoulds(rows, pairOf).map((a) => [a.part_no, a]));
  const have = (await db("GET", "part_moulds", "?limit=5000")) as Row[];
  const byNo = new Map(have.map((h) => [String(h.part_no), h]));
  for (const [no, a] of agg) {
    const row = { ...a, updated_at: new Date().toISOString() };
    const ex = byNo.get(no);
    if (ex) await db("PATCH", "part_moulds", `?id=eq.${ex.id}`, row);
    else await db("POST", "part_moulds", "", row);
  }
  for (const h of have) if (!agg.has(String(h.part_no))) await db("PATCH", "part_moulds", `?id=eq.${h.id}`, { total_moulds: 0, hours_run: 0 });
}

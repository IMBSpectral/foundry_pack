import { FURNACES, counters, customerOf, dayKey, dayOf, entryTarget, hourOf, pairKey, parseKey, type Data, type Entry, type Furnace } from "./furnace";

export interface Filter {
  furnace?: Furnace;
  date?: string;
  hour?: number;
  part?: string;
  customer?: string;
  reason?: string;
  pair?: string;
  status?: "below" | "ontarget";
  heat?: string;
}

export const NOT_RECORDED = "Not recorded";
export const reasonOf = (e: Entry) => (e.heats < entryTarget(e) ? e.reason || NOT_RECORDED : "");

export function applyFilter(entries: Entry[], f: Filter, universe: Entry[] = entries): Entry[] {
  let pairs: Map<string, string> | null = null;
  if (f.pair) {
    const g = new Map<string, string[]>();
    for (const e of universe) g.set(e.ts, [...(g.get(e.ts) ?? []), e.furnace]);
    pairs = new Map(Array.from(g.entries()).map(([k, v]) => [k, pairKey(v)]));
  }
  return entries.filter(
    (e) =>
      (!f.furnace || e.furnace === f.furnace) &&
      (!f.date || dayOf(e.ts) === f.date) &&
      (f.hour === undefined || hourOf(e.ts) === f.hour) &&
      (!f.part || e.part_no === f.part) &&
      (!f.customer || customerOf(e.part_no) === f.customer) &&
      (!f.reason || reasonOf(e) === f.reason) &&
      (!f.pair || pairs?.get(e.ts) === f.pair) &&
      (!f.status || (f.status === "below" ? e.heats < entryTarget(e) : e.heats >= entryTarget(e))) &&
      (!f.heat || e.heat_code === f.heat),
  );
}

export function filterLabel(k: keyof Filter, v: unknown): string {
  switch (k) {
    case "furnace": return String(v);
    case "date": return String(v);
    case "hour": return `${String(v).padStart(2, "0")}:00 hour`;
    case "part": return `Part ${v}`;
    case "customer": return String(v);
    case "reason": return `Reason: ${v}`;
    case "pair": return `Pair ${v}`;
    case "status": return v === "below" ? "Below target" : "On target";
    case "heat": return `Heat ${v}`;
  }
}

export function totals(entries: Entry[]) {
  const heats = entries.reduce((a, e) => a + e.heats, 0);
  const target = entries.reduce((a, e) => a + entryTarget(e), 0);
  const below = entries.filter((e) => e.heats < entryTarget(e)).length;
  return { heats, target, short: Math.max(0, target - heats), below, count: entries.length, ach: target ? (heats / target) * 100 : 0 };
}

export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = parseKey(`${from}T00:00`);
  const end = parseKey(`${to}T00:00`);
  for (; d <= end && out.length < 400; d.setUTCDate(d.getUTCDate() + 1)) out.push(dayKey(d));
  return out;
}

export type DayRow = { date: string; label: string; total: number; target: number; ach: number } & Record<Furnace, number>;

export function byDay(entries: Entry[], days: string[]): DayRow[] {
  let cumT = 0;
  void cumT;
  return days.map((date) => {
    const es = entries.filter((e) => dayOf(e.ts) === date);
    const row: Record<string, number | string> = { date, label: date.slice(8) + "/" + date.slice(5, 7) };
    for (const f of FURNACES) row[f] = es.filter((e) => e.furnace === f).reduce((a, e) => a + e.heats, 0);
    const t = totals(es);
    row.total = t.heats;
    row.target = t.target;
    row.ach = Math.round(t.ach);
    return row as unknown as DayRow;
  });
}

export function groupSum<K extends string | number>(entries: Entry[], key: (e: Entry) => K, val: (e: Entry) => number = (e) => e.heats) {
  const m = new Map<K, number>();
  for (const e of entries) m.set(key(e), (m.get(key(e)) ?? 0) + val(e));
  return m;
}

export function byHour(entries: Entry[]) {
  return Array.from({ length: 24 }, (_, h) => {
    const es = entries.filter((e) => hourOf(e.ts) === h);
    const t = totals(es);
    return { hour: h, label: String(h).padStart(2, "0"), heats: t.heats, target: t.target, short: t.short, ach: Math.round(t.ach) };
  });
}

export function reasonPareto(entries: Entry[]) {
  const m = groupSum(entries.filter((e) => reasonOf(e)), (e) => reasonOf(e), (e) => entryTarget(e) - e.heats);
  const rows = Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([reason, lost]) => ({ reason, lost }));
  const sum = rows.reduce((a, r) => a + r.lost, 0);
  let run = 0;
  return rows.map((r) => ({ ...r, cum: sum ? Math.round(((run += r.lost) / sum) * 100) : 0 }));
}

export function pairsByHour(entries: Entry[]) {
  const g = new Map<string, Entry[]>();
  for (const e of entries) g.set(e.ts, [...(g.get(e.ts) ?? []), e]);
  const m = new Map<string, { pair: string; heats: number; hours: number }>();
  for (const es of g.values()) {
    const k = pairKey(Array.from(new Set(es.map((e) => e.furnace))));
    const r = m.get(k) ?? { pair: k, heats: 0, hours: 0 };
    r.heats += es.reduce((a, e) => a + e.heats, 0);
    r.hours += 1;
    m.set(k, r);
  }
  return Array.from(m.values()).sort((a, b) => b.heats - a.heats);
}

/** Heats made between maintenance events: the cycle length reached each time a patching / lining started. */
export function cycles(d: Data) {
  return [...d.maint]
    .sort((a, b) => (a.start < b.start ? -1 : 1))
    .map((m, i) => {
      const c = counters(m.furnace, d.entries, d.maint, d.base, m.start);
      return {
        id: m.id,
        furnace: m.furnace,
        kind: m.kind,
        label: `${m.furnace} ${m.kind === "lining" ? "lining" : "patch"} ${i + 1}`,
        heats: m.kind === "lining" ? c.lining : c.patch,
        limit: m.kind === "lining" ? 55 : 15,
        start: m.start,
        end: m.end,
      };
    });
}

export function hoursBetween(a: string, b: string) {
  return (parseKey(b).getTime() - parseKey(a).getTime()) / 3600e3;
}

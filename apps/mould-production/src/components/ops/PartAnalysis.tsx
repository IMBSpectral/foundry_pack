import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "@/components/ui/card";
import { aggregatePartMoulds, type PartTotal } from "../../../functions/_shared/partmoulds";

type Entry = Parameters<typeof aggregatePartMoulds>[0][number];

const COLORS = ["--chart-1", "--chart-2", "--chart-3", "--chart-4", "--chart-5"];
const tip = { backgroundColor: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12 };

/** Moulds of the hours that name a part number, each hour once. */
export function mouldsWithParts(entries: Entry[]): number {
  let t = 0;
  for (const e of entries) if (String(e.part_no ?? "").split(" | ").some((x) => x.trim())) t += Math.max(0, Number(e.moulds) || 0);
  return t;
}

export default function PartAnalysis({ entries, totals, pairOf, onPick }: { entries: Entry[]; totals: PartTotal[]; pairOf?: Map<string, string>; onPick: (partNo: string) => void }) {
  // Each hour once: the parts of a pair share their moulds, so their totals are not added up.
  const grand = useMemo(() => mouldsWithParts(entries), [entries]);
  const sorted = useMemo(() => [...totals].sort((a, b) => b.total_moulds - a.total_moulds), [totals]);
  const top = sorted.slice(0, 10).map((r) => ({ part: r.part_no, moulds: r.total_moulds, rate: r.hours_run ? Math.round((r.total_moulds / r.hours_run) * 10) / 10 : 0 }));
  const top5 = sorted.slice(0, 5).map((r) => r.part_no);

  const share = useMemo(() => {
    let run = 0;
    let n80 = 0;
    for (const r of sorted) {
      run += r.total_moulds;
      n80++;
      if (grand && run / grand >= 0.8) break;
    }
    const top3 = sorted.slice(0, 3).reduce((a, r) => a + r.total_moulds, 0);
    return { n80, top3: grand ? Math.min(100, (top3 / grand) * 100) : 0 };
  }, [sorted, grand]);

  const trend = useMemo(() => {
    const dates = Array.from(new Set(entries.map((e) => e.date))).sort();
    return dates.map((d) => {
      const day = aggregatePartMoulds(entries.filter((e) => e.date === d), pairOf);
      const row: Record<string, string | number> = { date: d.slice(5) };
      for (const p of top5) row[p] = day.find((x) => x.part_no === p)?.total_moulds ?? 0;
      return row;
    });
  }, [entries, top5.join("|"), pairOf]);

  if (!totals.length) return null;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs text-muted-foreground">Best part</p><p className="truncate text-lg font-semibold">{sorted[0].part_no}</p><p className="text-xs text-muted-foreground tabular-nums">{sorted[0].total_moulds.toLocaleString()} moulds ({grand ? ((sorted[0].total_moulds / grand) * 100).toFixed(1) : 0}%)</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Top 3 parts share</p><p className="text-2xl font-semibold tabular-nums">{share.top3.toFixed(1)}%</p></Card>
        <Card className="p-4"><p className="text-xs text-muted-foreground">Parts making 80% of moulds</p><p className="text-2xl font-semibold tabular-nums">{share.n80} of {totals.length}</p></Card>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="text-sm font-semibold">Top 10 parts by moulds</h3>
          <p className="mb-2 text-xs text-muted-foreground">Click a bar to filter the table to that part.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={top} layout="vertical" margin={{ left: 8, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="part" width={110} tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tip} formatter={(v: number, n: string) => [v.toLocaleString(), n === "moulds" ? "Moulds" : "Moulds / hour"]} />
                <Bar dataKey="moulds" fill="hsl(var(--chart-1))" radius={[0, 4, 4, 0]} cursor="pointer" onClick={(d) => { const p = (d as unknown as { payload?: { part?: string } }).payload?.part; if (p) onPick(p); }} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-4">
          <h3 className="text-sm font-semibold">Daily moulds, top 5 parts</h3>
          <p className="mb-2 text-xs text-muted-foreground">Click a legend item to hide or show a part.</p>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={trend} margin={{ left: 0, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip contentStyle={tip} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                {top5.map((p, i) => <Line key={p} type="monotone" dataKey={p} stroke={`hsl(var(${COLORS[i]}))`} dot={false} strokeWidth={2} />)}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
    </div>
  );
}

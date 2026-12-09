import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Input } from "@/components/ui/input";
import { heatsByPart } from "@/lib/partHeats";
import type { Entry } from "@/lib/furnace";
import { ChartCard, Empty, Kpi, axisProps, fmt, tooltipStyle } from "./shared";

export default function PartHeats({ entries }: { entries: Entry[] }) {
  const [q, setQ] = useState("");
  const { rows, totalHeats, partCount, noPart } = useMemo(() => heatsByPart(entries), [entries]);
  const shown = rows.filter((r) => r.part.toLowerCase().includes(q.trim().toLowerCase()));
  const top = rows.slice(0, 10);

  if (!rows.length) return <Empty text="No heats produced in this date range." />;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Kpi label="Total heats produced" value={fmt(totalHeats)} sub="in the selected dates" />
        <Kpi label="Part numbers with heats" value={fmt(partCount)} sub="at least one heat produced" />
        <Kpi label="Top part" value={rows[0].part} sub={`${fmt(rows[0].heats)} heats · ${rows[0].share.toFixed(1)}% of total`} />
      </div>
      {noPart > 0 && <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">{fmt(noPart)} heats have no part number recorded and are not in the table.</p>}
      <ChartCard title="Heats per part number (top 10)" hint="Parts with the most heats in the selected dates">
        {(h) => (
          <ResponsiveContainer width="100%" height={Math.max(h, top.length * 30)}>
            <BarChart data={top} layout="vertical" margin={{ left: 30, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
              <XAxis type="number" {...axisProps} />
              <YAxis type="category" dataKey="part" width={150} {...axisProps} />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="heats" name="Heats" fill="hsl(var(--s1))" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
      <div className="glass-panel rounded-xl p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold">All parts ({shown.length})</h3>
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search part number" aria-label="Search part number" className="h-9 max-w-xs" />
        </div>
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card text-left text-xs uppercase text-muted-foreground">
              <tr><th className="p-2">#</th><th className="p-2">Part number</th><th className="p-2 text-right">Heats</th><th className="p-2 text-right">Hourly entries</th><th className="p-2 text-right">Share</th></tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.part} className="border-t">
                  <td className="p-2 text-muted-foreground">{i + 1}</td>
                  <td className="p-2 font-medium">{r.part}</td>
                  <td className="p-2 text-right tabular-nums">{fmt(r.heats)}</td>
                  <td className="p-2 text-right tabular-nums">{fmt(r.entries)}</td>
                  <td className="p-2 text-right tabular-nums">{r.share.toFixed(1)}%</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">No part matches “{q}”.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">An hour logged with several part numbers counts its heats under each of those parts, so the table can add up to more than the total.</p>
      </div>
    </div>
  );
}

import {
  Bar, BarChart, CartesianGrid, Cell, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { AlertTriangle } from "lucide-react";
import { f0, f1, lackingSummary, pct, shiftStats, totals } from "@/lib/analytics";
import type { DayRec } from "@/lib/data";
import { EmptyData, Kpi, Section, tooltipStyle } from "./shared";

export default function Overview({ target, days, onPick }: { target: number; days: DayRec[]; onPick: (date: string) => void }) {
  if (!days.length) return <EmptyData />;
  const t = totals(target, days);
  const rows = t.metrics.map((m) => ({
    date: m.day.date,
    label: m.day.label,
    bph: +m.perSched.toFixed(1),
    run: +m.bph.toFixed(1),
    boxes: m.day.boxes,
    downtime: Math.round(m.downtimeLoss),
    nodata: Math.round(m.unloggedLoss),
    speed: Math.round(Math.max(0, m.speedLoss)),
    gain: Math.round(Math.min(0, m.speedLoss)),
  }));
  const sh = shiftStats(days);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
        <Kpi label="Boxes moulded" value={f0(t.boxes)} sub={`${t.days} day${t.days === 1 ? "" : "s"} with entries`} />
        <Kpi label="Avg boxes / hour (full day)" value={f1(t.perSched)} sub={`Target ${target} · ${pct(t.attainment)} · over ${f0(t.schedHrs)} scheduled h`} tone={t.perSched >= target ? "good" : "bad"} />
        <Kpi label={t.gap > 0 ? "Gap to target" : "Above target"} value={f0(Math.abs(t.gap))} sub={`of ${f0(t.targetBoxes)} target boxes`} tone={t.gap > 0 ? "bad" : "good"} />
        <Kpi label="Logged stoppage" value={`${f1(t.downtimeHrs)} h`} sub={`≈ ${f0(t.downtimeLoss)} boxes lost`} />
        <Kpi label="Days at target" value={`${t.daysAtTarget} / ${t.days}`} sub="Click bars to drill down" />
        <Kpi label="Speed while running" value={f1(t.bph)} sub={`${f1(t.workHrs)} running h of ${f0(t.schedHrs)} · ${pct(t.runAttainment)}`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Boxes per scheduled hour by day" hint={`Boxes ÷ full scheduled day. Green = at or above ${target}/h. Click a bar to open that day.`}>
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={rows} margin={{ left: -16, right: 8, top: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={50} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip {...tooltipStyle} formatter={(v: number, _n, p) => [`${v} per scheduled hour · ${p.payload.boxes} boxes · ${p.payload.run} while running`, "Output"]} />
                <ReferenceLine y={target} stroke="hsl(var(--destructive))" strokeDasharray="4 4" label={{ value: `Target ${target}`, fontSize: 11, position: "insideTopRight" }} />
                <Bar dataKey="bph" radius={[4, 4, 0, 0]} onClick={(_: unknown, i: number) => onPick(rows[i].date)} cursor="pointer">
                  {rows.map((r) => (
                    <Cell key={r.date} fill={r.bph >= target ? "hsl(var(--chart-2))" : r.bph >= target * 0.8 ? "hsl(var(--chart-3))" : "hsl(var(--chart-5))"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>

        <Section title="Where the target boxes went missing" hint="Daily gap to target split into stoppages, hours with no entry, and slow running.">
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={rows} margin={{ left: -8, right: 8, top: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={50} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip {...tooltipStyle} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="downtime" name="Logged stoppages" stackId="a" fill="hsl(var(--chart-5))" onClick={(_: unknown, i: number) => onPick(rows[i].date)} cursor="pointer" />
                <Bar dataKey="nodata" name="No entry" stackId="a" fill="hsl(var(--muted-foreground))" onClick={(_: unknown, i: number) => onPick(rows[i].date)} cursor="pointer" />
                <Bar dataKey="speed" name="Slow running" stackId="a" fill="hsl(var(--chart-3))" onClick={(_: unknown, i: number) => onPick(rows[i].date)} cursor="pointer" />
                <Bar dataKey="gain" name="Faster than target" stackId="a" fill="hsl(var(--chart-2))" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Where are we lacking?" className="lg:col-span-2" hint="Generated from the entries at the current target.">
          <ul className="space-y-2 text-sm">
            {lackingSummary(target, days).map((s, i) => (
              <li key={i} className="flex gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-chart-3" />
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="Shift comparison" hint="Moulds per clock-hour slot in the selected period.">
          <div className="space-y-3 text-sm">
            {(["A", "B"] as const).map((s) => (
              <div key={s}>
                <div className="flex justify-between">
                  <span className="font-medium">Shift {s} ({s === "A" ? "07–19" : "19–07"})</span>
                  <span>{f0(sh[s].boxes)} boxes</span>
                </div>
                <div className="mt-1 h-2 rounded bg-muted">
                  <div className="h-2 rounded bg-chart-1" style={{ width: `${Math.min(100, (sh[s].avgPerSlot / target) * 100)}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{f1(sh[s].avgPerSlot)} per slot vs target {target}</p>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}

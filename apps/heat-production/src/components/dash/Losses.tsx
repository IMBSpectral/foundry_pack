import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { NOT_RECORDED, byDay, reasonOf, reasonPareto, totals } from "@/lib/analytics";
import { FURNACES, dayOf, entryTarget, type Entry } from "@/lib/furnace";
import { ChartCard, Empty, FCOLOR, Kpi, SERIES, axisProps, fmt, tooltipStyle, useSolo } from "./shared";
import { useDrill } from "./DrillPanel";

export default function Losses({ entries, days }: { entries: Entry[]; days: string[] }) {
  const { open } = useDrill();
  const s1 = useSolo();
  const s2 = useSolo();
  const t = totals(entries);
  const pareto = reasonPareto(entries);
  const top = pareto.slice(0, 5).map((p) => p.reason);
  const reasonKey = (e: Entry) => (top.includes(reasonOf(e)) ? reasonOf(e) : "Other");
  const hasOther = pareto.length > 5;
  const keys = hasOther ? [...top, "Other"] : top;
  const daily = days.map((d) => {
    const row: Record<string, string | number> = { date: d, label: `${d.slice(8)}/${d.slice(5, 7)}` };
    keys.forEach((k) => (row[k] = 0));
    entries.filter((e) => dayOf(e.ts) === d && reasonOf(e)).forEach((e) => (row[reasonKey(e)] = (row[reasonKey(e)] as number) + entryTarget(e) - e.heats));
    return row;
  });
  const byFurnace = pareto.map((p) => {
    const row: Record<string, string | number> = { reason: p.reason };
    FURNACES.forEach((f) => (row[f] = entries.filter((e) => e.furnace === f && reasonOf(e) === p.reason).reduce((a, e) => a + entryTarget(e) - e.heats, 0)));
    return row;
  });
  const stopMin = entries.reduce((a, e) => a + (e.stop_min ?? 0), 0);
  const missing = entries.filter((e) => reasonOf(e) === NOT_RECORDED).length;
  const worstDay = [...byDay(entries, days)].sort((a, b) => b.target - b.total - (a.target - a.total))[0];

  if (!entries.length) return <Empty text="No heats logged in this date range." />;
  if (!pareto.length) return <Empty text="No shortfall in this date range. Every entry met its target." />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Heats lost" value={fmt(t.short)} tone="bad" sub="click: all below-target entries" onClick={() => open({ status: "below" })} />
        <Kpi label="Entries below target" value={fmt(t.below)} sub={`of ${t.count} entries`} onClick={() => open({ status: "below" })} />
        <Kpi label="Top reason" value={pareto[0].reason} sub={`${pareto[0].lost} heats lost`} onClick={() => open({ reason: pareto[0].reason })} />
        <Kpi label="Breakdown stoppage" value={`${fmt(stopMin)} min`} sub={`${(stopMin / 60).toFixed(1)} h across ${entries.filter((e) => e.stop_min).length} entries`} onClick={() => open({ status: "below" })} />
        <Kpi label="Worst day" value={worstDay ? worstDay.label : "–"} sub={worstDay ? `${worstDay.target - worstDay.total} heats lost` : ""} onClick={worstDay ? () => open({ date: worstDay.date, status: "below" }) : undefined} />
      </div>
      {missing > 0 && <p className="rounded-lg border border-warning/50 bg-warning/10 p-3 text-sm">{missing} below-target entries have no reason recorded. <button className="font-medium underline" onClick={() => open({ reason: NOT_RECORDED })}>Review them</button></p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Reason by furnace" hint="Click a segment for that furnace and reason">
          {(h) => (
            <ResponsiveContainer width="100%" height={Math.max(h, byFurnace.length * 34)}>
              <BarChart data={byFurnace} layout="vertical" margin={{ left: 30, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                <XAxis type="number" {...axisProps} />
                <YAxis type="category" dataKey="reason" width={150} {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend {...s1.legend} />
                {FURNACES.map((f) => (
                  <Bar key={f} dataKey={f} stackId="a" hide={s1.hide(f)} fill={FCOLOR[f]} cursor="pointer" onClick={(d: { payload?: { reason: string } }) => d.payload && open({ reason: d.payload.reason, furnace: f })} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard title="Daily loss by reason" hint="Click a segment for that day and reason">
          {(h) => (
            <ResponsiveContainer width="100%" height={h}>
              <BarChart data={daily} margin={{ left: -10, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend {...s2.legend} />
                {keys.map((k, i) => (
                  <Bar key={k} dataKey={k} stackId="a" hide={s2.hide(k)} fill={SERIES[i % SERIES.length]} cursor="pointer" onClick={(d: { payload?: { date: string } }) => d.payload && open(k === "Other" ? { date: d.payload.date, status: "below" } : { date: d.payload.date, reason: k })} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

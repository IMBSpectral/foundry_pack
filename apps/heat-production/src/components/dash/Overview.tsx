import { useState } from "react";
import { Area, Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart } from "recharts";
import { byDay, groupSum, totals } from "@/lib/analytics";
import { FURNACES, customerOf, partOf, type Entry, type Furnace } from "@/lib/furnace";
import { ChartCard, Empty, FCOLOR, Kpi, SERIES, axisProps, fmt, tooltipStyle, useSolo } from "./shared";
import { useDrill } from "./DrillPanel";
import { useAuth } from "@/lib/auth";
import { fmtT, notReadyText, useTonnage } from "@/lib/tonnage";
import TonnageDetail from "./TonnageDetail";

export default function Overview({ entries, days }: { entries: Entry[]; days: string[] }) {
  const { open } = useDrill();
  const s1 = useSolo();
  const s2 = useSolo();
  const s3 = useSolo();
  const t = totals(entries);
  const { can } = useAuth();
  const showTon = can("tonnage", "read");
  const ton = useTonnage(entries);
  const tonWhy = notReadyText(ton);
  const [tonOpen, setTonOpen] = useState(false);
  const period = days.length ? (days.length === 1 ? days[0] : `${days[0]} to ${days[days.length - 1]}`) : "";
  const rows = byDay(entries, days);
  let ch = 0;
  let ct = 0;
  const cum = rows.map((r) => ({ date: r.date, label: r.label, heats: (ch += r.total), target: (ct += r.target) }));
  const share = FURNACES.map((f) => ({ name: f, value: entries.filter((e) => e.furnace === f).reduce((a, e) => a + e.heats, 0) }));
  const parts = Array.from(groupSum(entries, (e) => e.part_no).entries()).sort((a, b) => b[1] - a[1]).map(([part, heats]) => ({ part, name: `${part} ${partOf(part)?.part_name ?? ""}`, heats }));
  const custs = Array.from(groupSum(entries, (e) => customerOf(e.part_no)).entries()).sort((a, b) => b[1] - a[1]).map(([customer, heats]) => ({ customer, heats }));
  const best = [...rows].filter((r) => r.target).sort((a, b) => b.ach - a.ach)[0];
  const worst = [...rows].filter((r) => r.target).sort((a, b) => a.ach - b.ach)[0];

  if (!entries.length) return <Empty text="No heats logged in this date range." />;

  return (
    <div className="space-y-4">
      <div className={`grid grid-cols-2 gap-3 ${showTon ? "lg:grid-cols-6" : "lg:grid-cols-5"}`}>
        <Kpi label="Heats produced" value={fmt(t.heats)} sub="click for all entries" onClick={() => open({})} />
        {showTon && (tonWhy ? (
          <Kpi label="Total tonnage" value={ton.loaded ? "–" : "…"} sub={ton.loaded ? "not connected: needs Product & Engineering" : "loading part weights"} />
        ) : (
          <Kpi label="Total tonnage" value={fmtT(ton.total.primary)} sub={`${fmt(ton.pieces)} pieces · click for details`} onClick={() => setTonOpen(true)} />
        ))}
        <Kpi label="Target" value={fmt(t.target)} sub="1 heat / furnace / hour" />
        <Kpi label="Achievement" value={`${t.ach.toFixed(1)}%`} tone={t.ach >= 95 ? "good" : t.ach < 85 ? "bad" : undefined} onClick={() => open({ status: "below" })} sub="click: below target" />
        <Kpi label="Best day" value={best ? best.label : "–"} sub={best ? `${best.ach}% · ${best.total} heats` : ""} tone="good" onClick={best ? () => open({ date: best.date }) : undefined} />
        <Kpi label="Worst day" value={worst ? worst.label : "–"} sub={worst ? `${worst.ach}% · ${worst.total} heats` : ""} tone="bad" onClick={worst ? () => open({ date: worst.date }) : undefined} />
      </div>
      {tonOpen && showTon && !tonWhy && <TonnageDetail t={ton} period={period} onClose={() => setTonOpen(false)} />}

      <ChartCard title="Heats per day by furnace" hint="Click a bar segment for that furnace on that day. Click a legend label to show only that furnace, click again to show all.">
        {(h) => (
          <ResponsiveContainer width="100%" height={h}>
            <ComposedChart data={rows} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} />
              <Tooltip {...tooltipStyle} />
              <Legend {...s1.legend} />
              {FURNACES.map((f) => (
                <Bar key={f} dataKey={f} stackId="a" fill={FCOLOR[f]} hide={s1.hide(f)} cursor="pointer" onClick={(d: { payload?: { date: string } }) => d.payload && open({ date: d.payload.date, furnace: f as Furnace })} />
              ))}
              <Line type="monotone" dataKey="target" name="Target" hide={s1.hide("target")} stroke="hsl(var(--foreground))" strokeDasharray="5 4" dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-3">
        <ChartCard title="Cumulative heats vs target" hint="Click a point to open that day" className="lg:col-span-2">
          {(h) => (
            <ResponsiveContainer width="100%" height={h}>
              <ComposedChart data={cum} margin={{ left: -10, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="label" {...axisProps} />
                <YAxis {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Legend {...s2.legend} />
                <Area type="monotone" dataKey="heats" hide={s2.hide("heats")} name="Heats" stroke="hsl(var(--s1))" fill="hsl(var(--s1))" fillOpacity={0.2} activeDot={(p: { cx?: number; cy?: number; payload?: { date: string } }) => <circle cx={p.cx} cy={p.cy} r={7} fill="hsl(var(--s1))" className="cursor-pointer" onClick={() => p.payload && open({ date: p.payload.date })} />} />
                <Line type="monotone" dataKey="target" name="Target" hide={s2.hide("target")} stroke="hsl(var(--foreground))" strokeDasharray="5 4" dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard title="Share by furnace" hint="Click a slice">
          {(h) => (
            <ResponsiveContainer width="100%" height={h}>
              <PieChart>
                <Tooltip {...tooltipStyle} />
                <Legend {...s3.legend} />
                <Pie data={share.map((x) => (s3.hide(x.name) ? { ...x, value: 0 } : x))} dataKey="value" nameKey="name" innerRadius="52%" outerRadius="80%" paddingAngle={2} cursor="pointer" onClick={(d: { name?: string }) => d.name && open({ furnace: d.name as Furnace })}>
                  {share.map((s) => (
                    <Cell key={s.name} fill={FCOLOR[s.name as Furnace]} stroke="hsl(var(--card))" />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Heats by part number" hint="Click a bar to see its heats, furnaces and customer">
          {(h) => (
            <ResponsiveContainer width="100%" height={Math.max(h, parts.length * 28)}>
              <BarChart data={parts} layout="vertical" margin={{ left: 40, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="hsl(var(--border))" />
                <XAxis type="number" {...axisProps} />
                <YAxis type="category" dataKey="name" width={140} {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="heats" name="Heats" radius={[0, 4, 4, 0]} cursor="pointer" onClick={(d: { payload?: { part: string } }) => d.payload && open({ part: d.payload.part })}>
                  {parts.map((_, i) => (
                    <Cell key={i} fill={SERIES[i % SERIES.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard title="Heats by customer" hint="Click a bar for that customer's heats">
          {(h) => (
            <ResponsiveContainer width="100%" height={h}>
              <BarChart data={custs} margin={{ left: -10, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="customer" {...axisProps} />
                <YAxis {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="heats" name="Heats" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(d: { payload?: { customer: string } }) => d.payload && open({ customer: d.payload.customer })}>
                  {custs.map((_, i) => (
                    <Cell key={i} fill={SERIES[i % SERIES.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { dayMetrics, f0, f1, hourStats, pct, periodFindings, shiftStats, totals } from "@/lib/analytics";
import type { DayRec } from "@/lib/data";
import { dayLabel } from "@/lib/liveDays";
import { addDays, daysBetween, inRange, reasonImpact, weekday, weekRange } from "@/lib/period";
import { cn } from "@/lib/utils";
import { CAT_COLOR, EmptyData, Kpi, Section, tooltipStyle } from "./shared";

type Mode = "week" | "day" | "range";
const MODES: { id: Mode; label: string }[] = [
  { id: "week", label: "Week" },
  { id: "day", label: "Day" },
  { id: "range", label: "Date range" },
];

function trendLine(vals: (number | null)[]) {
  const pts = vals.map((v, i) => (v === null ? null : ([i, v] as const))).filter((x): x is readonly [number, number] => !!x);
  const n = pts.length;
  if (n < 2) return { fit: vals.map(() => null as number | null), slope: 0 };
  const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const den = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  const slope = den ? pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / den : 0;
  return { fit: vals.map((_, i) => +(my + slope * (i - mx)).toFixed(1) as number | null), slope };
}

const full = (iso: string) => `${weekday(iso)} ${dayLabel(iso)}`;

/** Analysis of one chosen week, day or date range, compared with the period before it. */
export default function Period({ target, days, today, onPick }: { target: number; days: DayRec[]; today: string; onPick: (d: string) => void }) {
  const [mode, setMode] = useState<Mode>("week");
  const [date, setDate] = useState(today);
  const [rFrom, setRFrom] = useState(addDays(today, -6));
  const [rTo, setRTo] = useState(today);

  const range = mode === "week" ? weekRange(date) : mode === "day" ? { from: date, to: date } : { from: rFrom <= rTo ? rFrom : rTo, to: rFrom <= rTo ? rTo : rFrom };
  const span = Math.max(1, daysBetween(range.from, range.to).length);
  const prevRange = { from: addDays(range.from, -span), to: addDays(range.from, -1) };

  const cur = useMemo(() => inRange(days, range.from, range.to), [days, range.from, range.to]);
  const prev = useMemo(() => inRange(days, prevRange.from, prevRange.to), [days, prevRange.from, prevRange.to]);
  const t = useMemo(() => totals(target, cur), [target, cur]);
  const tp = prev.length ? totals(target, prev) : null;
  const imp = useMemo(() => reasonImpact(target, cur), [target, cur]);
  const hours = useMemo(() => hourStats(cur), [cur]);
  const shifts = useMemo(() => shiftStats(cur), [cur]);
  const findings = useMemo(() => periodFindings(target, cur, prev), [target, cur, prev]);

  const dates = daysBetween(range.from, range.to);
  const rowsDates = dates.length > 31 ? cur.map((d) => d.date) : dates;
  const rows = rowsDates.map((iso) => {
    const d = cur.find((x) => x.date === iso);
    const m = d ? dayMetrics(d, target) : null;
    const top = d ? reasonImpact(target, [d]).rows[0] : undefined;
    return { iso, d, m, top, label: full(iso), boxes: d?.boxes ?? 0, targetBoxes: m?.targetBoxes ?? 0 };
  });

  const dailyGoal = rows.map((r) => (r.m && r.m.targetBoxes ? +((r.d!.boxes / r.m.targetBoxes) * 100).toFixed(1) : null));
  const dTrend = trendLine(dailyGoal);
  const dailyTrend = rows.map((r, i) => ({ label: r.label, goal: dailyGoal[i], trend: dTrend.fit[i] }));
  const weekly = Array.from({ length: 8 }, (_, k) => {
    const wr = weekRange(addDays(range.to, -7 * (7 - k)));
    const wd = inRange(days, wr.from, wr.to);
    const wt = wd.length ? totals(target, wd) : null;
    return { label: dayLabel(wr.from), goal: wt && wt.targetBoxes ? +(wt.attainment * 100).toFixed(1) : null, perHr: wt ? +wt.perSched.toFixed(1) : null, lost: wt ? +(reasonImpact(target, wd).totalMin / 60).toFixed(1) : null };
  });
  const wTrend = trendLine(weekly.map((w) => w.goal));
  const wData = weekly.map((w, i) => ({ ...w, trend: wTrend.fit[i] }));
  const wFirst = weekly.find((w) => w.goal !== null), wLast = [...weekly].reverse().find((w) => w.goal !== null);
  const wVerdict = wFirst && wLast && wFirst !== wLast ? (Math.abs(wTrend.slope) < 0.5 ? "holding steady" : wTrend.slope > 0 ? "improving" : "declining") : "not enough weeks yet";

  const move = (dir: 1 | -1) => {
    if (mode === "week") setDate(addDays(date, dir * 7));
    else if (mode === "day") setDate(addDays(date, dir));
    else { setRFrom(addDays(rFrom, dir * span)); setRTo(addDays(rTo, dir * span)); }
  };

  const heading = mode === "day" ? `${full(range.from)} ${range.from.slice(0, 4)}` : `${full(range.from)} – ${full(range.to)} ${range.to.slice(0, 4)}`;
  const delta = tp && tp.perSched ? (t.perSched - tp.perSched) / tp.perSched : null;
  const dayTarget = t.days ? t.targetBoxes / t.days : 0;

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-end gap-4 p-3 sm:p-4">
        <div>
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">Analyse</p>
          <div className="inline-flex rounded-md border p-0.5" role="tablist" aria-label="Period type">
            {MODES.map((m) => (
              <button key={m.id} role="tab" aria-selected={mode === m.id} onClick={() => setMode(m.id)}
                className={cn("rounded px-3 py-1.5 text-sm font-medium transition-colors", mode === m.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}>
                {m.label}
              </button>
            ))}
          </div>
        </div>
        {mode !== "range" ? (
          <div>
            <label htmlFor="p-date" className="mb-1.5 block text-xs font-medium text-muted-foreground">{mode === "week" ? "Any date in the week" : "Date"}</label>
            <Input id="p-date" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" />
          </div>
        ) : (
          <>
            <div>
              <label htmlFor="p-from" className="mb-1.5 block text-xs font-medium text-muted-foreground">From</label>
              <Input id="p-from" type="date" value={rFrom} onChange={(e) => e.target.value && setRFrom(e.target.value)} className="w-40" />
            </div>
            <div>
              <label htmlFor="p-to" className="mb-1.5 block text-xs font-medium text-muted-foreground">To</label>
              <Input id="p-to" type="date" value={rTo} onChange={(e) => e.target.value && setRTo(e.target.value)} className="w-40" />
            </div>
          </>
        )}
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon" aria-label="Previous period" onClick={() => move(-1)}><ChevronLeft className="h-4 w-4" /></Button>
          <Button variant="outline" size="icon" aria-label="Next period" onClick={() => move(1)}><ChevronRight className="h-4 w-4" /></Button>
          <Button variant="outline" onClick={() => { setDate(today); setRTo(today); setRFrom(addDays(today, -(span - 1))); }}>Today</Button>
        </div>
        <p className="ml-auto text-sm font-medium">{heading}</p>
      </Card>

      {!cur.length ? (
        <EmptyData text="No hourly entries in the selected period. Pick another week or date." />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Goal achievement" value={pct(t.attainment)} sub={`${f0(t.boxes)} of ${f0(t.targetBoxes)} target boxes`} tone={t.attainment >= 1 ? "good" : "bad"} />
            <Kpi label="Average per scheduled hour" value={f1(t.perSched)} sub={`target ${target} · ${delta === null ? "no earlier period to compare" : `${delta >= 0 ? "▲" : "▼"} ${Math.abs(Math.round(delta * 100))}% vs previous ${span} day(s)`}`} />
            <Kpi label="Working hours affected" value={`${f1(imp.totalMin / 60)} h`} sub={`${pct(imp.schedHrs ? imp.totalMin / 60 / imp.schedHrs : 0)} of ${f0(imp.schedHrs)} scheduled hours · ≈ ${f0(imp.lostBoxes)} boxes`} tone={imp.totalMin ? "bad" : "default"} />
            <Kpi label="Days at target" value={`${t.daysAtTarget} of ${t.days}`} sub={`${f1(t.unloggedHrs)} h with no entry · running speed ${f1(t.bph)}/h`} />
          </div>

          <Section title="What happened in this period" hint="Worked out from the saved hourly entries, compared with the same number of days just before.">
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              {findings.map((f, i) => <li key={i}>{f}</li>)}
            </ul>
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Boxes per day" hint={`The line marks the day's target (${f0(dayTarget || target * 22)} boxes). Click a bar to open that day.`}>
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={rows} margin={{ left: -8, right: 8, top: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={0} angle={rows.length > 8 ? -35 : 0} textAnchor={rows.length > 8 ? "end" : "middle"} height={rows.length > 8 ? 50 : 30} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip {...tooltipStyle} formatter={(v: number, _n, p) => [p.payload.d ? `${f0(v)} of ${f0(p.payload.targetBoxes)} (${pct(p.payload.targetBoxes ? v / p.payload.targetBoxes : 0)})` : "No entry", "Boxes"]} />
                    <ReferenceLine y={dayTarget || target * 22} stroke="hsl(var(--chart-5))" strokeDasharray="4 4" />
                    <Bar dataKey="boxes" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(_: unknown, i: number) => rows[i]?.d && onPick(rows[i].iso)}>
                      {rows.map((r) => (
                        <Cell key={r.iso} fill={r.m?.atTarget ? "hsl(var(--chart-2))" : "hsl(var(--chart-1))"} opacity={r.d ? 1 : 0.2} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Section>

            <Section title="Average boxes by hour of the day" hint={`Average per entered hour over ${cur.length} day(s). Shift A is 07:00–19:00, shift B is 19:00–07:00.`}>
              <div className="h-64">
                <ResponsiveContainer>
                  <BarChart data={hours} margin={{ left: -8, right: 8, top: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={1} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip {...tooltipStyle} formatter={(v: number) => [f1(v), "Avg boxes"]} />
                    <ReferenceLine y={target} stroke="hsl(var(--chart-5))" strokeDasharray="4 4" />
                    <Bar dataKey="avg" radius={[3, 3, 0, 0]}>
                      {hours.map((h) => <Cell key={h.idx} fill={h.shift === "A" ? "hsl(var(--chart-1))" : "hsl(var(--chart-4))"} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-2 text-sm">Shift A: <b>{f0(shifts.A.boxes)}</b> boxes ({f1(shifts.A.avgPerSlot)}/hour) · Shift B: <b>{f0(shifts.B.boxes)}</b> boxes ({f1(shifts.B.avgPerSlot)}/hour)</p>
            </Section>
          </div>

          <Section title="Trend and improvement" hint="Is the goal achievement getting better? The dashed orange line is the straight-line trend through the points.">
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-1 text-sm font-medium">Goal achievement by day (% of target boxes)</p>
                <div className="h-56">
                  <ResponsiveContainer>
                    <ComposedChart data={dailyTrend} margin={{ left: -8, right: 8, top: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={0} angle={rows.length > 8 ? -35 : 0} textAnchor={rows.length > 8 ? "end" : "middle"} height={rows.length > 8 ? 50 : 30} />
                      <YAxis tick={{ fontSize: 11 }} unit="%" />
                      <Tooltip {...tooltipStyle} />
                      <ReferenceLine y={100} stroke="hsl(var(--chart-2))" strokeDasharray="4 4" />
                      <Line dataKey="goal" name="Goal %" stroke="hsl(var(--chart-1))" strokeWidth={2} connectNulls />
                      <Line dataKey="trend" name="Trend" stroke="hsl(var(--chart-3))" strokeDasharray="5 3" dot={false} connectNulls />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div>
                <p className="mb-1 text-sm font-medium">Last 8 weeks, ending with the selected period (goal %)</p>
                <div className="h-56">
                  <ResponsiveContainer>
                    <ComposedChart data={wData} margin={{ left: -8, right: 8, top: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 11 }} unit="%" />
                      <Tooltip {...tooltipStyle} />
                      <ReferenceLine y={100} stroke="hsl(var(--chart-2))" strokeDasharray="4 4" />
                      <Bar dataKey="goal" name="Week goal %" fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} />
                      <Line dataKey="trend" name="Trend" stroke="hsl(var(--chart-3))" strokeDasharray="5 3" dot={false} connectNulls />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
              <li className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2" style={{ borderColor: "hsl(var(--chart-1))" }} />Blue: actual goal %</li>
              <li className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2 border-dashed" style={{ borderColor: "hsl(var(--chart-3))" }} />Orange dashed: trend</li>
              <li className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2 border-dashed" style={{ borderColor: "hsl(var(--chart-2))" }} />Green dashed: 100% of target</li>
            </ul>
            <p className="mt-2 text-sm">
              Weekly trend: <b>{wVerdict}</b>
              {wFirst && wLast && wFirst !== wLast ? <> — from {wFirst.goal}% (week of {wFirst.label}) to {wLast.goal}% (week of {wLast.label}); about {wTrend.slope >= 0 ? "+" : ""}{wTrend.slope.toFixed(1)} points per week.</> : null}
              {dTrend.slope !== 0 && rows.length > 2 ? <> Within this period the daily trend is {dTrend.slope >= 0 ? "+" : ""}{dTrend.slope.toFixed(1)} points per day.</> : null}
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Week of</th><th className="text-right">Goal</th><th className="text-right">Per sched. hour</th><th className="text-right">Hours affected</th></tr></thead>
                <tbody>
                  {wData.map((w, i) => (
                    <tr key={i} className="border-t"><td className="py-1.5">{w.label}</td><td className="text-right">{w.goal === null ? "—" : w.goal + "%"}</td><td className="text-right">{w.perHr ?? "—"}</td><td className="text-right">{w.lost === null ? "—" : w.lost + " h"}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="Day by day" hint="Goal % is boxes made against that day's target boxes. Click a day to drill down.">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="py-1">Day</th><th className="text-right">Hours entered</th><th className="text-right">Boxes</th><th className="text-right">Per sched. hour</th>
                    <th className="text-right">Goal</th><th className="text-right">Hours affected</th><th className="pl-4">Biggest reason</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.iso} className={cn("border-t", r.d && "cursor-pointer hover:bg-muted/50")} onClick={() => r.d && onPick(r.iso)}>
                      <td className="py-1.5 font-medium">{r.label}</td>
                      {r.d && r.m ? (
                        <>
                          <td className="text-right">{r.d.entered ?? 0} of {r.m.sched}</td>
                          <td className="text-right">{f0(r.d.boxes)}</td>
                          <td className="text-right">{f1(r.m.perSched)}</td>
                          <td className={cn("text-right font-medium", r.m.atTarget ? "text-chart-2" : "text-destructive")}>{pct(r.m.targetBoxes ? r.d.boxes / r.m.targetBoxes : 0)}</td>
                          <td className="text-right">{f1(r.m.downtimeHrs)} h</td>
                          <td className="pl-4">
                            {r.top ? (
                              <><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: CAT_COLOR[r.top.cat] }} />{r.top.reason} <span className="text-xs text-muted-foreground">({f1(r.top.hours)} h)</span></>
                            ) : <span className="text-muted-foreground">No stoppage</span>}
                          </td>
                        </>
                      ) : (
                        <td colSpan={6} className="text-muted-foreground">No entry</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="Where the working hours went" hint="Hours affected by each reason in this period. The Losses page has the full searchable list.">
            {imp.rows.length ? (
              <ul className="space-y-2 text-sm">
                {imp.rows.slice(0, 10).map((r) => (
                  <li key={r.key}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: CAT_COLOR[r.cat] }} />{r.reason} <span className="text-xs text-muted-foreground">({r.cat}, {r.entries}×, {r.days} day{r.days === 1 ? "" : "s"})</span></span>
                      <span className="shrink-0 font-medium">{f1(r.hours)} h · ≈ {f0(r.lostBoxes)} boxes</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded bg-muted"><div className="h-1.5 rounded" style={{ width: `${Math.max(2, r.shareOfStop * 100)}%`, background: CAT_COLOR[r.cat] }} /></div>
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">No stoppage was logged in this period.</p>}
          </Section>
        </>
      )}
    </div>
  );
}

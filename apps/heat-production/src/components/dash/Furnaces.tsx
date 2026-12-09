import { useState } from "react";
import { Bar, CartesianGrid, Cell, ComposedChart, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart } from "recharts";
import { byDay, cycles, hoursBetween, pairsByHour, totals } from "@/lib/analytics";
import { FURNACES, dayOf, minuteKey, type Entry, type Furnace } from "@/lib/furnace";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { ChartCard, Empty, FCOLOR, axisProps, fmt, tooltipStyle, useSolo } from "./shared";
import { useDrill } from "./DrillPanel";

const HEAT_RAMP = ["hsl(222 75% 28%)", "hsl(178 72% 24%)", "hsl(46 95% 38%)", "hsl(21 92% 44%)", "hsl(350 78% 28%)"];
function heatBin(v: number, max: number) {
  return Math.min(HEAT_RAMP.length - 1, Math.max(0, Math.ceil((v / Math.max(1, max)) * HEAT_RAMP.length) - 1));
}
function heatLabel(i: number, max: number) {
  const n = HEAT_RAMP.length, m = Math.max(1, max);
  const lo = Math.floor((i * m) / n) + 1, hi = Math.floor(((i + 1) * m) / n);
  return lo >= hi ? String(Math.max(lo, hi)) : lo + "–" + hi;
}

export default function Furnaces({ entries, days }: { entries: Entry[]; days: string[] }) {
  const { open } = useDrill();
  const { data, now } = useStore();
  const solo = useSolo();
  const [sel, setSel] = useState<string | null>(null);
  const rows = byDay(entries, days);
  const from = `${days[0]}T00:00`;
  const to = `${days[days.length - 1]}T23:59`;
  const nowKey = minuteKey(now);
  const span = Math.max(1, hoursBetween(from, to));
  const inRange = data.maint.filter((m) => m.start <= to && (m.end ?? nowKey) >= from);
  const cyc = cycles(data).filter((c) => c.start <= to && c.start >= from);
  const pairs = pairsByHour(entries);
  const maxDay = Math.max(1, ...rows.flatMap((r) => FURNACES.map((f) => r[f])));
  const picked = data.maint.find((m) => m.id === sel);

  if (!entries.length) return <Empty text="No heats logged in this date range." />;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {FURNACES.map((f) => {
          const es = entries.filter((e) => e.furnace === f);
          const t = totals(es);
          const ms = inRange.filter((m) => m.furnace === f);
          const down = ms.reduce((a, m) => a + Math.max(0, hoursBetween(m.start < from ? from : m.start, (m.end ?? nowKey) > to ? to : m.end ?? nowKey)), 0);
          return (
            <button key={f} onClick={() => open({ furnace: f })} className="glass-panel rounded-xl p-4 text-left shadow-sm transition hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-lg font-semibold"><span className="h-3 w-3 rounded-full" style={{ background: FCOLOR[f] }} />{f}</span>
                <span className="text-xs text-muted-foreground">{t.ach.toFixed(0)}% of target</span>
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums">{fmt(t.heats)} <span className="text-sm font-normal text-muted-foreground">heats</span></p>
              <p className="mt-1 text-xs text-muted-foreground">{es.length} hours run · {ms.length} maintenance · {down.toFixed(0)} h down</p>
            </button>
          );
        })}
      </div>

      <ChartCard title="Daily heats per furnace" hint="Click a point to open that furnace on that day. Click a legend label to show only that furnace, click again to show all.">
        {(h) => (
          <ResponsiveContainer width="100%" height={h}>
            <LineChart data={rows} margin={{ left: -10, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis {...axisProps} />
              <Tooltip {...tooltipStyle} />
              <Legend {...solo.legend} />
              {FURNACES.map((f) => (
                <Line key={f} type="monotone" dataKey={f} stroke={FCOLOR[f]} strokeWidth={2} dot={{ r: 3 }} hide={solo.hide(f)} activeDot={(p: { cx?: number; cy?: number; payload?: { date: string } }) => <circle cx={p.cx} cy={p.cy} r={7} fill={FCOLOR[f]} className="cursor-pointer" onClick={() => p.payload && open({ date: p.payload.date, furnace: f })} />} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <ChartCard title="Furnace × day heatmap" hint="Colour shows heats per furnace per day, from dark blue (fewest) through teal, golden yellow and orange to velvet red (most); the legend is below the grid. Click a cell for that furnace and day.">
        {() => (
          <div className="overflow-x-auto">
            <div className="min-w-max">
              <div className="flex pl-10">
                {rows.map((r) => (
                  <div key={r.date} className="w-[52px] shrink-0 text-center text-xs text-muted-foreground">{r.date.slice(8)}</div>
                ))}
              </div>
              {FURNACES.map((f) => (
                <div key={f} className="flex items-center">
                  <span className="w-10 text-sm font-medium">{f}</span>
                  {rows.map((r) => (
                    <button key={r.date} title={`${f} ${r.date}: ${r[f]} heats`} aria-label={`${f} ${r.date}: ${r[f]} heats`} onClick={() => open({ furnace: f, date: r.date })} className="m-0.5 h-12 w-12 shrink-0 rounded-md text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={r[f] ? { background: HEAT_RAMP[heatBin(r[f], maxDay)], color: "white" } : { background: "hsl(var(--muted) / 0.6)" }}>
                      {r[f] || ""}
                    </button>
                  ))}
                </div>
              ))}
              <div className="mt-3 flex flex-wrap items-center gap-3 pl-10 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Heats per day:</span>
                {HEAT_RAMP.map((c, i) => (
                  <span key={c} className="flex items-center gap-1.5"><span className="h-4 w-4 rounded-sm" style={{ background: c }} />{heatLabel(i, maxDay)}</span>
                ))}
                <span className="flex items-center gap-1.5"><span className="h-4 w-4 rounded-sm border border-border" style={{ background: "hsl(var(--muted) / 0.6)" }} />None</span>
              </div>
            </div>
          </div>
        )}
      </ChartCard>

      <ChartCard title="Lining and patching timeline" hint="Bars show when a furnace was down for maintenance. Click one for details.">
        {() => (
          <div className="space-y-2">
            {FURNACES.map((f) => (
              <div key={f} className="flex items-center gap-2">
                <span className="w-8 text-xs font-medium">{f}</span>
                <div className="relative h-8 flex-1 rounded bg-muted">
                  {inRange.filter((m) => m.furnace === f).map((m) => {
                    const s = Math.max(0, hoursBetween(from, m.start));
                    const e = Math.min(span, hoursBetween(from, m.end ?? nowKey));
                    return (
                      <button key={m.id} onClick={() => setSel(m.id)} aria-label={`${f} ${m.kind} from ${m.start}`} title={`${m.kind} ${m.start.replace("T", " ")}`} className={cn("absolute top-1 h-6 rounded-sm border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", m.kind === "lining" ? "border-destructive/50 bg-destructive/40" : "border-warning/60 bg-warning/50", sel === m.id && "ring-2 ring-foreground")} style={{ left: `${(s / span) * 100}%`, width: `${Math.max(0.6, ((e - s) / span) * 100)}%` }} />
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="flex justify-between pl-10 text-[10px] text-muted-foreground"><span>{days[0]}</span><span>{days[days.length - 1]}</span></div>
            <div className="flex gap-4 pl-10 text-xs"><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-warning/50" />Patching (4–5 h)</span><span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-sm bg-destructive/40" />Lining (16–24 h)</span></div>
            {picked ? (
              <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                <p className="font-semibold">{picked.furnace} · {picked.kind}</p>
                <p className="text-muted-foreground">{picked.start.replace("T", " ")} → {picked.end ? picked.end.replace("T", " ") : "in progress"} · {hoursBetween(picked.start, picked.end ?? nowKey).toFixed(1)} h</p>
                <div className="mt-2 flex gap-2">
                  <button className="text-primary underline-offset-2 hover:underline" onClick={() => open({ furnace: picked.furnace, date: dayOf(picked.start) })}>Heats that day on {picked.furnace}</button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Select a bar to see its details.</p>
            )}
          </div>
        )}
      </ChartCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Heats made before each patching / lining" hint="Bars: heats reached when maintenance started. Line: the limit (15 patching, 55 lining). Click a bar for that furnace.">
          {(h) => (
            <ResponsiveContainer width="100%" height={h}>
              <ComposedChart data={cyc} margin={{ left: -10, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="label" {...axisProps} interval={0} angle={-35} textAnchor="end" height={60} />
                <YAxis {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="heats" name="Heats at start" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(d: { payload?: { furnace: Furnace } }) => d.payload && open({ furnace: d.payload.furnace })}>
                  {cyc.map((c) => (
                    <Cell key={c.id} fill={c.kind === "lining" ? "hsl(var(--destructive) / 0.5)" : "hsl(var(--warning) / 0.55)"} />
                  ))}
                </Bar>
                <Line type="stepAfter" dataKey="limit" name="Limit" stroke="hsl(var(--foreground))" dot={false} strokeDasharray="4 3" />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
        <ChartCard title="Furnace pairs used" hint="Heats made by each pair running together. Click a bar for those hours.">
          {(h) => (
            <ResponsiveContainer width="100%" height={h}>
              <BarChart data={pairs} margin={{ left: -10, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="pair" {...axisProps} />
                <YAxis {...axisProps} />
                <Tooltip {...tooltipStyle} />
                <Bar dataKey="heats" name="Heats" fill="hsl(var(--s1))" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(d: { payload?: { pair: string } }) => d.payload && open({ pair: d.payload.pair })} />
                <Bar dataKey="hours" name="Hours run" fill="hsl(var(--s2))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

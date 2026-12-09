import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { HOUR_LABELS, type DayRec } from "@/lib/data";
import { f1, hourStats, startupStats } from "@/lib/analytics";
import { EmptyData, Section, tooltipStyle } from "./shared";
import { cn } from "@/lib/utils";

function cell(v: number, target: number) {
  if (v === 0) return "bg-muted text-muted-foreground";
  if (v >= target) return "bg-chart-2 text-primary-foreground";
  if (v >= target * 0.7) return "bg-chart-3/70 text-foreground";
  return "bg-chart-5/70 text-foreground";
}

export default function Hourly({ target, days, window, onPick }: { target: number; days: DayRec[]; window: [number, number]; onPick: (d: string) => void }) {
  const [hover, setHover] = useState<string>("Hover a cell for details");
  const [sel, setSel] = useState<{ date: string; i: number } | null>(null);
  if (!days.length) return <EmptyData />;
  const [a, b] = window;
  const h = hourStats(days).filter((x) => x.idx >= a && x.idx <= b).map((x) => ({ ...x, avg: +x.avg.toFixed(1) }));
  const s = startupStats(days);
  const slots = HOUR_LABELS.map((l, i) => ({ l, i })).filter((x) => x.i >= a && x.i <= b);
  return (
    <div className="space-y-4">
      <Section title="Average moulds per hour of the day" hint={`Average across ${days.length} day${days.length === 1 ? "" : "s"} with entries. Slots 07:00–18:00 are shift A, 19:00–06:00 shift B.`}>
        <div className="h-64">
          <ResponsiveContainer>
            <ComposedChart data={h} margin={{ left: -16, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={h.length > 12 ? 1 : 0} />
              <YAxis tick={{ fontSize: 11 }} />
              <Tooltip {...tooltipStyle} />
              <ReferenceLine y={target} stroke="hsl(var(--destructive))" strokeDasharray="4 4" />
              <Bar dataKey="avg" name="Avg moulds" fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} />
              <Line dataKey="zeroDays" name="Days with zero" stroke="hsl(var(--chart-3))" dot={false} strokeWidth={2} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs" aria-label="Chart legend">
          <li className="flex items-center gap-1.5"><span className="inline-block h-3 w-3 rounded-sm" style={{ background: "hsl(var(--chart-1))" }} />Blue bars: average moulds made in that hour</li>
          <li className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2 border-dashed" style={{ borderColor: "hsl(var(--destructive))" }} />Red dashed line: target per hour ({target})</li>
          <li className="flex items-center gap-1.5"><span className="inline-block h-0 w-5 border-t-2" style={{ borderColor: "hsl(var(--chart-3))" }} />Orange line: number of days that hour made zero moulds</li>
        </ul>
        {a === 0 && b >= 11 && (
          <p className="mt-2 text-sm text-muted-foreground">
            Shift start: first two slots average <b className="text-foreground">{f1(s.first2)}</b> vs <b className="text-foreground">{f1(s.rest)}</b> later in shift A.
          </p>
        )}
      </Section>

      <Section title="Day × hour heatmap" hint="Green ≥ target · amber ≥ 70% · red below · grey = nothing entered or moulded. Click a box to see its reason; click a row label to open the day.">
        <p className="mb-2 text-xs font-medium" aria-live="polite">{hover}</p>
        <div className="flex flex-col gap-3 lg:flex-row">
        <div className="min-w-0 flex-1 overflow-x-auto">
          <table className="border-separate border-spacing-0.5 text-[10px]">
            <thead>
              <tr>
                <th className="sticky left-0 bg-card pr-2 text-left font-medium">Day</th>
                {slots.map(({ l, i }) => (
                  <th key={i} className="w-8 font-normal text-muted-foreground">{l.slice(0, 2)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <th className="sticky left-0 bg-card pr-2 text-left">
                    <button className="whitespace-nowrap font-medium text-primary underline-offset-2 hover:underline" onClick={() => onPick(d.date)}>
                      {d.label}
                    </button>
                  </th>
                  {slots.map(({ i }) => {
                    const v = d.hourly[i];
                    return (
                      <td
                        key={i}
                        onMouseEnter={() => setHover(`${d.label}, ${HOUR_LABELS[i]}: ${v} moulds (target ${target})`)}
                        onClick={() => setSel({ date: d.date, i })}
                        className={cn("h-7 w-8 cursor-pointer rounded-sm text-center", cell(v, target), sel?.date === d.date && sel.i === i && "ring-2 ring-primary")}
                      >
                        {v}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(() => {
          const d = sel && days.find((x) => x.date === sel.date);
          const info = d && sel ? d.slotInfo?.[sel.i] : undefined;
          return (
            <aside className="w-full shrink-0 rounded-md border bg-muted/30 p-3 text-sm lg:w-64" aria-live="polite">
              {!d || !sel ? (
                <p className="text-muted-foreground">Click a box to see the reason for that hour.</p>
              ) : (
                <div className="space-y-1">
                  <p className="font-semibold">{d.label}, {HOUR_LABELS[sel.i]}</p>
                  <p>{d.hourly[sel.i]} moulds (target {target})</p>
                  {!info ? (
                    <p className="text-muted-foreground">Nothing entered for this hour.</p>
                  ) : (
                    <>
                      <p>Stopped: <b>{info.stop_min} min</b></p>
                      <p>Cause: <b>{info.cause || "None"}</b></p>
                      <p>Reason: {info.reason || <span className="text-muted-foreground">No reason given</span>}</p>
                      {info.pattern && <p>Pattern change: {info.pattern}</p>}
                    </>
                  )}
                </div>
              )}
            </aside>
          );
        })()}
        </div>
      </Section>
    </div>
  );
}

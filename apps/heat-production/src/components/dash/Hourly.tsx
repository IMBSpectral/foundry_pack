import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { byHour } from "@/lib/analytics";
import { dayOf, hourOf, type Entry } from "@/lib/furnace";
import { ChartCard, Empty, axisProps, tooltipStyle, useSolo } from "./shared";
import { useDrill } from "./DrillPanel";

export default function Hourly({ entries, days }: { entries: Entry[]; days: string[] }) {
  const { open } = useDrill();
  const solo = useSolo();
  const rows = byHour(entries);
  const grid = new Map<string, number>();
  entries.forEach((e) => grid.set(`${dayOf(e.ts)}|${hourOf(e.ts)}`, (grid.get(`${dayOf(e.ts)}|${hourOf(e.ts)}`) ?? 0) + e.heats));
  if (!entries.length) return <Empty text="No heats logged in this date range." />;
  return (
    <div className="space-y-4">
      <ChartCard title="Heats by hour of day" hint="Bars: heats. Line: achievement %. Click a bar to see every entry at that hour.">
        {(h) => (
          <ResponsiveContainer width="100%" height={h}>
            <ComposedChart data={rows} margin={{ left: -10, right: -10 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis dataKey="label" {...axisProps} />
              <YAxis yAxisId="l" {...axisProps} />
              <YAxis yAxisId="r" orientation="right" domain={[0, 100]} unit="%" {...axisProps} />
              <Tooltip {...tooltipStyle} />
              <Legend {...solo.legend} />
              <Bar yAxisId="l" dataKey="heats" name="Heats" hide={solo.hide("heats")} fill="hsl(var(--s1))" radius={[4, 4, 0, 0]} cursor="pointer" onClick={(d: { payload?: { hour: number } }) => d.payload && open({ hour: d.payload.hour })} />
              <Line yAxisId="r" type="monotone" dataKey="ach" name="Achievement %" hide={solo.hide("ach")} stroke="hsl(var(--s2))" strokeWidth={2} dot={false} />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
      <ChartCard title="Day × hour heatmap" hint="Each cell is the heats made in that hour (max 2). Click a cell for its entries.">
        {() => (
          <div className="overflow-x-auto">
            <div className="min-w-max">
              <div className="flex pl-14">
                {Array.from({ length: 24 }, (_, h) => (
                  <div key={h} className="w-[60px] shrink-0 text-center text-sm text-muted-foreground">{String(h).padStart(2, "0")}</div>
                ))}
              </div>
              {days.map((d) => (
                <div key={d} className="flex items-center">
                  <button onClick={() => open({ date: d })} className="w-14 shrink-0 text-left text-sm font-medium text-primary hover:underline">{d.slice(8)}/{d.slice(5, 7)}</button>
                  {Array.from({ length: 24 }, (_, h) => {
                    const v = grid.get(`${d}|${h}`);
                    return (
                      <button key={h} disabled={v === undefined} aria-label={`${d} ${h}:00 ${v ?? 0} heats`} title={`${d} ${String(h).padStart(2, "0")}:00 · ${v ?? "no data"}`} onClick={() => open({ date: d, hour: h })} className="m-0.5 h-14 w-14 shrink-0 rounded-md text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" style={{ background: v === undefined ? "hsl(var(--muted) / 0.4)" : v === 0 ? "hsl(340 65% 28%)" : v === 1 ? "hsl(243 52% 38%)" : "hsl(180 72% 22%)", color: v === undefined ? undefined : "white" }}>
                        {v ?? ""}
                      </button>
                    );
                  })}
                </div>
              ))}
              <div className="mt-3 flex flex-wrap items-center gap-4 pl-14 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Heats in the hour:</span>
                {[["hsl(340 65% 28%)", "0 heats"], ["hsl(243 52% 38%)", "1 heat"], ["hsl(180 72% 22%)", "2 heats"], ["hsl(var(--muted) / 0.4)", "No data"]].map(([c, l]) => (
                  <span key={l} className="flex items-center gap-1.5"><span className="h-4 w-4 rounded-sm border border-border" style={{ background: c }} />{l}</span>
                ))}
              </div>
            </div>
          </div>
        )}
      </ChartCard>
    </div>
  );
}

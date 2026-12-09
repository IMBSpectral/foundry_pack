import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HOUR_LABELS, type DayRec } from "@/lib/data";
import { dayMetrics, f0, f1 } from "@/lib/analytics";
import { CAT_COLOR, EmptyData, Kpi, Section, tooltipStyle } from "./shared";

export default function DayDetail({ target, days, date, onPick }: { target: number; days: DayRec[]; date: string; onPick: (d: string) => void }) {
  if (!days.length) return <EmptyData />;
  const day = days.find((d) => d.date === date) ?? days[days.length - 1];
  const m = dayMetrics(day, target);
  const rows = day.hourly.map((v, i) => ({ label: HOUR_LABELS[i], v }));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {days.map((d) => (
          <Button key={d.date} size="sm" variant={d.date === day.date ? "default" : "outline"} onClick={() => onPick(d.date)}>
            {d.label}
          </Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{day.entered} of {day.sched} hours entered for {day.date}</p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Kpi label="Boxes" value={day.boxes} sub={`target ${f0(m.targetBoxes)}`} tone={m.gap <= 0 ? "good" : "bad"} />
        <Kpi label="Boxes / hour (full day)" value={f1(m.perSched)} sub={`${f1(m.bph)} while running · ${m.sched} h day`} tone={m.atTarget ? "good" : "bad"} />
        <Kpi label="Running" value={`${f1(day.workHrs)} h`} sub="entered hours minus stoppage" />
        <Kpi label="Logged stoppage" value={`${f1(m.loggedMin / 60)} h`} sub={`≈ ${f0(m.downtimeLoss)} boxes`} />
        <Kpi label="Hours with no entry" value={`${f1(m.unloggedHrs)} h`} sub={`≈ ${f0(m.unloggedLoss)} boxes`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Moulds per hour" hint="Bars below target are red.">
          <div className="h-64">
            <ResponsiveContainer>
              <BarChart data={rows} margin={{ left: -16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={2} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip {...tooltipStyle} />
                <ReferenceLine y={target} stroke="hsl(var(--destructive))" strokeDasharray="4 4" />
                <Bar dataKey="v" name="Moulds" radius={[3, 3, 0, 0]}>
                  {rows.map((r, i) => (
                    <Cell key={i} fill={r.v >= target ? "hsl(var(--chart-2))" : r.v > 0 ? "hsl(var(--chart-3))" : "hsl(var(--muted-foreground))"} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>
        <Section title="Stoppages" hint={day.patterns.length ? `Patterns run: ${day.patterns.join(" → ")}` : undefined}>
          {day.events.length === 0 ? (
            <p className="text-sm text-muted-foreground">No stoppage was logged on this day.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Cause</th><th>Reason</th><th className="text-right">Min</th></tr></thead>
              <tbody>
                {day.events.map((e, i) => (
                  <tr key={i} className="border-t align-top">
                    <td className="py-1"><Badge variant="outline" style={{ borderColor: CAT_COLOR[e.cat] }}>{e.cat}</Badge></td>
                    <td className="pr-2">{e.reason}</td>
                    <td className="text-right font-medium">{e.min}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="mt-3 text-sm">
            Gap {f0(m.gap)} boxes = stoppages {f0(m.downtimeLoss)} + no entry {f0(m.unloggedLoss)} + {m.speedLoss >= 0 ? "slow running" : "speed gain"} {f0(Math.abs(m.speedLoss))}.
          </p>
        </Section>
      </div>
    </div>
  );
}

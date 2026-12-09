import { useState } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DayRec } from "@/lib/data";
import { allMetrics, categoryStats, f0, f1, hrs, pct, relations } from "@/lib/analytics";
import ReasonImpact from "./ReasonImpact";
import { CAT_COLOR, EmptyData, Section, tooltipStyle } from "./shared";

function interpret(r: number) {
  const a = Math.abs(r);
  const s = a > 0.7 ? "strong" : a > 0.4 ? "moderate" : "weak";
  return `${s} ${r < 0 ? "negative" : "positive"}`;
}

export default function Losses({ target, days, onPick }: { target: number; days: DayRec[]; onPick: (d: string) => void }) {
  const [cat, setCat] = useState<string | null>(null);
  if (!days.length) return <EmptyData />;
  const cats = categoryStats(target, days).filter((c) => c.count > 0);
  const rel = relations(target, days);
  const m = allMetrics(target, days);
  const scatter = m.map((x) => ({ x: +x.downtimeHrs.toFixed(1), y: x.day.boxes, label: x.day.label }));
  const events = days.flatMap((d) => d.events.map((e) => ({ ...e, date: d.date, label: d.label })))
    .filter((e) => !cat || e.cat === cat)
    .sort((a, b) => b.min - a.min);

  return (
    <div className="space-y-4">
      <ReasonImpact target={target} days={days} onPick={onPick} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Stoppage time by cause" hint="Minutes lost, from the stoppage and cause on each hourly entry. Click a bar to filter the event log.">
          <div className="h-72">
            <ResponsiveContainer>
              <BarChart data={cats} layout="vertical" margin={{ left: 24, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="cat" width={110} tick={{ fontSize: 11 }} />
                <Tooltip {...tooltipStyle} formatter={(v: number, _n, p) => [`${hrs(v)} · ≈ ${f0(p.payload.lostBoxes)} boxes · ${p.payload.count} events`, "Lost"]} />
                <Bar dataKey="min" radius={[0, 4, 4, 0]} cursor="pointer" onClick={(_: unknown, i: number) => setCat(cats[i].cat)}>
                  {cats.map((c) => (
                    <Cell key={c.cat} fill={CAT_COLOR[c.cat]} opacity={!cat || cat === c.cat ? 1 : 0.3} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Section>

        <Section title="Cause summary" hint="Boxes lost = stoppage hours × target rate.">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="py-1">Cause</th><th>Events</th><th>Days</th><th>Time</th><th>Share</th><th className="text-right">Boxes lost</th></tr>
              </thead>
              <tbody>
                {cats.map((c) => (
                  <tr key={c.cat} className="cursor-pointer border-t hover:bg-muted/50" onClick={() => setCat(c.cat)}>
                    <td className="py-1.5"><span className="mr-2 inline-block h-2 w-2 rounded-full" style={{ background: CAT_COLOR[c.cat] }} />{c.cat}</td>
                    <td>{c.count}</td><td>{c.days}</td><td>{f1(c.min / 60)} h</td><td>{pct(c.share)}</td>
                    <td className="text-right font-medium">{f0(c.lostBoxes)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Relationship: stoppage hours vs boxes" hint="Each dot is a day. More stoppage, fewer boxes.">
          <div className="h-64">
            <ResponsiveContainer>
              <ScatterChart margin={{ left: -8, right: 16, top: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis type="number" dataKey="x" name="Stoppage h" tick={{ fontSize: 11 }} />
                <YAxis type="number" dataKey="y" name="Boxes" tick={{ fontSize: 11 }} />
                <ZAxis range={[70, 70]} />
                <Tooltip {...tooltipStyle} cursor={{ strokeDasharray: "3 3" }} formatter={(v: number, n: string) => [v, n]} labelFormatter={() => ""} />
                <Scatter data={scatter} fill="hsl(var(--chart-1))" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 space-y-1 text-sm">
            <li>Stoppage hours ↔ boxes: r = <b>{rel.downtimeVsBoxes.toFixed(2)}</b> ({interpret(rel.downtimeVsBoxes)})</li>
            <li>Pattern changes per day ↔ BPH: r = <b>{rel.changesVsBph.toFixed(2)}</b> ({interpret(rel.changesVsBph)})</li>
            <li>Manpower minutes ↔ first-two-slot output: r = <b>{rel.manpowerVsFirstSlots.toFixed(2)}</b> ({interpret(rel.manpowerVsFirstSlots)})</li>
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">With few days of data, treat correlations as directional, not proof.</p>
        </Section>

        <Section title={`Event log${cat ? ` · ${cat}` : ""}`} hint={`${events.length} events, longest first. Click a day to drill down.`}>
          {cat && <Button size="sm" variant="outline" className="mb-2" onClick={() => setCat(null)}>Clear filter</Button>}
          <div className="max-h-80 overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                <tr><th className="py-1">Day</th><th>Cause</th><th>Reason</th><th className="text-right">Min</th></tr>
              </thead>
              <tbody>
                {events.map((e, i) => (
                  <tr key={i} className="border-t align-top">
                    <td className="py-1"><button className="text-primary hover:underline" onClick={() => onPick(e.date)}>{e.label}</button></td>
                    <td><Badge variant="outline" style={{ borderColor: CAT_COLOR[e.cat] }}>{e.cat}</Badge></td>
                    <td className="pr-2">{e.reason}</td>
                    <td className="text-right font-medium">{e.min}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      </div>
    </div>
  );
}

import { useState } from "react";
import { Sparkles, Target, User } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { buildRecs, f0, f1, totals } from "@/lib/analytics";
import type { DayRec } from "@/lib/data";
import { EmptyData, Kpi } from "./shared";

export default function Recommendations({ target, days }: { target: number; days: DayRec[] }) {
  const [rec, setRec] = useState(50);
  const recs = buildRecs(target, rec / 100, days);
  const t = totals(target, days);
  const gain = recs.reduce((s, r) => s + r.impact, 0);
  const projected = t.boxes + Math.min(gain, t.gap);
  if (!days.length) return <EmptyData />;
  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5">
        <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles className="h-4 w-4 text-chart-4" />Improvement report (generated from the saved hourly entries)</div>
        <p className="mt-2 text-sm text-muted-foreground">
          Each recommendation is tied to measured losses. Impact = boxes lost to that cause × the share you expect to recover. Adjust the recovery assumption:
        </p>
        <div className="mt-3 flex items-center gap-3">
          <input type="range" min={10} max={100} step={5} value={rec} onChange={(e) => setRec(+e.target.value)} className="w-full max-w-xs accent-[hsl(var(--primary))]" aria-label="Recovery percentage" />
          <span className="w-12 text-sm font-semibold">{rec}%</span>
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Current month" value={f0(t.boxes)} sub={`${f1(t.perSched)} per scheduled hour`} />
        <Kpi label="Recoverable boxes" value={`+${f0(Math.min(gain, t.gap))}`} sub={`at ${rec}% recovery`} tone="good" />
        <Kpi label="Projected output" value={f0(projected)} sub={`same ${t.days} days · ${f1(t.targetBoxes ? (projected / t.targetBoxes) * target : 0)} per hour`} />
        <Kpi label="Remaining gap" value={f0(Math.max(0, t.targetBoxes - projected))} sub={`of ${f0(t.targetBoxes)} target`} />
      </div>
      <div className="space-y-3">
        {recs.map((r, i) => (
          <Card key={r.id} className="p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{i + 1}</span>
                <div>
                  <h3 className="font-semibold leading-tight">{r.title}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">Linked cause: {r.cat}</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={r.priority === "High" ? "destructive" : "secondary"}>{r.priority}</Badge>
                <span className="text-sm font-semibold text-chart-2">+{f0(r.impact)} boxes</span>
              </div>
            </div>
            <p className="mt-3 text-sm"><b>Evidence:</b> {r.evidence}</p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
              {r.actions.map((a) => <li key={a}>{a}</li>)}
            </ul>
            <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
              <span className="flex items-center gap-1"><User className="h-3.5 w-3.5" />Owner: {r.owner}</span>
              <span className="flex items-center gap-1"><Target className="h-3.5 w-3.5" />KPI: {r.kpi}</span>
            </div>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Recommendations are computed by rules over your own data, not by an external model. Owners are suggestions.</p>
    </div>
  );
}

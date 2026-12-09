import { useState } from "react";
import { CheckCircle2, Loader2, Sparkles, TrendingDown } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cloud } from "@/integrations/cloud/client";
import { usePlan } from "@/lib/usePlan";
import { cn } from "@/lib/utils";

const fmt = (n: number) => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(n);

function Stat({ label, value, sub, bad }: { label: string; value: string; sub?: string; bad?: boolean }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tracking-tight", bad && "text-destructive")}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </Card>
  );
}

export default function Plan() {
  const p = usePlan();
  const [ai, setAi] = useState("");
  const [busy, setBusy] = useState(false);
  const pct = Math.min(100, Math.round((p.producedMonth / Math.max(1, p.monthTarget)) * 100));
  const behind = p.status === "behind";

  const askAi = async () => {
    setBusy(true);
    try {
      const facts = {
        monthTarget: p.monthTarget, producedThisMonth: p.producedMonth, workingDaysLeft: p.daysLeft, dailyGoal: p.dailyGoal,
        hourlyGoal: p.hourlyGoal, lineCapacityPerHour: p.hourlyCapacity, producedToday: p.producedToday, expectedByNow: p.expectedSoFar,
        behindBy: p.shortfall, gapGrowing: p.growing, stoppageMinutesToday: p.stopMinToday, topCauses7d: p.causes.slice(0, 5), projectedMonthAtCurrentPace: p.projectedMonth,
      };
      const text = await cloud.ai.generate(`Facts for a mould-box production line (boxes are moulds):\n${JSON.stringify(facts)}\n\nWrite a short recovery plan for the supervisor: numbered, most important and fastest fixes first, plain words, at most 7 lines.`, {
        system: "You are a production planner for a foundry moulding line. Use only the numbers given. Be concrete and brief.",
        model: "fast",
        maxTokens: 500,
      });
      setAi(text);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const maxBar = Math.max(1, ...p.series.map((x) => Math.max(x.actual, x.expected)));

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold tracking-tight">Daily goal</h2>
        <p className="text-sm text-muted-foreground">Production day {p.today}. The goal moves with the month: remaining boxes ÷ working days left.</p>
      </div>

      {behind ? (
        <Card className="border-destructive/40 bg-destructive/10 p-4">
          <p className="flex items-center gap-2 font-semibold text-destructive"><TrendingDown className="h-4 w-4" />Falling short of today's goal</p>
          <p className="mt-1 text-sm">
            {fmt(p.shortfall)} boxes behind where the day should be{p.growing ? ", and the gap has grown for the last 3 hours" : ""}.
            {p.stopMinToday > 0 && ` ${p.stopMinToday} min of stoppage so far cost about ${fmt(p.lostBoxesToday)} boxes.`}
          </p>
        </Card>
      ) : p.status === "ok" ? (
        <Card className="flex items-center gap-2 p-4 text-sm"><CheckCircle2 className="h-4 w-4 text-chart-2" />On track for today's goal. Nothing to fix.</Card>
      ) : p.status === "nodata" ? (
        <Card className="p-4 text-sm text-muted-foreground">No hours entered yet today, so there is nothing to compare with the goal.{p.missing > 0 && ` ${p.missing} closed hour${p.missing > 1 ? "s are" : " is"} waiting for an entry.`}</Card>
      ) : (
        <Card className="flex items-center gap-2 p-4 text-sm"><CheckCircle2 className="h-4 w-4 text-chart-2" />Monthly target reached.</Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Today's goal" value={`${fmt(p.dailyGoal)} boxes`} sub={`${fmt(p.hourlyGoal)} an hour · line capacity ${fmt(p.hourlyCapacity)} an hour`} />
        <Stat label="Made today" value={`${fmt(p.producedToday)} boxes`} sub={`Should be ${fmt(p.expectedSoFar)} after ${p.entered} hour${p.entered === 1 ? "" : "s"}`} bad={behind} />
        <Stat label="This month" value={`${fmt(p.producedMonth)} / ${fmt(p.monthTarget)}`} sub={`${p.daysLeft} working day${p.daysLeft === 1 ? "" : "s"} left`} />
        <Stat label="At current pace" value={`${fmt(p.projectedMonth)} boxes`} sub={p.projectedMonth >= p.monthTarget ? "Reaches the monthly target" : `${fmt(p.monthTarget - p.projectedMonth)} short of target`} bad={p.projectedMonth < p.monthTarget} />
      </div>

      <Card className="p-4">
        <div className="mb-2 flex justify-between text-xs text-muted-foreground"><span>Month progress</span><span>{pct}%</span></div>
        <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></div>
      </Card>

      {p.series.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">Made vs should be, hour by hour (running total)</h3>
          <div className="flex h-36 items-end gap-1.5" role="img" aria-label="Running total made against the running goal for each entered hour">
            {p.series.map((x) => (
              <div key={x.slot} className="flex flex-1 flex-col items-center gap-1">
                <div className="relative flex h-28 w-full items-end justify-center gap-0.5">
                  <div className="w-1/2 rounded-t bg-muted-foreground/30" style={{ height: `${(x.expected / maxBar) * 100}%` }} title={`Should be ${x.expected}`} />
                  <div className={cn("w-1/2 rounded-t", x.shortfall > 0 ? "bg-destructive" : "bg-chart-2")} style={{ height: `${(x.actual / maxBar) * 100}%` }} title={`Made ${x.actual}`} />
                </div>
                <span className="text-[10px] text-muted-foreground">{(7 + x.slot) % 24}h</span>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Grey = should be, coloured = made (red when behind).</p>
        </Card>
      )}

      {(behind || p.status === "nodata") && p.actions.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">What to fix, in priority order</h3>
          <ol className="space-y-3">
            {p.actions.map((a, i) => (
              <li key={i} className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{i + 1}</span>
                <div>
                  <p className="text-sm font-medium">{a.title} {a.tag && <Badge variant="secondary" className="ml-1">{a.tag}</Badge>}</p>
                  <p className="text-sm text-muted-foreground">{a.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {p.causes.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-3 text-sm font-semibold">Time lost by cause, last 7 days</h3>
          <div className="space-y-2">
            {p.causes.map((c) => (
              <div key={c.cause} className="text-sm">
                <div className="flex justify-between"><span>{c.cause}</span><span className="text-muted-foreground">{c.minutes} min · ≈ {fmt(c.boxes)} boxes</span></div>
                <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-chart-3" style={{ width: `${(c.minutes / p.causes[0].minutes) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {(behind || p.status === "nodata") && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">AI recovery plan</h3>
            <Button size="sm" variant="outline" onClick={askAi} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1.5 h-4 w-4" />}Write a plan
            </Button>
          </div>
          {ai ? <p className="mt-3 whitespace-pre-line text-sm">{ai}</p> : <p className="mt-2 text-sm text-muted-foreground">Turns the numbers above into a short plan the supervisor can follow.</p>}
        </Card>
      )}
    </div>
  );
}

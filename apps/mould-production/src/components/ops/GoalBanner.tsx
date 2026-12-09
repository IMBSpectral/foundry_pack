import { useEffect, useRef } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { pushLocal } from "@/lib/notify";
import type { Plan } from "@/lib/plan";

/** Shows only when the day is falling short of the goal. Nothing is shown while things are on track. */
export default function GoalBanner({ plan, onOpen }: { plan: Plan; onOpen: () => void }) {
  const last = useRef("");
  const behind = plan.status === "behind";
  const key = `${plan.today}:${plan.entered}`;
  useEffect(() => {
    if (!behind || last.current === key) return;
    last.current = key;
    const msg = `${plan.shortfall} boxes behind today's goal${plan.growing ? " and the gap is growing" : ""}.`;
    toast.warning(msg);
    void pushLocal("Behind today's goal", msg, "goal-" + plan.today);
  }, [behind, key, plan.shortfall, plan.growing, plan.today]);
  if (!behind) return null;
  return (
    <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3">
      <div className="flex items-start gap-2 text-sm">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <p>
          <b>{plan.shortfall} boxes behind</b> today's goal of {plan.dailyGoal}
          {plan.growing ? ", and the gap is growing every hour" : ""}. {plan.stopMinToday > 0 && `${plan.stopMinToday} min lost to stoppages so far (about ${plan.lostBoxesToday} boxes).`}
        </p>
      </div>
      <Button size="sm" variant="outline" onClick={onOpen}>See what to fix</Button>
    </div>
  );
}

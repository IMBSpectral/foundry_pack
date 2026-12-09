import { useMemo } from "react";
import { useOps } from "@/lib/ops";
import { computePlan, workingDaysFrom } from "@/lib/plan";
import { lunchSlots, settingNum, useSession } from "@/lib/session";
import { productionDate } from "../../functions/_shared/shifts";

/** The daily goal follows from the one target per hour: target x productive hours x working days (Mon to Sat) in the month. */
export function usePlan() {
  const s = useSession();
  const ops = useOps();
  return useMemo(() => {
    const off = settingNum(s.settings, "tz", 330);
    const lunch = lunchSlots(s.settings, productionDate(ops.now, off));
    const target = settingNum(s.settings, "target", 14);
    const hours = Math.max(1, 24 - Math.max(2, lunch.length));
    const month = productionDate(ops.now, off).slice(0, 7);
    const monthTarget = target * hours * workingDaysFrom(month + "-01");
    return computePlan({
      entries: ops.entries,
      nowMs: ops.now,
      off,
      lunch,
      rate: target,
      workers: 1,
      shiftHours: hours,
      monthTarget,
      missing: ops.due.length,
    });
  }, [ops.entries, ops.now, ops.due.length, s.settings]);
}

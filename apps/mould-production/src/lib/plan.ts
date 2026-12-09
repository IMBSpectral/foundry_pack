// Daily goal and recovery plan, worked out from the hourly entries. Plain functions, no UI.
import { addDays, productionDate } from "../../functions/_shared/shifts";

export interface PlanEntry {
  date: string;
  slot: number;
  moulds: number;
  stop_min: number;
  cause: string | null;
}
export interface PlanInput {
  entries: PlanEntry[];
  nowMs: number;
  off: number;
  lunch: number[];
  /** Boxes one worker builds per hour. */
  rate: number;
  workers: number;
  /** Productive hours per day. */
  shiftHours: number;
  /** Boxes wanted this calendar month. */
  monthTarget: number;
  /** Closed hours with no entry yet. */
  missing: number;
}
export type PlanStatus = "ok" | "behind" | "nodata" | "done";
export interface CauseLoss {
  cause: string;
  minutes: number;
  hours: number;
  boxes: number;
  perDay: number;
}
export interface Action {
  title: string;
  detail: string;
  tag?: string;
}
export interface Plan {
  status: PlanStatus;
  today: string;
  entered: number;
  monthTarget: number;
  producedBefore: number;
  producedToday: number;
  producedMonth: number;
  daysLeft: number;
  dailyGoal: number;
  hourlyGoal: number;
  hourlyCapacity: number;
  dailyCapacity: number;
  expectedSoFar: number;
  shortfall: number;
  growing: boolean;
  stopMinToday: number;
  lostBoxesToday: number;
  projectedMonth: number;
  series: { slot: number; actual: number; expected: number; shortfall: number }[];
  causes: CauseLoss[];
  actions: Action[];
  missing: number;
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const r1 = (n: number) => Math.round(n * 10) / 10;

const isSunday = (d: string) => new Date(d + "T00:00:00Z").getUTCDay() === 0;

/** Working days (Mon to Sat) from this date to the end of its month, the date included. */
export function workingDaysFrom(date: string): number {
  const month = date.slice(0, 7);
  let d = date;
  let n = 0;
  while (d.slice(0, 7) === month) {
    if (!isSunday(d)) n++;
    d = addDays(d, 1);
  }
  return n;
}

export function computePlan(i: PlanInput): Plan {
  const today = productionDate(i.nowMs, i.off);
  const month = today.slice(0, 7);
  const inMonth = i.entries.filter((e) => e.date.startsWith(month));
  const producedBefore = sum(inMonth.filter((e) => e.date < today).map((e) => e.moulds));
  const todays = i.entries.filter((e) => e.date === today).sort((a, b) => a.slot - b.slot);
  const producedToday = sum(todays.map((e) => e.moulds));
  const producedMonth = producedBefore + producedToday;

  const daysLeft = Math.max(1, workingDaysFrom(today));
  const dailyGoal = Math.ceil(Math.max(0, i.monthTarget - producedBefore) / daysLeft);
  const sh = Math.max(1, i.shiftHours);
  const hourlyGoal = r1(dailyGoal / sh);
  const hourlyCapacity = r1(i.rate * i.workers);
  const dailyCapacity = r1(hourlyCapacity * sh);

  let cumA = 0;
  let cumE = 0;
  const series = todays.map((e) => {
    cumA += e.moulds;
    cumE += dailyGoal / sh;
    return { slot: e.slot, actual: cumA, expected: r1(cumE), shortfall: r1(cumE - cumA) };
  });
  const last = series[series.length - 1];
  const expectedSoFar = last ? last.expected : 0;
  const shortfall = last ? Math.max(0, last.shortfall) : 0;
  const n = series.length;
  const growing = n >= 3 && series[n - 1].shortfall > series[n - 2].shortfall && series[n - 2].shortfall > series[n - 3].shortfall && series[n - 1].shortfall > 0;

  let status: PlanStatus = "ok";
  if (producedMonth >= i.monthTarget) status = "done";
  else if (!todays.length) status = "nodata";
  else if (shortfall >= 1 && shortfall > 0.1 * expectedSoFar) status = "behind";

  const stopMinToday = sum(todays.map((e) => e.stop_min));
  const lostBoxesToday = r1((stopMinToday / 60) * hourlyCapacity);

  const daysWithData = new Set(inMonth.map((e) => e.date)).size;
  const avgDay = daysWithData ? producedMonth / daysWithData : 0;
  const projectedMonth = Math.round(producedBefore + producedToday + avgDay * Math.max(0, daysLeft - 1));

  // Where the lost time went in the last 7 production days.
  const from = addDays(today, -6);
  const recent = i.entries.filter((e) => e.date >= from && e.date <= today);
  const byCause = new Map<string, { minutes: number; hours: number }>();
  for (const e of recent) {
    if (e.stop_min > 0) {
      const k = (e.cause ?? "").trim() || "Unspecified";
      const c = byCause.get(k) ?? { minutes: 0, hours: 0 };
      c.minutes += e.stop_min;
      c.hours += 1;
      byCause.set(k, c);
    }
  }
  const causes: CauseLoss[] = [...byCause.entries()]
    .map(([cause, c]) => {
      const boxes = r1((c.minutes / 60) * hourlyCapacity);
      return { cause, minutes: c.minutes, hours: c.hours, boxes, perDay: r1(boxes / 7) };
    })
    .sort((a, b) => b.minutes - a.minutes);

  const actions: Action[] = [];
  if (status === "behind" || status === "nodata") {
    // 1. Biggest stoppage causes first.
    causes.slice(0, 3).forEach((c, idx) => {
      actions.push({
        title: `Fix "${c.cause}"`,
        detail: `${c.minutes} min lost over ${c.hours} hour${c.hours > 1 ? "s" : ""} in the last 7 days, about ${c.boxes} boxes (${c.perDay} a day).`,
        tag: idx === 0 ? "Highest impact" : c.hours >= 3 ? "Recurring" : undefined,
      });
    });
    // 2. Hours of the day that run under the goal.
    const bySlot = new Map<number, number[]>();
    for (const e of recent) bySlot.set(e.slot, [...(bySlot.get(e.slot) ?? []), e.moulds]);
    const weak = [...bySlot.entries()]
      .filter(([, v]) => v.length >= 2)
      .map(([slot, v]) => ({ slot, avg: sum(v) / v.length }))
      .filter((x) => x.avg < hourlyGoal)
      .sort((a, b) => a.avg - b.avg)
      .slice(0, 2);
    for (const wk of weak) {
      actions.push({ title: `Look at slot ${wk.slot + 1} (hour ${(7 + wk.slot) % 24}:00)`, detail: `It averages ${r1(wk.avg)} boxes against a goal of ${hourlyGoal} an hour. Check shift changes, breaks and material staging at that time.`, tag: "Quick check" });
    }
    // 3. Capacity against the goal.
    if (dailyGoal > dailyCapacity && i.rate > 0 && hourlyCapacity > 0) {
      const needWorkers = Math.ceil(dailyGoal / (i.rate * sh)) - i.workers;
      const needHours = Math.ceil(dailyGoal / hourlyCapacity) - sh;
      actions.push({
        title: "The goal is above what the shift can build",
        detail: `Capacity is ${dailyCapacity} boxes a day, the goal is ${dailyGoal}. Add ${needWorkers} worker${needWorkers > 1 ? "s" : ""} or run ${needHours} extra hour${needHours > 1 ? "s" : ""} a day.`,
        tag: "Capacity",
      });
    } else if (status === "behind") {
      const left = Math.max(0, sh - n);
      const need = dailyGoal - producedToday;
      if (left > 0) {
        const perHour = r1(need / left);
        actions.push({
          title: perHour > hourlyCapacity ? "Today cannot be fully recovered" : `Build ${perHour} boxes an hour for the rest of today`,
          detail:
            perHour > hourlyCapacity
              ? `Even at full speed (${hourlyCapacity} an hour) ${left} hour${left > 1 ? "s" : ""} will fall short. Plan to spread the gap over the next days.`
              : `${need} boxes are still needed in ${left} hour${left > 1 ? "s" : ""}; the line can do ${hourlyCapacity} an hour when it is running.`,
          tag: "Today",
        });
      }
    }
    if (i.missing > 0) {
      actions.push({ title: `Enter the ${i.missing} missing hour${i.missing > 1 ? "s" : ""}`, detail: "Without entries the loss is not visible and the plan is less accurate.", tag: "Data" });
    }
  }
  return { status, today, entered: n, monthTarget: i.monthTarget, producedBefore, producedToday, producedMonth, daysLeft, dailyGoal, hourlyGoal, hourlyCapacity, dailyCapacity, expectedSoFar: r1(expectedSoFar), shortfall: r1(shortfall), growing, stopMinToday, lostBoxesToday, projectedMonth, series, causes, actions, missing: i.missing };
}

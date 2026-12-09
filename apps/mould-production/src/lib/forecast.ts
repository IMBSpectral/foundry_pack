// Predicts the day's final box count from the saved hourly entries. Plain functions, no UI.
import type { DayRec } from "./data";

const n0 = (n: number) => Math.round(n).toLocaleString("en-IN");
const n1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-IN");

/** The production day starts at 07:00, so before 07:00 we are still in yesterday's day. */
export function businessDate(now: Date): string {
  const b = new Date(now.getTime() - 7 * 3600 * 1000);
  return `${b.getFullYear()}-${String(b.getMonth() + 1).padStart(2, "0")}-${String(b.getDate()).padStart(2, "0")}`;
}

/** Slot index of the hour that is running now (0 = 07:00). */
export const currentSlot = (now: Date) => (now.getHours() + 17) % 24;

const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const std = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

export interface Forecast {
  kind: "today" | "typical" | "none";
  date: string;
  soFar: number;
  expectedMore: number;
  projected: number;
  low: number;
  high: number;
  targetBoxes: number;
  remainingHours: number;
  missedHours: number;
  historyDays: number;
  basis: string;
}

export function forecastToday(target: number, days: DayRec[], now: Date): Forecast {
  const date = businessDate(now);
  const today = days.find((d) => d.date === date);
  const hist = days.filter((d) => d.date !== date && (d.entered ?? 0) > 0);
  const base: Forecast = { kind: "none", date, soFar: 0, expectedMore: 0, projected: 0, low: 0, high: 0, targetBoxes: 0, remainingHours: 0, missedHours: 0, historyDays: hist.length, basis: "" };
  if (!today && !hist.length) return base;

  // Boxes made in each hour on earlier days, per slot, and over all hours.
  const perSlot: number[][] = Array.from({ length: 24 }, () => []);
  const all: number[] = [];
  for (const d of hist) {
    const slots = d.slots ?? d.hourly.map((_, i) => i);
    for (const s of slots) {
      perSlot[s].push(d.hourly[s]);
      all.push(d.hourly[s]);
    }
  }
  if (!all.length && today) for (const s of today.slots ?? []) all.push(today.hourly[s]);
  const overall = mean(all);
  const sd = std(all);
  // Trust a slot's own history only when it has at least 3 days; otherwise use the overall hourly mean.
  const slotMean = (s: number) => (perSlot[s].length >= 3 ? mean(perSlot[s]) : overall);

  if (!today) {
    const recent = hist.slice(-7).map((d) => d.boxes);
    const sched = Math.round(mean(hist.slice(-7).map((d) => d.sched ?? 21)));
    return {
      ...base,
      kind: "typical",
      projected: mean(recent),
      low: Math.min(...recent),
      high: Math.max(...recent),
      targetBoxes: target * sched,
      remainingHours: sched,
      basis: `average of the last ${recent.length} day(s) with entries`,
    };
  }

  const done = new Set(today.slots ?? []);
  const skip = new Set(today.skipped ?? []);
  const cur = currentSlot(now);
  let remainingHours = 0;
  let missed = 0;
  let expected = 0;
  for (let s = 0; s < 24; s++) {
    if (done.has(s) || skip.has(s)) continue;
    if (s < cur) { missed++; continue; }
    const w = s === cur ? 1 - now.getMinutes() / 60 : 1;
    remainingHours += w;
    expected += slotMean(s) * w;
  }
  const spread = sd * Math.sqrt(Math.max(1, remainingHours));
  return {
    ...base,
    kind: "today",
    soFar: today.boxes,
    expectedMore: expected,
    projected: today.boxes + expected,
    low: today.boxes + Math.max(0, expected - spread),
    high: today.boxes + expected + spread,
    targetBoxes: target * (today.sched ?? 21),
    remainingHours,
    missedHours: missed,
    historyDays: hist.length,
    basis: all.length ? `${n1(overall)} boxes per hour on average over ${hist.length} earlier day(s), slot by slot where there are 3 or more days of history` : "today's own hourly average",
  };
}

export function forecastText(target: number, days: DayRec[], now: Date): string {
  const f = forecastToday(target, days, now);
  if (f.kind === "none") return "There is no history to predict from yet. Enter some hours first.";
  const pctOf = (v: number) => (f.targetBoxes ? `${((v / f.targetBoxes) * 100).toFixed(0)}%` : "n/a");
  if (f.kind === "typical") {
    return `Nothing is entered for today yet. Based on the ${f.basis}, a typical day gives about ${n0(f.projected)} boxes (range ${n0(f.low)}–${n0(f.high)}), against a target of ${n0(f.targetBoxes)} (${target}/h × ${f.remainingHours} h): about ${pctOf(f.projected)} of target.`;
  }
  const lines = [
    `Forecast for today's final count: about ${n0(f.projected)} boxes (likely range ${n0(f.low)}–${n0(f.high)}), against the target of ${n0(f.targetBoxes)}: about ${pctOf(f.projected)} of target.`,
    `So far: ${n0(f.soFar)} boxes entered. Still to come: ${n1(f.remainingHours)} h, expected to add about ${n0(f.expectedMore)} boxes.`,
    `Basis: ${f.basis}. This is a statistical estimate. It assumes the usual stoppages and doesn't know about today's plan.`,
  ];
  if (f.missedHours) lines.push(`${f.missedHours} earlier hour(s) today have no entry yet. Their boxes aren't counted, so the real total may be higher once they are entered.`);
  if (f.projected < f.targetBoxes) lines.push(`To reach the target you would need about ${n1((f.targetBoxes - f.soFar) / Math.max(0.5, f.remainingHours))} boxes per remaining hour.`);
  return lines.join("\n");
}

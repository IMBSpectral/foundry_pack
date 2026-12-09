// Turns saved hourly entries into the per-day records the dashboard pages use, and applies the
// Hours / Day / Month / Range filter. Plain functions, no UI.
import type { DayRec, Ev } from "./data";

export interface EntryLike {
  date: string;
  slot: number;
  moulds: number;
  stop_min: number;
  cause: string | null;
  reason: string | null;
  pattern: string | null;
}

export type FilterMode = "hours" | "day" | "month" | "range";
export interface DashFilter {
  mode: FilterMode;
  /** Hours mode: first and last slot (0 = 07:00) to include, on every day. */
  fromSlot: number;
  toSlot: number;
  date: string;
  month: string; // YYYY-MM
  from: string;
  to: string;
}

/** An hour in which boxes were made keeps at least this many minutes of running time. */
export const MIN_RUN_MIN = 15;

/**
 * Stoppage minutes that count against one hour. An hour has 60 minutes, so more can't be lost.
 * If moulds were made in an hour logged as fully stopped, the entry contradicts itself: moulds
 * are real, so we keep MIN_RUN_MIN of running time instead of dividing by zero running time.
 */
export function effectiveStop(moulds: number, stopMin: number): { min: number; conflict: boolean } {
  const capped = Math.min(Math.max(0, stopMin), 60);
  if (moulds > 0 && capped > 60 - MIN_RUN_MIN) return { min: 60 - MIN_RUN_MIN, conflict: true };
  return { min: capped, conflict: false };
}

export function defaultFilter(today: string): DashFilter {
  return { mode: "month", fromSlot: 0, toSlot: 23, date: today, month: today.slice(0, 7), from: today.slice(0, 7) + "-01", to: today };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayLabel = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1] ?? ""}`;

/** The slot window the filter looks at (the whole day unless the Hours filter is on). */
export function slotWindow(f: DashFilter): [number, number] {
  if (f.mode !== "hours") return [0, 23];
  return [Math.min(f.fromSlot, f.toSlot), Math.max(f.fromSlot, f.toSlot)];
}

export function applyFilter<T extends EntryLike>(entries: T[], f: DashFilter): T[] {
  const [a, b] = slotWindow(f);
  return entries.filter((e) => {
    if (e.slot < a || e.slot > b) return false;
    if (f.mode === "day") return e.date === f.date;
    if (f.mode === "month") return e.date.startsWith(f.month);
    if (f.mode === "range") return e.date >= (f.from <= f.to ? f.from : f.to) && e.date <= (f.from <= f.to ? f.to : f.from);
    return true;
  });
}

export function describeFilter(f: DashFilter, slotLabel: (s: number) => string): string {
  const [a, b] = slotWindow(f);
  if (f.mode === "hours") return `${slotLabel(a)} to ${slotLabel(b)} on every day`;
  if (f.mode === "day") return dayLabel(f.date) + " " + f.date.slice(0, 4);
  if (f.mode === "month") return `${MONTHS[Number(f.month.slice(5, 7)) - 1] ?? ""} ${f.month.slice(0, 4)}`;
  return `${f.from} to ${f.to}`;
}

/** One record per date that has at least one entry, oldest first. Lunch hours are not expected unless they were worked. */
export function entriesToDays(entries: EntryLike[], lunch: number[] | ((date: string) => number[]), window: [number, number] = [0, 23]): DayRec[] {
  const lunchOn = (d: string) => new Set(typeof lunch === "function" ? lunch(d) : lunch);
  const byDate = new Map<string, EntryLike[]>();
  for (const e of entries) {
    byDate.set(e.date, [...(byDate.get(e.date) ?? []), e]);
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => {
      const skip = lunchOn(date);
      const worked = new Set(rows.map((r) => r.slot));
      const window24 = Array.from({ length: window[1] - window[0] + 1 }, (_, i) => window[0] + i);
      // A lunch hour that was worked (an entry exists) counts as a scheduled hour.
      // Scheduled day = 24 h minus the lunch hours (always at least 2, so a full day is 22 h), whether or not they were worked.
      const lunchIn = window24.filter((s) => skip.has(s)).length;
      const deduct = window24.length === 24 ? Math.max(2, lunchIn) : lunchIn;
      const sched = Math.max(1, window24.length - deduct);
      const skipped = window24.filter((s) => skip.has(s) && !worked.has(s));
      const hourly = Array<number>(24).fill(0);
      const events: Ev[] = [];
      const patterns: string[] = [];
      let boxes = 0;
      let stopped = 0;
      let conflicts = 0;
      const slotInfo: NonNullable<DayRec["slotInfo"]> = {};
      for (const e of rows) {
        slotInfo[e.slot] = { stop_min: e.stop_min, cause: (e.cause ?? "").split(";").map((c) => c.trim()).filter(Boolean).join(", "), reason: (e.reason ?? "").trim(), pattern: (e.pattern ?? "").trim() };
        hourly[e.slot] = e.moulds;
        boxes += e.moulds;
        const eff = effectiveStop(e.moulds, e.stop_min);
        if (eff.conflict) conflicts += 1;
        stopped += eff.min;
        if (eff.min > 0) {
          // Several causes can share one stoppage: split the minutes evenly so totals stay the same.
          const cs = (e.cause ?? "").split(";").map((c) => c.trim()).filter(Boolean);
          const list = cs.length ? cs : ["Unspecified"];
          for (const c of list) events.push({ cat: c, min: eff.min / list.length, reason: (e.reason ?? "").trim() || "No reason given", slot: e.slot });
        }
        const p = (e.pattern ?? "").trim();
        if (p && (e.cause ?? "").split(";").map((c) => c.trim()).includes("Pattern change")) patterns.push(p);
      }
      const workHrs = Math.max(0, rows.length - stopped / 60);
      return {
        date,
        label: dayLabel(date),
        sheet: "Hourly entries",
        boxes,
        workHrs,
        reportedBph: workHrs ? boxes / workHrs : 0,
        patterns,
        events,
        hourly,
        rawHourly: hourly,
        sched,
        entered: rows.length,
        slots: [...worked].sort((a, b) => a - b),
        skipped,
        conflicts,
        slotInfo,
      };
    });
}

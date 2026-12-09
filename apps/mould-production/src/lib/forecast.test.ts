import { describe, expect, it } from "vitest";
import { entriesToDays, effectiveStop } from "./liveDays";
import { businessDate, forecastToday } from "./forecast";
import { totals } from "./analytics";

const row = (date: string, slot: number, moulds: number, stop_min = 0) => ({ date, slot, moulds, stop_min, cause: stop_min ? "Manpower" : null, reason: null, pattern: null });

describe("effectiveStop", () => {
  it("caps at 60 and keeps running time when moulds were made", () => {
    expect(effectiveStop(0, 90)).toEqual({ min: 60, conflict: false });
    expect(effectiveStop(10, 60)).toEqual({ min: 45, conflict: true });
    expect(effectiveStop(10, 20)).toEqual({ min: 20, conflict: false });
  });
});

describe("running hours", () => {
  it("does not inflate the average with full-hour stoppages that still made moulds", () => {
    const days = entriesToDays([row("2026-11-13", 0, 10, 60), row("2026-11-13", 1, 10)], []);
    expect(days[0].conflicts).toBe(1);
    expect(days[0].workHrs).toBeCloseTo(1.25);
    expect(totals(10, days).bph).toBeCloseTo(16);
  });
});

describe("forecast", () => {
  it("business day rolls over at 07:00", () => {
    expect(businessDate(new Date(2026, 10, 14, 3, 0))).toBe("2026-11-13");
    expect(businessDate(new Date(2026, 10, 14, 8, 0))).toBe("2026-11-14");
  });
  it("adds expected boxes for the hours still to come", () => {
    const hist = [1, 2, 3].flatMap((d) => Array.from({ length: 24 }, (_, s) => row(`2026-11-0${d}`, s, 10)));
    const today = [row("2026-11-13", 0, 10), row("2026-11-13", 1, 10)];
    const days = entriesToDays([...hist, ...today], []);
    // 09:00 sharp = slot 2 running: 22 hours remain, 10 boxes each.
    const f = forecastToday(14, days, new Date(2026, 10, 13, 9, 0));
    expect(f.kind).toBe("today");
    expect(f.remainingHours).toBeCloseTo(22);
    expect(f.projected).toBeCloseTo(240);
  });
});

import { describe, expect, it } from "vitest";
import { categoryStats, completeness, dayMetrics, lackingSummary, pearson, totals } from "./analytics";
import { applyFilter, defaultFilter, entriesToDays, slotWindow, type EntryLike } from "./liveDays";

const e = (date: string, slot: number, moulds: number, stop_min = 0, cause: string | null = null): EntryLike => ({
  date, slot, moulds, stop_min, cause, reason: cause ? "reason" : null, pattern: null,
});

const ENTRIES: EntryLike[] = [
  e("2026-11-10", 0, 14),
  e("2026-11-10", 1, 10, 30, "Breakdown"),
  e("2026-11-11", 0, 16),
  e("2026-11-11", 5, 12, 60, "Power cut"),
  e("2026-12-01", 2, 14),
];

describe("live days", () => {
  it("groups entries by date and sums boxes", () => {
    const d = entriesToDays(ENTRIES, []);
    expect(d.map((x) => x.date)).toEqual(["2026-11-10", "2026-11-11", "2026-12-01"]);
    expect(d[0].boxes).toBe(24);
    expect(d[0].entered).toBe(2);
    expect(d[0].sched).toBe(22);
  });
  it("running hours exclude stoppage minutes", () => {
    const d = entriesToDays(ENTRIES, [])[0];
    expect(d.workHrs).toBeCloseTo(1.5);
    expect(d.events).toEqual([{ cat: "Breakdown", min: 30, reason: "reason", slot: 1 }]);
  });
  it("always deducts two lunch hours from the 24 h day", () => {
    const d = entriesToDays([e("2026-11-10", 5, 9), e("2026-11-10", 6, 9)], [5, 8]);
    expect(d[0].boxes).toBe(18);
    expect(d[0].sched).toBe(22);
  });
  it("uses each day's own lunch hours", () => {
    const d = entriesToDays([e("2026-11-10", 6, 9), e("2026-11-11", 6, 9)], (date) => (date === "2026-11-10" ? [1, 2] : []));
    expect(d.map((x) => x.sched)).toEqual([22, 22]);
  });
  it("filters by day, month, range and hours", () => {
    const f = defaultFilter("2026-11-11");
    expect(applyFilter(ENTRIES, { ...f, mode: "day" })).toHaveLength(2);
    expect(applyFilter(ENTRIES, { ...f, mode: "month", month: "2026-11" })).toHaveLength(4);
    expect(applyFilter(ENTRIES, { ...f, mode: "range", from: "2026-11-11", to: "2026-12-31" })).toHaveLength(3);
    expect(applyFilter(ENTRIES, { ...f, mode: "range", from: "2026-12-31", to: "2026-11-11" })).toHaveLength(3);
    expect(applyFilter(ENTRIES, { ...f, mode: "hours", fromSlot: 1, toSlot: 5 })).toHaveLength(3);
    expect(slotWindow({ ...f, mode: "hours", fromSlot: 8, toSlot: 2 })).toEqual([2, 8]);
  });
  it("empty data gives empty results, not errors", () => {
    expect(entriesToDays([], [])).toEqual([]);
    expect(totals(14, []).boxes).toBe(0);
    expect(lackingSummary(14, [])).toHaveLength(1);
  });
});

describe("analytics", () => {
  const days = entriesToDays(ENTRIES, [3, 4]);
  it("gap decomposes exactly", () => {
    for (const d of days) {
      const m = dayMetrics(d, 14);
      expect(m.downtimeLoss + m.unloggedLoss + m.speedLoss).toBeCloseTo(m.gap, 6);
    }
  });
  it("category minutes sum to the logged stoppage", () => {
    const sum = categoryStats(14, days).reduce((s, c) => s + c.min, 0);
    expect(sum).toBe(days.flatMap((d) => d.events).reduce((s, x) => s + x.min, 0));
  });
  it("reports missing hours per day", () => {
    const c = completeness(days);
    expect(c[0].expected).toBe(22);
    expect(c[0].missing).toBe(20);
  });
  it("pearson", () => {
    expect(pearson([1, 2, 3], [2, 4, 6])).toBeCloseTo(1);
  });
});

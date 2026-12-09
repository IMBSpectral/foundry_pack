import { describe, expect, it } from "vitest";
import { computePlan, workingDaysFrom, type PlanEntry } from "./plan";

// 2026-11-11 12:00 India time (UTC+5:30) is production day 2026-11-11, hour slot 5 has just closed.
const now = Date.UTC(2026, 10, 11, 6, 30, 0);
const base = { nowMs: now, off: 330, lunch: [] as number[], rate: 2, workers: 7, shiftHours: 8, monthTarget: 800, missing: 0 };
const e = (slot: number, moulds: number, stop_min = 0, cause: string | null = null, date = "2026-11-11"): PlanEntry => ({ date, slot, moulds, stop_min, cause });

describe("workingDaysFrom", () => {
  it("counts Mon to Sat to the end of the month, the date included", () => {
    expect(workingDaysFrom("2026-11-30")).toBe(1); // a Monday
    expect(workingDaysFrom("2026-11-29")).toBe(1); // a Sunday, only the 30th is left
  });
});

describe("computePlan", () => {
  it("spreads the remaining monthly target over the remaining working days", () => {
    const p = computePlan({ ...base, entries: [e(0, 4), e(1, 4)] });
    expect(p.daysLeft).toBe(workingDaysFrom("2026-11-11"));
    expect(p.dailyGoal).toBe(Math.ceil(800 / p.daysLeft));
    expect(p.hourlyCapacity).toBe(14);
    expect(p.dailyCapacity).toBe(112);
  });
  it("is ok when output keeps up with the goal", () => {
    const p = computePlan({ ...base, entries: [e(0, 20), e(1, 20), e(2, 20)] });
    expect(p.status).toBe("ok");
    expect(p.actions).toHaveLength(0);
  });
  it("is behind, growing and lists the biggest cause first when output lags", () => {
    const entries = [e(0, 0, 40, "Mould change"), e(1, 1, 20, "Sand shortage"), e(2, 0, 30, "Mould change"), e(3, 0, 10, "Mould change")];
    const p = computePlan({ ...base, monthTarget: 2000, entries });
    expect(p.status).toBe("behind");
    expect(p.growing).toBe(true);
    expect(p.causes[0].cause).toBe("Mould change");
    expect(p.actions[0].title).toContain("Mould change");
    expect(p.actions[0].tag).toBe("Highest impact");
  });
  it("flags a goal above capacity with the workers needed", () => {
    const p = computePlan({ ...base, monthTarget: 5000, entries: [e(0, 1), e(1, 1)] });
    const cap = p.actions.find((a) => a.tag === "Capacity");
    expect(cap).toBeTruthy();
  });
  it("reports no data before the first entry of the day", () => {
    expect(computePlan({ ...base, entries: [] }).status).toBe("nodata");
  });
  it("is done once the month target is reached", () => {
    expect(computePlan({ ...base, monthTarget: 10, entries: [e(0, 12)] }).status).toBe("done");
  });
});

import { describe, expect, it } from "vitest";
import { answer } from "./analytics";
import { entriesToDays } from "./liveDays";
import { addDays, matchReasons, parsePeriod, reasonImpact, weekRange } from "./period";

const e = (date: string, slot: number, moulds: number, stop_min: number, cause: string | null, reason: string | null) => ({ date, slot, moulds, stop_min, cause, reason, pattern: null });

const days = entriesToDays(
  [
    e("2026-11-10", 0, 10, 30, "Breakdown", "Elevator motor failed"),
    e("2026-11-10", 1, 12, 0, null, null),
    e("2026-11-11", 2, 8, 45, "Breakdown", "Elevator motor failed"),
    e("2026-11-11", 3, 14, 20, "Power cut", "Grid outage"),
    e("2026-11-03", 4, 9, 60, "Manpower", "Late start"),
  ],
  [],
);

describe("week and dates", () => {
  it("finds Monday to Sunday", () => {
    expect(weekRange("2026-11-13")).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    expect(weekRange("2026-11-15")).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
  });
});

describe("reason impact", () => {
  it("adds hours per reason", () => {
    const r = reasonImpact(14, days);
    const m = r.rows.find((x) => x.reason === "Elevator motor failed")!;
    expect(m.min).toBe(75);
    expect(m.hours).toBeCloseTo(1.25);
    expect(m.days).toBe(2);
    expect(m.slots).toBe(2);
    expect(r.totalMin).toBe(30 + 45 + 20 + 45);
  });
  it("matches a cause or a reason in a question", () => {
    const rows = reasonImpact(14, days).rows;
    expect(matchReasons("hours affected by breakdown", rows).level).toBe("cause");
    expect(matchReasons("how long did the elevator motor stop us", rows).rows[0].reason).toBe("Elevator motor failed");
    expect(matchReasons("total hours affected", rows).level).toBe("none");
  });
  it("reads the period from a question", () => {
    expect(parsePeriod("breakdown this week", "2026-11-12", days).days).toHaveLength(2);
    expect(parsePeriod("on 3 nov", "2026-11-12", days).days).toHaveLength(1);
  });
});

describe("assistant", () => {
  const now = new Date("2026-11-12T12:00:00");
  it("answers hours affected by a reason", () => {
    const a = answer("How many hours were affected by Breakdown this week?", 14, days, now);
    expect(a).toContain("1.3 working hours affected");
    expect(a).toContain("2 hourly entries");
  });
  it("lists causes when no reason is named", () => {
    expect(answer("total hours affected by reasons", 14, days, now)).toContain("By cause");
  });
  it("analyses the week", () => {
    expect(answer("analyse this week", 14, days, now)).toContain("Analysis this week");
  });
});

import { describe, expect, it } from "vitest";
import {
  cleanAsset,
  cleanCompletion,
  cleanPlan,
  cleanSpares,
  cleanTimes,
  consumption,
  dueWork,
  isOverdue,
  minutesBetween,
  minutesInWindow,
  mouldsPerDay,
  nextAssetId,
  nextDue,
  nextYearId,
  perUnit,
  productionDate,
  productionDayBounds,
  reliability,
  statusOnClose,
  statusOnOpen,
  toCsv,
  utilityDays,
  type PlanLike,
} from "./model";

describe("identifiers", () => {
  it("numbers assets through the register and breakdowns / work orders per year", () => {
    expect(nextAssetId([])).toBe("AS-0001");
    expect(nextAssetId(["AS-0007", "AS-0012", "XX-9999"])).toBe("AS-0013");
    expect(nextYearId("BD", "2026-12-10", ["BD-2026-0004", "BD-2025-0100"])).toBe("BD-2026-0005");
    expect(nextYearId("WO", "2027-01-01", ["WO-2026-0300"])).toBe("WO-2027-0001");
  });
});

describe("production day", () => {
  it("starts at 07:00 plant time", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"))).toBe("2026-12-09");
    expect(productionDayBounds("2026-12-10")).toEqual({ start: "2026-12-10T01:30:00.000Z", end: "2026-12-11T01:30:00.000Z" });
  });
});

describe("assets", () => {
  it("checks the register entry", () => {
    const a = cleanAsset({ name: "Induction furnace 1", type: "furnace", location: "Melting shop", criticality: "high" }, ["Melting shop"]);
    expect(a.type).toBe("furnace");
    expect(() => cleanAsset({ name: "X", type: "boat", location: "Melting shop" }, [])).toThrow(/Type/);
    expect(() => cleanAsset({ name: "X", type: "furnace", location: "Moon" }, ["Melting shop"])).toThrow(/Location/);
  });
  it("goes down when a breakdown opens and back to running when the last one closes", () => {
    expect(statusOnOpen("running")).toBe("down");
    expect(statusOnOpen("maintenance")).toBe("down");
    expect(statusOnOpen("retired")).toBe("retired");
    expect(statusOnClose("down", false)).toBe("running");
    expect(statusOnClose("down", true)).toBe("down");
  });
});

describe("breakdowns", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  it("takes plant times and refuses end before start or future times", () => {
    const t = cleanTimes("2026-12-10T08:00", "2026-12-10T09:30", 330, now);
    expect(t).toEqual({ start: "2026-12-10T02:30:00.000Z", end: "2026-12-10T04:00:00.000Z" });
    expect(minutesBetween(t.start, t.end!)).toBe(90);
    expect(() => cleanTimes("2026-12-10T09:00", "2026-12-10T08:00", 330, now)).toThrow(/before the start/);
    expect(() => cleanTimes("2026-12-11T09:00", "", 330, now)).toThrow(/future/);
    expect(() => cleanTimes("2026-12-10T08:00", "", 330, now, true)).toThrow(/End is required/);
  });
  it("clips downtime to a window; an open breakdown runs until now", () => {
    const day = productionDayBounds("2026-12-10");
    // started the day before at 06:00 plant (00:30 UTC), ended 08:00 plant (02:30 UTC) → 60 min inside today
    expect(minutesInWindow("2026-12-10T00:30:00Z", "2026-12-10T02:30:00Z", day.start, day.end, now)).toBe(60);
    // open since 11:00 UTC, now 12:00 UTC
    expect(minutesInWindow("2026-12-10T11:00:00Z", null, day.start, day.end, now)).toBe(60);
    expect(minutesInWindow("2026-12-08T00:00:00Z", "2026-12-08T05:00:00Z", day.start, day.end, now)).toBe(0);
  });
  it("types spares used", () => {
    expect(cleanSpares([{ item: "Bearing 6205", qty: "2" }, { item: "" }, { item: "Grease", qty: "0.5", uom: "kg" }])).toEqual([
      { item: "Bearing 6205", qty: 2, uom: "nos" },
      { item: "Grease", qty: 0.5, uom: "kg" },
    ]);
    expect(() => cleanSpares([{ item: "Belt", qty: "0" }])).toThrow();
  });
});

describe("reliability", () => {
  it("works out MTTR, MTBF and availability over the period", () => {
    const from = "2026-12-01T00:00:00Z";
    const to = "2026-12-11T00:00:00Z"; // 10 days = 14 400 min
    const now = Date.parse("2026-12-20T00:00:00Z");
    const bds = [
      { asset_id: "AS-0001", start_at: "2026-12-02T00:00:00Z", end_at: "2026-12-02T02:00:00Z" }, // 120
      { asset_id: "as-0001", start_at: "2026-12-05T00:00:00Z", end_at: "2026-12-05T01:00:00Z" }, // 60
      { asset_id: "AS-0002", start_at: "2026-11-01T00:00:00Z", end_at: "2026-11-01T01:00:00Z" }, // outside
    ];
    const [a, b] = reliability(["AS-0001", "AS-0002"], bds, from, to, now);
    expect(a).toEqual({ asset_id: "AS-0001", breakdowns: 2, downtime_min: 180, mttr_min: 90, mtbf_hours: 118.5, availability_pct: 98.8 });
    expect(b).toEqual({ asset_id: "AS-0002", breakdowns: 0, downtime_min: 0, mttr_min: null, mtbf_hours: null, availability_pct: 100 });
  });
});

describe("preventive maintenance", () => {
  const base: PlanLike = { id: "p1", asset_id: "AS-0001", interval_kind: "days", interval_value: 30, start_date: "2026-11-15", start_hours: null, last_done_date: null, last_done_hours: null, active: true };
  it("checks a plan", () => {
    expect(cleanPlan({ title: "Lining check", interval_kind: "days", interval_value: "30", checklist: "Check lining\nCheck coil\n\nCheck lining", start_date: "2026-11-15" }).checklist).toEqual(["Check lining", "Check coil"]);
    expect(() => cleanPlan({ title: "x", interval_kind: "weeks", interval_value: 1, checklist: "a" })).toThrow();
    expect(() => cleanPlan({ title: "x", interval_kind: "days", interval_value: 5, checklist: "" , start_date: "2026-11-01"})).toThrow(/checklist/);
  });
  it("works out the next due date or hours", () => {
    expect(nextDue(base)).toEqual({ due_date: "2026-12-15", due_hours: null });
    expect(nextDue({ ...base, last_done_date: "2026-12-01" })).toEqual({ due_date: "2026-12-31", due_hours: null });
    expect(nextDue({ ...base, interval_kind: "hours", interval_value: 500, start_hours: 1000 })).toEqual({ due_date: null, due_hours: 1500 });
  });
  it("makes work orders within the lead time, once, and not for retired assets", () => {
    const hrs = { ...base, id: "p2", interval_kind: "hours" as const, interval_value: 500, start_hours: 1000 };
    const hours = new Map([["AS-0001", 1480]]);
    expect(dueWork([base, hrs], hours, new Set(), "2026-12-12", 3, 24).map((d) => d.plan_id)).toEqual(["p1", "p2"]);
    expect(dueWork([base, hrs], hours, new Set(), "2026-12-11", 3, 10).map((d) => d.plan_id)).toEqual([]);
    expect(dueWork([base], hours, new Set(["p1"]), "2026-12-20", 3, 24)).toEqual([]);
    expect(dueWork([base], hours, new Set(), "2026-12-20", 3, 24, new Set(["AS-0001"]))).toEqual([]);
    expect(dueWork([hrs], new Map(), new Set(), "2026-12-20", 3, 24)).toEqual([]); // no hours reading yet
  });
  it("flags overdue work orders", () => {
    expect(isOverdue({ status: "open", due_date: "2026-12-09", due_hours: null }, "2026-12-10", undefined)).toBe(true);
    expect(isOverdue({ status: "open", due_date: "2026-12-10", due_hours: null }, "2026-12-10", undefined)).toBe(false);
    expect(isOverdue({ status: "done", due_date: "2026-12-01", due_hours: null }, "2026-12-10", undefined)).toBe(false);
    expect(isOverdue({ status: "in_progress", due_date: null, due_hours: 1500 }, "2026-12-10", 1501)).toBe(true);
  });
  it("needs every checklist item ticked or explained", () => {
    const items = [{ item: "A", done: false, note: "" }, { item: "B", done: false, note: "" }];
    expect(cleanCompletion(items, [{ done: true }, { done: false, note: "Part not in stock" }])).toEqual([{ item: "A", done: true, note: "" }, { item: "B", done: false, note: "Part not in stock" }]);
    expect(() => cleanCompletion(items, [{ done: true }])).toThrow(/"B" isn't ticked/);
  });
});

describe("utilities", () => {
  const m1 = { code: "EM-1", kind: "power" as const, multiplier: 10, active: true };
  const m2 = { code: "EM-2", kind: "power" as const, multiplier: 1, active: true };
  const w1 = { code: "WM-1", kind: "water" as const, multiplier: 1, active: true };
  const readings = [
    { meter_code: "EM-1", date: "2026-12-01", reading: 1000, reset: false },
    { meter_code: "EM-1", date: "2026-12-02", reading: 1100, reset: false },
    { meter_code: "EM-1", date: "2026-12-04", reading: 1300, reset: false },
    { meter_code: "EM-1", date: "2026-12-05", reading: 5, reset: true },
    { meter_code: "EM-2", date: "2026-12-01", reading: 50, reset: false },
    { meter_code: "EM-2", date: "2026-12-02", reading: 80, reset: false },
    { meter_code: "WM-1", date: "2026-12-02", reading: 10, reset: false },
  ];
  it("turns cumulative readings into consumption with the multiplier", () => {
    expect(consumption(m1, readings)).toEqual([
      { meter_code: "EM-1", date: "2026-12-02", value: 1000, days: 1 },
      { meter_code: "EM-1", date: "2026-12-04", value: 2000, days: 2 },
      { meter_code: "EM-1", date: "2026-12-05", value: null, days: 1 },
    ]);
  });
  it("sums a kind per day and marks days missing a meter as incomplete", () => {
    expect(utilityDays([m1, m2, w1], readings, ["2026-12-02", "2026-12-04"])).toEqual([
      { date: "2026-12-02", kind: "power", value: 1030, complete: true, meters: 2, missing: [] },
    ]);
    // EM-2 read on 3 and 4 Dec: 4 Dec has EM-2 for one day but EM-1 covers two days, so the day is incomplete.
    const more = [...readings, { meter_code: "EM-2", date: "2026-12-03", reading: 90, reset: false }, { meter_code: "EM-2", date: "2026-12-04", reading: 95, reset: false }];
    expect(utilityDays([m1, m2], more, ["2026-12-04"])).toEqual([{ date: "2026-12-04", kind: "power", value: 5, complete: false, meters: 2, missing: ["EM-1"] }]);
  });
  it("gives per-unit figures only when there are units", () => {
    expect(perUnit(1030, 206)).toBe(5);
    expect(perUnit(1030, 0)).toBeNull();
    expect(perUnit(null, 10)).toBeNull();
    expect(mouldsPerDay([{ date: "2026-12-02", part_no: "PN-1001", moulds: 120 }, { date: "2026-12-02", part_no: "PN-1002", moulds: 86 }]).get("2026-12-02")).toBe(206);
  });
});

describe("CSV", () => {
  it("neutralises formulas", () => {
    expect(toCsv([{ a: "@x" }], [{ key: "a", label: "A" }])).toBe("A\r\n'@x\r\n");
  });
});

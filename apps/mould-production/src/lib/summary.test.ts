import { describe, expect, it } from "vitest";
import { aggregatePartMoulds } from "../../functions/_shared/partmoulds";
import { buildMouldEc2, checkRange, datesInRange, hourKey, isDate, mouldsByDayPart, mouldsByHour } from "../../functions/_shared/summary";

// Made-up data. Plant offset 330 min (UTC+5:30); production day starts 07:00 plant time.
const TZ = 330;
const at = (date: string, hh: number, mm = 0) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh, mm) - TZ * 60000;

describe("dates and ranges", () => {
  it("accepts only real YYYY-MM-DD dates", () => {
    expect(isDate("2026-02-28")).toBe(true);
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-2-3")).toBe(false);
    expect(isDate(null)).toBe(false);
  });
  it("limits the range to 92 days and needs from <= to", () => {
    expect(checkRange("2026-01-01", "2026-04-02")).toBeNull(); // 92 days
    expect(checkRange("2026-01-01", "2026-04-03")).toMatch(/92/);
    expect(checkRange("2026-01-05", "2026-01-04")).toMatch(/before/);
    expect(checkRange("x", "2026-01-04")).toMatch(/YYYY-MM-DD/);
    expect(datesInRange("2026-02-27", "2026-03-02")).toEqual(["2026-02-27", "2026-02-28", "2026-03-01", "2026-03-02"]);
  });
});

describe("mouldsByDayPart", () => {
  const rows = [
    { date: "2026-03-01", slot: 0, moulds: 7, part_no: "A | B" }, // equal split: A 4, B 3
    { date: "2026-03-01", slot: 1, moulds: 10, part_no: "A | B", part_split: "[2,8]" }, // recorded split wins
    { date: "2026-03-01", slot: 2, moulds: 5, part_no: "C" },
    { date: "2026-03-02", slot: 0, moulds: 9, part_no: "A | B", part_split: "[1,1]" }, // bad split -> equal (5, 4)
    { date: "2026-03-02", slot: 1, moulds: 0, part_no: "C" },
  ];
  it("splits per day and part like aggregatePartMoulds", () => {
    expect(mouldsByDayPart(rows)).toEqual([
      { date: "2026-03-01", part_no: "A", moulds: 6 },
      { date: "2026-03-01", part_no: "B", moulds: 11 },
      { date: "2026-03-01", part_no: "C", moulds: 5 },
      { date: "2026-03-02", part_no: "A", moulds: 5 },
      { date: "2026-03-02", part_no: "B", moulds: 4 },
    ]);
  });
  it("adds up to the same part totals", () => {
    const sum = new Map<string, number>();
    for (const r of mouldsByDayPart(rows)) sum.set(r.part_no, (sum.get(r.part_no) ?? 0) + r.moulds);
    for (const a of aggregatePartMoulds(rows)) expect(sum.get(a.part_no) ?? 0).toBe(a.total_moulds);
  });
});

describe("mouldsByHour", () => {
  it("returns 24 slots with labels", () => {
    const h = mouldsByHour([{ slot: 0, moulds: 12 }, { slot: 23, moulds: 3 }, { slot: 0, moulds: 1 }]);
    expect(h).toHaveLength(24);
    expect(h[0]).toEqual({ slot: 0, label: "07:00–08:00", moulds: 13 });
    expect(h[23]).toEqual({ slot: 23, label: "06:00–07:00", moulds: 3 });
    expect(hourKey(17)).toBe("00:00");
  });
});

describe("buildMouldEc2", () => {
  const base = { tz: TZ, target: 10, lunch: [5], goLiveMs: 0, weekOff: false };
  // 12:30 plant time on 10 Mar: slots 0-4 (07:00-12:00) are closed; 5 (lunch) is still open.
  const now = at("2026-03-10", 12, 30);
  const rows = [
    { date: "2026-03-10", slot: 0, moulds: 12, part_no: "A", stop_min: 0 },
    { date: "2026-03-10", slot: 1, moulds: 8, part_no: "A | B", stop_min: 20 },
    { date: "2026-03-10", slot: 3, moulds: 10, part_no: "B", stop_min: 0 },
    { date: "2026-03-09", slot: 3, moulds: 99, part_no: "Z" }, // other day, ignored
  ];
  it("builds facts in production-day order", () => {
    const r = buildMouldEc2({ ...base, nowMs: now, rows });
    expect(r.asOf).toBe(new Date(now).toISOString());
    expect(r.facts.date).toBe("2026-03-10");
    expect(r.facts.moulds_today).toBe(30);
    expect(r.facts.moulds_by_hour).toEqual([
      { key: "07:00", value: 12 }, { key: "08:00", value: 8 }, { key: "09:00", value: 0 }, { key: "10:00", value: 10 }, { key: "11:00", value: 0 },
    ]);
    expect(r.facts.moulds_by_part).toEqual([{ key: "A", value: 16 }, { key: "B", value: 14 }]);
  });
  it("scores moulds, hours and stoppage and raises alerts", () => {
    const r = buildMouldEc2({ ...base, nowMs: now, rows });
    const [m, h, s] = r.kpis;
    expect(m).toMatchObject({ label: "Moulds today", value: 30, target: 50, tone: "bad" });
    expect(h).toMatchObject({ value: 3, target: 5, tone: "warn" });
    expect(s).toMatchObject({ value: 20, unit: "min", tone: "warn" });
    expect(r.alerts).toEqual([
      { text: "2 hours not entered today: 09:00, 11:00", level: "warn" },
      { text: "1 hour below the target of 10 moulds: 08:00", level: "warn" },
    ]);
  });
  it("uses the previous production date before 07:00 and treats a week off as nothing due", () => {
    const early = at("2026-03-11", 6, 10);
    const r = buildMouldEc2({ ...base, nowMs: early, weekOff: true, rows: [] });
    expect(r.facts.date).toBe("2026-03-10");
    expect(r.kpis[0].tone).toBe("neutral");
    expect(r.kpis[1]).toMatchObject({ value: 0, target: 0, tone: "neutral" });
    expect(r.alerts).toEqual([]);
    expect(r.facts.moulds_by_hour).toHaveLength(23);
  });
  it("ignores hours that closed before go-live", () => {
    const r = buildMouldEc2({ ...base, nowMs: now, goLiveMs: at("2026-03-10", 11, 0), rows: [] });
    expect(r.kpis[1]).toMatchObject({ value: 0, target: 1 }); // only 11:00-12:00
  });
});

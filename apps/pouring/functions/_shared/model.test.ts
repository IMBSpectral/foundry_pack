import { describe, expect, it } from "vitest";
import {
  addDays,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanLayout,
  cleanPour,
  dayConfig,
  estimatePieces,
  heatKey,
  isoToLocal,
  localToIso,
  nextPourId,
  pairGroupId,
  pairTotals,
  partTotals,
  productionDate,
  productionDayBounds,
  reconcile,
  toCsv,
  totalEstimate,
} from "./model";

const PAIR = [{ part_no: "PN-1", cavities: 2 }, { part_no: "PN-2", cavities: 1 }];

describe("estimated pieces", () => {
  it("is moulds poured × cavities for each part of a pair pattern", () => {
    const lines = estimatePieces(100, PAIR);
    expect(lines).toEqual([
      { part_no: "PN-1", cavities: 2, estimated_pieces: 200 },
      { part_no: "PN-2", cavities: 1, estimated_pieces: 100 },
    ]);
    expect(totalEstimate(lines)).toBe(300);
    expect(pairGroupId("PT-101", PAIR)).toBe("PG-PT-101");
    expect(pairGroupId("PT-102", PAIR.slice(0, 1))).toBeNull();
  });
  it("is zero for no moulds and ignores fractions", () => {
    expect(estimatePieces(0, PAIR).map((l) => l.estimated_pieces)).toEqual([0, 0]);
    expect(estimatePieces(2.9, PAIR)[0].estimated_pieces).toBe(4);
  });
});

describe("totals by part and pair", () => {
  const rows = [
    { pattern_code: "PT-101", pair_group_id: "PG-PT-101", moulds_poured: 100, lines: estimatePieces(100, PAIR) },
    { pattern_code: "PT-102", pair_group_id: null, moulds_poured: 30, lines: estimatePieces(30, [{ part_no: "pn-1", cavities: 4 }]) },
  ];
  it("counts a pair pattern's moulds against each part and never adds part numbers", () => {
    expect(partTotals(rows)).toEqual([
      { part_no: "PN-1", moulds_poured: 130, estimated_pieces: 320 },
      { part_no: "PN-2", moulds_poured: 100, estimated_pieces: 100 },
    ]);
  });
  it("totals pair groups only", () => {
    expect(pairTotals(rows)).toEqual([{ key: "PG-PT-101", value: 100, pieces: 300 }]);
  });
});

describe("production day", () => {
  // India (UTC+5:30), day starts 07:00.
  it("puts 06:59 in the previous day and 07:00 in the new day", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09"); // 06:59 IST
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10"); // 07:00 IST
    expect(productionDate(Date.parse("2026-12-10T18:29:00Z"), 330, 7)).toBe("2026-12-10"); // 23:59 IST
    expect(productionDate(Date.parse("2026-12-10T19:00:00Z"), 330, 7)).toBe("2026-12-10"); // 00:30 IST on the 11th
  });
  it("handles a midnight start and other zones", () => {
    expect(productionDate(Date.parse("2026-12-10T00:00:00Z"), 0, 0)).toBe("2026-12-10");
    expect(productionDate(Date.parse("2026-12-10T04:00:00Z"), -300, 6)).toBe("2026-12-09"); // 23:00 the day before in UTC-5
  });
  it("gives the day's bounds", () => {
    expect(productionDayBounds("2026-12-10", 330, 7)).toEqual({ start: "2026-12-10T01:30:00.000Z", end: "2026-12-11T01:30:00.000Z" });
  });
  it("reads settings with safe defaults", () => {
    expect(dayConfig({})).toEqual({ startHour: 7, tz: 330 });
    expect(dayConfig({ day_start_hour: "6", tz: "0" })).toEqual({ startHour: 6, tz: 0 });
    expect(dayConfig({ day_start_hour: "25", tz: "x" })).toEqual({ startHour: 7, tz: 330 });
  });
  it("converts plant local time both ways", () => {
    expect(localToIso("2026-12-10T07:00", 330)).toBe("2026-12-10T01:30:00.000Z");
    expect(isoToLocal("2026-12-10T01:30:00.000Z", 330)).toBe("2026-12-10T07:00");
    expect(localToIso("2026-12-10T25:00", 330)).toBeNull();
    expect(localToIso("2026-02-30T10:00", 330)).toBeNull();
  });
  it("checks and moves dates", () => {
    expect(cleanDate("2026-12-10")).toBe("2026-12-10");
    expect(() => cleanDate("2026-13-01")).toThrow(/date/);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("pour input", () => {
  const ok = { moulds_poured: "40", start: "2026-12-10T08:00", end: "2026-12-10T08:20", temp_c: "1420" };
  it("accepts a normal pour and converts times", () => {
    const p = cleanPour(ok, { tz: 330, ladles: ["L-1"] });
    expect(p.moulds_poured).toBe(40);
    expect(p.moulds_scrapped).toBe(0);
    expect(p.temp_c).toBe(1420);
    expect(p.start_at).toBe("2026-12-10T02:30:00.000Z");
    expect(p.metal_kg).toBeNull();
  });
  it("refuses bad moulds, temperatures, times and ladles", () => {
    expect(() => cleanPour({ ...ok, moulds_poured: "0" })).toThrow(/1 to 2000/);
    expect(() => cleanPour({ ...ok, moulds_poured: "2001" })).toThrow(/1 to 2000/);
    expect(() => cleanPour({ ...ok, moulds_poured: "1.5" })).toThrow(/whole/);
    expect(() => cleanPour({ ...ok, moulds_poured: "" })).toThrow(/required/);
    expect(() => cleanPour({ ...ok, temp_c: "900" })).toThrow(/1000 to 1800/);
    expect(() => cleanPour({ ...ok, temp_c: "1900" })).toThrow(/1000 to 1800/);
    expect(() => cleanPour({ ...ok, end: "2026-12-10T07:59" })).toThrow(/end time/);
    expect(() => cleanPour({ ...ok, start: "soon" })).toThrow(/Start time/);
    expect(() => cleanPour({ ...ok, ladle: "L-9" }, { ladles: ["L-1"] })).toThrow(/Ladle/);
    expect(cleanPour({ ...ok, temp_c: "" }).temp_c).toBeNull();
  });
  it("checks whole numbers and codes", () => {
    expect(cleanInt("5", "X", 1, 10)).toBe(5);
    expect(cleanInt("", "X", 1, 10, true)).toBeNull();
    expect(() => cleanInt("abc", "X", 1, 10)).toThrow(/whole/);
    expect(cleanCode(" H-0012 ", "Heat number")).toBe("H-0012");
    expect(() => cleanCode("H#1", "Heat number")).toThrow(/letters/);
    expect(heatKey("2026-12-10", "h-12")).toBe("2026-12-10|H-12");
  });
  it("checks a typed layout", () => {
    expect(cleanLayout([{ part_no: "PN-1", cavities: 2 }, { part_no: "", cavities: 1 }])).toEqual([{ part_no: "PN-1", cavities: 2 }]);
    expect(() => cleanLayout([{ part_no: "PN-1", cavities: 0 }])).toThrow(/1 to 200/);
    expect(() => cleanLayout([{ part_no: "PN-1", cavities: 1 }, { part_no: "pn-1", cavities: 1 }])).toThrow(/twice/);
  });
});

describe("pour record id", () => {
  it("numbers pours per production date", () => {
    expect(nextPourId("2026-12-10", [])).toBe("PR-20261210-001");
    expect(nextPourId("2026-12-10", ["PR-20261210-001", "PR-20261210-007", "PR-20261209-050"])).toBe("PR-20261210-008");
  });
});

describe("reconciliation", () => {
  it("balances allocated against poured and scrapped", () => {
    const r = reconcile(
      [{ pattern_code: "PT-101", moulds: 50 }, { pattern_code: "PT-102", moulds: 20 }],
      [
        { pattern_code: "PT-101", moulds_poured: 48, moulds_scrapped: 2, metal_kg: 900 },
        { pattern_code: "pt-102", moulds_poured: 20, moulds_scrapped: 0, metal_kg: 300 },
      ],
      1300,
    );
    expect(r).toMatchObject({ allocated: 70, poured: 68, scrapped: 2, unaccounted: 0, metal_used_kg: 1200, tapped_kg: 1300, metal_left_kg: 100, balanced: true });
  });
  it("flags moulds not accounted for and metal over the tapped weight", () => {
    const r = reconcile([{ pattern_code: "PT-101", moulds: 50 }], [{ pattern_code: "PT-101", moulds_poured: 40, moulds_scrapped: 0, metal_kg: 1500 }], 1300);
    expect(r.unaccounted).toBe(10);
    expect(r.balanced).toBe(false);
    expect(r.issues.join(" ")).toMatch(/10 allocated/);
    expect(r.issues.join(" ")).toMatch(/200 kg more/);
  });
  it("leaves metal unknown when no weights are given, and needs something poured", () => {
    expect(reconcile([], [{ pattern_code: "PT-1", moulds_poured: 5, moulds_scrapped: 0, metal_kg: null }], null)).toMatchObject({ metal_used_kg: null, metal_left_kg: null, balanced: true });
    expect(reconcile([], [], null).balanced).toBe(false);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and formula-like text", () => {
    const csv = toCsv([{ a: 'x,"y"', b: "=1+1", c: -5 }], [{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }]);
    expect(csv).toBe('A,B,C\r\n"x,""y""",\'=1+1,-5\r\n');
  });
});

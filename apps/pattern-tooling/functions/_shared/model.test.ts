import { describe, expect, it } from "vitest";
import { approvalGaps, cleanCode, cleanLayout, cleanPatternData, lifeTone, lifeUsed, pairGroupId, parseList, piecesPerMould, totalCavities } from "./model";

describe("cleanCode", () => {
  it("accepts normal codes and refuses odd characters", () => {
    expect(cleanCode("  PT-101 ")).toBe("PT-101");
    expect(() => cleanCode("")).toThrow(/required/);
    expect(() => cleanCode("PT#1")).toThrow(/letters/);
  });
});

describe("cleanLayout", () => {
  it("drops empty lines and keeps cavities", () => {
    expect(cleanLayout([{ part_no: "PN-1", cavities: 4 }, { part_no: " ", cavities: 1 }])).toEqual([{ part_no: "PN-1", cavities: 4 }]);
  });
  it("refuses bad cavity counts", () => {
    expect(() => cleanLayout([{ part_no: "PN-1", cavities: 0 }])).toThrow(/1 to 200/);
    expect(() => cleanLayout([{ part_no: "PN-1", cavities: 2.5 }])).toThrow(/1 to 200/);
  });
  it("refuses the same part twice, ignoring case", () => {
    expect(() => cleanLayout([{ part_no: "pn-1", cavities: 1 }, { part_no: "PN-1", cavities: 2 }])).toThrow(/twice/);
  });
});

describe("cleanPatternData", () => {
  it("needs a description and checks life", () => {
    expect(() => cleanPatternData({})).toThrow(/Description/);
    expect(() => cleanPatternData({ description: "x", life_limit: -5 })).toThrow(/Life/);
    expect(() => cleanPatternData({ description: "x", warn_pct: 5 })).toThrow(/Warn/);
    const d = cleanPatternData({ description: "Housing", life_limit: "", layout: [{ part_no: "A", cavities: 2 }] });
    expect(d.life_limit).toBeNull();
    expect(d.warn_pct).toBe(80);
    expect(d.pattern_type).toBe("Match plate");
  });
});

describe("approval and layout figures", () => {
  const layout = [{ part_no: "A", cavities: 2 }, { part_no: "B", cavities: 3 }];
  it("lists what is missing before approval", () => {
    expect(approvalGaps(cleanPatternData({ description: "x" }))).toHaveLength(2);
    expect(approvalGaps(cleanPatternData({ description: "x", flask_size: "800x600", layout }))).toEqual([]);
  });
  it("counts pieces per mould and pair groups", () => {
    expect(piecesPerMould(layout)).toEqual({ A: 2, B: 3 });
    expect(totalCavities(layout)).toBe(5);
    expect(pairGroupId("PT-1", layout)).toBe("PG-PT-1");
    expect(pairGroupId("PT-1", layout.slice(0, 1))).toBeNull();
  });
});

describe("pattern life", () => {
  it("works out the share used and the warning level", () => {
    expect(lifeUsed(500, null)).toBeNull();
    expect(lifeUsed(250, 1000)).toBe(25);
    expect(lifeTone(500, 1000, 80)).toBe("good");
    expect(lifeTone(800, 1000, 80)).toBe("warn");
    expect(lifeTone(1000, 1000, 80)).toBe("bad");
    expect(lifeTone(10, null, 80)).toBeNull();
  });
});

describe("parseList", () => {
  it("splits, trims and de-duplicates", () => {
    expect(parseList(" Store A, Rack 2 ,Store A,, ")).toEqual(["Store A", "Rack 2"]);
    expect(parseList(undefined)).toEqual([]);
  });
});

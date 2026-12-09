import { describe, expect, it } from "vitest";
import {
  carbonEquivalent,
  checkChemistry,
  checkMech,
  cleanChemistry,
  cleanMech,
  cleanRange,
  decisionError,
  heatKey,
  isoToLocal,
  latestSample,
  localToIso,
  nextTestId,
  parseElements,
  productionDate,
  specOf,
  toCsv,
  trendStats,
} from "./model";

const ELS = ["C", "Si", "Mn", "P", "S", "Mg"];
const SG = specOf({ C: { min: 3.4, max: 3.8 }, Si: { min: 2.2, max: 2.8 }, Mg: { min: 0.03, max: null }, S: { min: null, max: 0.02 } });

describe("test IDs and heats", () => {
  it("numbers tests per production date", () => {
    expect(nextTestId("2026-12-10", [])).toBe("LT-20261210-001");
    expect(nextTestId("2026-12-10", ["LT-20261210-004", "LT-20261209-099"])).toBe("LT-20261210-005");
  });
  it("keys a heat by date and number, case-insensitively", () => {
    expect(heatKey("2026-12-10", " h-4001 ")).toBe("2026-12-10|H-4001");
  });
});

describe("production date and plant time", () => {
  it("starts the day at 07:00 plant time", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"))).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"))).toBe("2026-12-10");
  });
  it("converts plant time both ways", () => {
    const iso = localToIso("2026-12-10T08:15", 330)!;
    expect(iso).toBe("2026-12-10T02:45:00.000Z");
    expect(isoToLocal(iso, 330)).toBe("2026-12-10T08:15");
    expect(localToIso("2026-12-10T25:00")).toBeNull();
  });
  it("limits ranges", () => {
    expect(() => cleanRange("2025-01-01", "2026-12-10", "2026-12-10")).toThrow(/at most/);
  });
});

describe("chemistry", () => {
  it("reads the element list from settings", () => {
    expect(parseElements("C, Si, mn, Si, Xyz, Mg")).toEqual(["C", "Si", "Mg"]);
  });
  it("keeps entered elements, refuses unknown ones and bad numbers", () => {
    expect(cleanChemistry({ C: "3.61", Si: "", Mn: 0.35 }, ELS)).toEqual({ C: 3.61, Mn: 0.35 });
    expect(() => cleanChemistry({ Zn: 1 }, ELS)).toThrow(/Zn/);
    expect(() => cleanChemistry({ C: 120 }, ELS)).toThrow(/0 to 100/);
  });
  it("works out carbon equivalent", () => {
    expect(carbonEquivalent({ C: 3.6, Si: 2.4, P: 0.03 })).toBe(4.41);
    expect(carbonEquivalent({ C: 0.2, Mn: 1.2, Cr: 0.5, Ni: 0.3 }, "steel")).toBe(0.52);
    expect(carbonEquivalent({ Si: 2 })).toBeNull();
  });
  it("highlights elements out of the grade's range", () => {
    const r = checkChemistry({ C: 3.9, Si: 2.5, S: 0.03, Mn: 0.3 }, SG, ELS);
    const st = Object.fromEntries(r.rows.map((x) => [x.el, x.state]));
    expect(st).toEqual({ C: "high", Si: "ok", Mn: "no_limit", S: "high", Mg: "missing" });
    expect(r.out).toBe(2);
    expect(r.missing).toBe(1);
    expect(checkChemistry({ C: 3.3 }, SG).rows.find((x) => x.el === "C")?.state).toBe("low");
  });
  it("has no limits without a grade spec", () => {
    const r = checkChemistry({ C: 9 }, null);
    expect(r.out).toBe(0);
    expect(r.hasSpec).toBe(false);
  });
});

describe("mechanical tests", () => {
  it("needs at least one result, and yield no higher than tensile", () => {
    expect(() => cleanMech({})).toThrow(/at least one/);
    expect(() => cleanMech({ tensile_mpa: 400, yield_mpa: 450 })).toThrow(/Yield/);
  });
  it("checks against the grade's mechanical spec", () => {
    const r = checkMech({ tensile_mpa: 480, yield_mpa: 330, elongation_pct: 8, hardness: 260 }, { tensile_min: 500, yield_min: 320, elongation_min: 7, hardness_min: 170, hardness_max: 230 });
    expect(r.rows.map((x) => x.state)).toEqual(["low", "ok", "ok", "high"]);
    expect(r.out).toBe(2);
  });
});

describe("heat decision", () => {
  const me = { uid: "u1", canApprove: false, fourEyes: true };
  const mgr = { uid: "u2", canApprove: true, fourEyes: true };
  const pending = { status: "pending" as const, samples: 1, outOfSpec: 0 };
  it("needs a sample first", () => {
    expect(decisionError({ ...pending, samples: 0 }, "approved", me, "")).toMatch(/sample/);
  });
  it("approves a heat in spec without a reason, but not one out of spec", () => {
    expect(decisionError(pending, "approved", me, "")).toBeNull();
    expect(decisionError({ ...pending, outOfSpec: 2 }, "approved", me, "")).toMatch(/2 element/);
    expect(decisionError({ ...pending, outOfSpec: 2 }, "approved", me, "Customer deviation D-12")).toBeNull();
  });
  it("needs a reason to hold, and a manager to reject", () => {
    expect(decisionError(pending, "held", me, "")).toMatch(/why/);
    expect(decisionError(pending, "held", me, "Awaiting retest")).toBeNull();
    expect(decisionError(pending, "rejected", me, "C too high")).toMatch(/manager/);
    expect(decisionError(pending, "rejected", mgr, "C too high")).toBeNull();
  });
  it("lets only another manager release a held heat (four-eyes)", () => {
    const held = { status: "held" as const, held_by_uid: "u2", samples: 2, outOfSpec: 0 };
    expect(decisionError(held, "approved", me, "")).toMatch(/manager/);
    expect(decisionError(held, "approved", mgr, "")).toMatch(/Four-eyes/);
    expect(decisionError(held, "approved", { ...mgr, uid: "u3" }, "")).toBeNull();
    expect(decisionError(held, "approved", { ...mgr, fourEyes: false }, "")).toBeNull();
  });
  it("changes a final decision only by a manager with a reason", () => {
    const appr = { status: "approved" as const, samples: 1, outOfSpec: 0 };
    expect(decisionError(appr, "held", me, "Recheck")).toMatch(/manager/);
    expect(decisionError(appr, "held", mgr, "Recheck")).toBeNull();
    expect(decisionError(appr, "approved", mgr, "")).toMatch(/already/);
  });
});

describe("latest sample and trends", () => {
  it("takes the latest sample by test time", () => {
    const s = [
      { test_id: "LT-20261210-002", tested_at: "2026-12-10T03:00:00Z", chemistry: { C: 3.5 } },
      { test_id: "LT-20261210-001", tested_at: "2026-12-10T04:00:00Z", chemistry: { C: 3.6 } },
    ];
    expect(latestSample(s)?.test_id).toBe("LT-20261210-001");
    expect(latestSample([])).toBeNull();
  });
  it("summarises each element and counts heats out of spec", () => {
    const pts = [
      { date: "2026-12-08", heat_no: "H-4001", chemistry: { C: 3.5, Si: 2.5 } },
      { date: "2026-12-09", heat_no: "H-4002", chemistry: { C: 3.7, Si: 2.9 } },
      { date: "2026-12-10", heat_no: "H-4003", chemistry: { C: 3.9 } },
    ];
    const t = trendStats(pts, SG, ["C", "Si"]);
    const c = t.find((r) => r.el === "C")!;
    expect(c).toMatchObject({ n: 3, min: 3.5, max: 3.9, avg: 3.7, sd: 0.2, out: 1 });
    expect(t.find((r) => r.el === "Si")).toMatchObject({ n: 2, out: 1 });
    expect(t.find((r) => r.el === "Mg")).toMatchObject({ n: 0, out: 0, spec_min: 0.03 });
  });
});

describe("CSV", () => {
  it("quotes formulas", () => {
    expect(toCsv([{ a: "-x" }], [{ key: "a", label: "A" }])).toBe("A\r\n'-x\r\n");
  });
});

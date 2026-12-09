import { describe, expect, it } from "vitest";
import {
  cleanCounts,
  cleanDefectCodes,
  cleanDefects,
  cleanDisposition,
  cleanNdt,
  countedAccepted,
  countedRejected,
  DEFAULT_DEFECTS,
  defectCodesOf,
  fgStagesOf,
  inspectedAt,
  latestStage,
  nextInspectionId,
  outputsOf,
  pareto,
  pendingStages,
  piecesAvailable,
  productionDate,
  rejectionByDefect,
  rejectionByPart,
  releaseBlock,
  routeStages,
  stageFor,
  stageInput,
  suggestDisposition,
  takenByInspection,
  toCsv,
  type InspLike,
} from "./model";

describe("counts", () => {
  it("needs accepted + rejected + rework = pieces inspected", () => {
    expect(cleanCounts({ pieces_inspected: "10", accepted: "7", rejected: "2", rework: "1" })).toEqual({ pieces_inspected: 10, accepted: 7, rejected: 2, rework: 1 });
    expect(cleanCounts({ pieces_inspected: 5, accepted: 5 })).toEqual({ pieces_inspected: 5, accepted: 5, rejected: 0, rework: 0 });
    expect(() => cleanCounts({ pieces_inspected: 10, accepted: 7, rejected: 2, rework: 0 })).toThrow(/must match/);
    expect(() => cleanCounts({ pieces_inspected: 0, accepted: 0 })).toThrow(/from 1/);
    expect(() => cleanCounts({ pieces_inspected: 3, accepted: -1, rejected: 4 })).toThrow(/from 0/);
  });
});

describe("disposition", () => {
  const all = { pieces_inspected: 10, accepted: 10, rejected: 0, rework: 0 };
  const mixed = { pieces_inspected: 10, accepted: 6, rejected: 3, rework: 1 };
  const none = { pieces_inspected: 10, accepted: 0, rejected: 10, rework: 0 };
  it("suggests from the counts", () => {
    expect(suggestDisposition(all)).toBe("accepted");
    expect(suggestDisposition(mixed)).toBe("partial");
    expect(suggestDisposition(none)).toBe("rejected");
    expect(suggestDisposition({ pieces_inspected: 4, accepted: 0, rejected: 0, rework: 4 })).toBe("partial");
  });
  it("must fit the counts; hold fits anything", () => {
    expect(cleanDisposition("accepted", all)).toBe("accepted");
    expect(() => cleanDisposition("accepted", mixed)).toThrow(/every/);
    expect(() => cleanDisposition("rejected", mixed)).toThrow(/no piece/);
    expect(() => cleanDisposition("partial", all)).toThrow(/some/);
    expect(cleanDisposition("hold", mixed)).toBe("hold");
    expect(() => cleanDisposition("maybe", all)).toThrow(/one of/);
  });
  it("counts accepted pieces only for released accepted or partial lots", () => {
    expect(countedAccepted({ status: "released", disposition: "partial", accepted: 6 })).toBe(6);
    expect(countedAccepted({ status: "open", disposition: "accepted", accepted: 10 })).toBe(0);
    expect(countedAccepted({ status: "released", disposition: "hold", accepted: 6 })).toBe(0);
    expect(countedRejected({ status: "released", disposition: "rejected", rejected: 10 })).toBe(10);
    expect(countedRejected({ status: "released", disposition: "hold", rejected: 3 })).toBe(0);
    expect(countedRejected({ status: "open", disposition: "rejected", rejected: 10 })).toBe(0);
  });
});

describe("defects and NDT", () => {
  it("takes known codes only, once each, count up to pieces inspected", () => {
    expect(cleanDefects([{ code: "bh", count: "2" }, { code: "", count: 1 }], DEFAULT_DEFECTS, 10)).toEqual([{ code: "BH", count: 2 }]);
    expect(() => cleanDefects([{ code: "ZZ", count: 1 }], DEFAULT_DEFECTS, 10)).toThrow(/isn't a defect code/);
    expect(() => cleanDefects([{ code: "BH", count: 1 }, { code: "BH", count: 2 }], DEFAULT_DEFECTS, 10)).toThrow(/twice/);
    expect(() => cleanDefects([{ code: "BH", count: 11 }], DEFAULT_DEFECTS, 10)).toThrow(/from 1 to 10/);
    expect(cleanDefects([{ code: "OLD", count: 1 }], DEFAULT_DEFECTS, 10, ["OLD"])).toEqual([{ code: "OLD", count: 1 }]);
  });
  it("checks the defect code table", () => {
    expect(cleanDefectCodes(JSON.stringify(DEFAULT_DEFECTS))).toHaveLength(DEFAULT_DEFECTS.length);
    expect(() => cleanDefectCodes([{ code: "A", description: "" }])).toThrow(/description/);
    expect(() => cleanDefectCodes([{ code: "A", description: "x" }, { code: "a", description: "y" }])).toThrow(/twice/);
    expect(defectCodesOf({ defect_codes: "nope" })).toEqual(DEFAULT_DEFECTS);
  });
  it("checks NDT tests", () => {
    expect(cleanNdt([{ method: "UT", result: "pass", report_no: "UT-77", value: "" }, { method: "", result: "" }])).toEqual([{ method: "UT", result: "pass", value: "", report_no: "UT-77" }]);
    expect(() => cleanNdt([{ method: "XRAY", result: "pass" }])).toThrow(/one of/);
    expect(() => cleanNdt([{ method: "MPI", result: "ok" }])).toThrow(/passed/);
  });
});

describe("pieces available to inspect", () => {
  const fettling = [{ lot_id: "CL-1", cleaned_pieces: 95 }, { lot_id: "CL-2", cleaned_pieces: 50 }];
  const batches = [
    { status: "done", lots: [{ lot_id: "cl-1", pieces: 60 }] },
    { status: "loaded", lots: [{ lot_id: "CL-1", pieces: 35 }] },
    { status: "failed", lots: [{ lot_id: "CL-1", pieces: 10 }] },
  ];
  it("reads each stage's output; an unconnected app is unknown (null), not 0", () => {
    expect(outputsOf("CL-1", 100, fettling, batches, [])).toEqual({ recovered: 100, cleaned: 95, treated: 60, machined: 0 });
    expect(outputsOf("CL-1", 100, null, null, null)).toEqual({ recovered: 100, cleaned: null, treated: null, machined: null });
  });
  it("finds the latest stage reached and the matching inspection stage", () => {
    const o = outputsOf("CL-1", 100, fettling, batches, []);
    expect(latestStage(o)).toBe("treatment");
    expect(stageFor(latestStage(o))).toBe("after_treatment");
    expect(stageInput("final", o)).toEqual({ pieces: 60, from: "treatment" });
    expect(stageInput("after_fettling", o)).toEqual({ pieces: 95, from: "fettling" });
    expect(stageInput("after_machining", outputsOf("CL-1", 100, null, null, null))).toEqual({ pieces: null, from: "machining" });
    expect(latestStage({ recovered: null, cleaned: null, treated: null, machined: null })).toBeNull();
    expect(stageInput("final", { recovered: 100, cleaned: null, treated: null, machined: null })).toEqual({ pieces: 100, from: "recovery" });
  });
  const rows: InspLike[] = [
    { inspection_id: "IL-1", lot_key: "CL-1", stage: "after_treatment", pieces_inspected: 30, rework: 5 },
    { inspection_id: "IL-2", lot_key: "CL-1", stage: "after_treatment", pieces_inspected: 20, rework: 0 },
    { inspection_id: "IL-3", lot_key: "CL-1", stage: "after_fettling", pieces_inspected: 95, rework: 0 },
  ];
  it("subtracts pieces already inspected at the same stage; rework comes back", () => {
    expect(inspectedAt(rows, "CL-1", "after_treatment")).toBe(45);
    expect(inspectedAt(rows, "CL-1", "after_treatment", "IL-2")).toBe(25);
    expect(piecesAvailable(60, 45)).toBe(15);
    expect(piecesAvailable(40, 45)).toBe(0);
    expect(piecesAvailable(null, 45)).toBeNull();
  });
  it("knows which route stages are still pending", () => {
    expect(routeStages(["Moulding", "Fettling", "Heat treatment", "Machining", "Inspection"])).toEqual(["fettling", "treatment", "machining"]);
    expect(pendingStages(["Fettling", "Heat treatment", "Machining"], { recovered: 100, cleaned: 95, treated: 0, machined: null })).toEqual(["treatment"]);
    expect(pendingStages(undefined, { recovered: 1, cleaned: 0, treated: 0, machined: 0 })).toEqual([]);
  });
  it("reads Product & Engineering's route steps ({op, outsourced, note})", () => {
    const route = ["moulding", "pouring", "shot_blasting", "heat_treatment", "machining", "final_inspection"].map((op) => ({ op, outsourced: false, note: "" }));
    expect(routeStages(route)).toEqual(["fettling", "treatment", "machining"]);
    expect(pendingStages(route, { recovered: 100, cleaned: 95, treated: 0, machined: 0 })).toEqual(["treatment", "machining"]);
  });
});

describe("release", () => {
  const i = { status: "open", created_by: "u1", updated_by_uid: "u2" };
  it("enforces four-eyes when it is on", () => {
    expect(releaseBlock(i, "u1", true)).toMatch(/Four-eyes/);
    expect(releaseBlock(i, "u2", true)).toMatch(/Four-eyes/);
    expect(releaseBlock(i, "u3", true)).toBeNull();
    expect(releaseBlock(i, "u1", false)).toBeNull();
    expect(releaseBlock({ ...i, status: "released" }, "u3", true)).toMatch(/already/);
  });
  it("reads the FG stages setting", () => {
    expect(fgStagesOf({})).toEqual(["final"]);
    expect(fgStagesOf({ fg_stages: "final, after_machining, bogus" })).toEqual(["final", "after_machining"]);
  });
  it("adds up pieces taken into FG per inspection lot", () => {
    const m = takenByInspection([{ inspection_id: "IL-20261210-001", pieces: 5 }, { inspection_id: "il-20261210-001", pieces: 3 }, { inspection_id: "", pieces: 9 }]);
    expect(m.get("IL-20261210-001")).toBe(8);
    expect(m.size).toBe(1);
  });
  it("counts an FG lot's received pieces as taken, also once some (or all) are dispatched", () => {
    const m = takenByInspection([
      { inspection_id: "IL-1", pieces: 35, received: 60 },
      { inspection_id: "IL-1", pieces: 0, received: 5 },
    ]);
    expect(m.get("IL-1")).toBe(65);
  });
});

describe("analytics", () => {
  const rows = [
    { part_no: "PN-1001", pieces_inspected: 100, accepted: 90, rejected: 8, rework: 2, defects: [{ code: "BH", count: 5 }, { code: "SH", count: 3 }] },
    { part_no: "pn-1001", pieces_inspected: 50, accepted: 48, rejected: 2, rework: 0, defects: [{ code: "BH", count: 2 }] },
    { part_no: "PN-1002", pieces_inspected: 50, accepted: 40, rejected: 10, rework: 0, defects: [{ code: "CR", count: 10 }] },
  ];
  it("builds a defect Pareto with cumulative share", () => {
    expect(pareto(rows)).toEqual([
      { code: "CR", count: 10, pct: 50, cum_pct: 50 },
      { code: "BH", count: 7, pct: 35, cum_pct: 85 },
      { code: "SH", count: 3, pct: 15, cum_pct: 100 },
    ]);
  });
  it("gives rejection % by part (grouped, never added) and by defect", () => {
    expect(rejectionByPart(rows)).toEqual([
      { part_no: "PN-1002", inspected: 50, accepted: 40, rejected: 10, rework: 0, rejection_pct: 20, rework_pct: 0 },
      { part_no: "PN-1001", inspected: 150, accepted: 138, rejected: 10, rework: 2, rejection_pct: 6.7, rework_pct: 1.3 },
    ]);
    expect(rejectionByDefect(rows)[0]).toEqual({ code: "CR", count: 10, rate_pct: 5 });
  });
});

describe("IDs, dates and CSV", () => {
  it("numbers inspection lots per production date", () => {
    expect(nextInspectionId("2026-12-10", ["IL-20261210-004", "IL-20261209-009"])).toBe("IL-20261210-005");
    expect(nextInspectionId("2026-12-10", [])).toBe("IL-20261210-001");
  });
  it("uses the plant's production day", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"))).toBe("2026-12-09");
  });
  it("writes safe CSV", () => {
    expect(toCsv([{ a: "+1+1" }], [{ key: "a", label: "A" }])).toBe("A\r\n'+1+1\r\n");
  });
});

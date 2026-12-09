import { describe, expect, it } from "vitest";
import {
  cleanCompletion,
  cleanCycles,
  cleanLots,
  cleanRange,
  codeKey,
  cyclesOf,
  DEFAULT_CYCLES,
  nextBatchId,
  piecesAvailable,
  piecesTaken,
  productionDate,
  sourcePieces,
  tempDeviation,
  toCsv,
  treatedByPart,
  treatedPieces,
  treatmentNeed,
  routeHasFettling,
  type LoadLine,
} from "./model";

describe("pieces available for treatment", () => {
  it("uses cleaned pieces when the lot has been fettled, recovered pieces otherwise", () => {
    expect(sourcePieces({ recovered: 100, cleaned: 95, fettled: true })).toEqual({ pieces: 95, stage: "fettling" });
    expect(sourcePieces({ recovered: 100, cleaned: 0, fettled: false })).toEqual({ pieces: 100, stage: "recovery" });
    expect(sourcePieces({ recovered: 100, cleaned: null, fettled: false })).toEqual({ pieces: 100, stage: "recovery" });
  });
  const lines: LoadLine[] = [
    { batch_id: "TB-20261210-001", lot_key: "CL-1", pieces: 40, status: "done" },
    { batch_id: "TB-20261210-002", lot_key: "CL-1", pieces: 30, status: "loaded" },
    { batch_id: "TB-20261210-003", lot_key: "CL-1", pieces: 25, status: "failed" },
    { batch_id: "TB-20261210-004", lot_key: "CL-2", pieces: 10, status: "loaded" },
  ];
  it("subtracts pieces in loaded and done batches; a failed batch gives its pieces back", () => {
    expect(piecesTaken(lines, "CL-1")).toBe(70);
    expect(piecesAvailable(95, piecesTaken(lines, "CL-1"))).toBe(25);
  });
  it("leaves out the batch being edited", () => {
    expect(piecesTaken(lines, "CL-1", "TB-20261210-002")).toBe(40);
  });
  it("never goes below zero", () => {
    expect(piecesAvailable(50, 70)).toBe(0);
  });
  it("counts heat-treated pieces only for done batches", () => {
    expect(treatedPieces("done", [{ pieces: 10 }, { pieces: 5 }])).toBe(15);
    expect(treatedPieces("loaded", [{ pieces: 10 }])).toBe(0);
    expect(treatedPieces("failed", [{ pieces: 10 }])).toBe(0);
  });
});

describe("treatment routing", () => {
  it("reads the part's route", () => {
    expect(treatmentNeed(["Moulding", "Fettling", "Heat treatment", "Inspection"])).toBe("required");
    expect(treatmentNeed(["Moulding", "Fettling", "Inspection"])).toBe("not_required");
    expect(treatmentNeed(undefined)).toBe("unknown");
  });
  it("reads Product & Engineering's route steps ({op, outsourced, note})", () => {
    const step = (op: string) => ({ op, outsourced: false, note: "" });
    expect(treatmentNeed(["moulding", "fettling", "heat_treatment"].map(step))).toBe("required");
    expect(treatmentNeed(["moulding", "melting", "pouring"].map(step))).toBe("not_required");
    expect(routeHasFettling([step("shot_blasting")])).toBe(true);
    expect(routeHasFettling([step("pouring")])).toBe(false);
  });
});

describe("batch lots", () => {
  it("needs at least one lot, each once, with whole pieces", () => {
    expect(cleanLots([{ lot_id: " CL-20261210-001 ", pieces: "12", weight_kg: "" }])).toEqual([{ lot_id: "CL-20261210-001", part_no: "", pieces: 12, weight_kg: null }]);
    expect(() => cleanLots([])).toThrow(/at least one/);
    expect(() => cleanLots([{ lot_id: "CL-1", pieces: 1 }, { lot_id: "cl-1", pieces: 2 }])).toThrow(/twice/);
    expect(() => cleanLots([{ lot_id: "CL-1", pieces: 0 }])).toThrow(/from 1/);
    expect(() => cleanLots([{ lot_id: "CL-1", pieces: 1.5 }])).toThrow(/whole/);
  });
});

describe("cycle recipes", () => {
  it("checks process, temperature, soak and cooling, and unique names", () => {
    expect(cleanCycles(JSON.stringify(DEFAULT_CYCLES))).toHaveLength(5);
    expect(() => cleanCycles([{ name: "X", process: "boiling", temp_c: 500, soak_min: 10, cooling: "Air" }])).toThrow(/process/);
    expect(() => cleanCycles([{ name: "X", process: "annealing", temp_c: 5000, soak_min: 10, cooling: "Air" }])).toThrow(/temperature/);
    expect(() => cleanCycles([{ name: "X", process: "annealing", temp_c: 500, soak_min: 10, cooling: "" }])).toThrow(/cooled/);
    const dup = [{ name: "A", process: "annealing", temp_c: 500, soak_min: 10, cooling: "Air" }, { name: "a", process: "tempering", temp_c: 500, soak_min: 10, cooling: "Air" }];
    expect(() => cleanCycles(dup)).toThrow(/twice/);
    expect(() => cleanCycles("not json")).toThrow(/valid/);
    expect(() => cleanCycles([])).toThrow(/at least one/);
  });
  it("falls back to the defaults when the setting is broken", () => {
    expect(cyclesOf({ cycles: "{" })).toEqual(DEFAULT_CYCLES);
  });
});

describe("completing a batch", () => {
  const base = { start: "2026-12-10T08:00", end: "2026-12-10T11:00", actual_temp_c: "905", operator: "Team A" };
  it("records the result, times in plant time and the operator", () => {
    const v = cleanCompletion({ ...base, status: "done" }, 330);
    expect(v.status).toBe("done");
    expect(v.start_at).toBe("2026-12-10T02:30:00.000Z");
    expect(v.actual_temp_c).toBe(905);
  });
  it("needs a reason when it failed, and the end after the start", () => {
    expect(() => cleanCompletion({ ...base, status: "failed" })).toThrow(/why/);
    expect(cleanCompletion({ ...base, status: "failed", actual_temp_c: "", note: "Thermocouple fault" }).actual_temp_c).toBeNull();
    expect(() => cleanCompletion({ ...base, status: "done", end: "2026-12-10T07:00" })).toThrow(/before/);
    expect(() => cleanCompletion({ ...base, status: "done", operator: "" })).toThrow(/Operator/);
    expect(() => cleanCompletion({ ...base, status: "maybe" })).toThrow(/done or failed/);
  });
  it("shows the temperature deviation", () => {
    expect(tempDeviation(900, 912)).toBe(12);
    expect(tempDeviation(900, null)).toBeNull();
  });
});

describe("IDs and dates", () => {
  it("numbers batches per production date and skips other days", () => {
    expect(nextBatchId("2026-12-10", [])).toBe("TB-20261210-001");
    expect(nextBatchId("2026-12-10", ["TB-20261210-001", "TB-20261210-007", "TB-20261209-020"])).toBe("TB-20261210-008");
  });
  it("uses the plant's production day", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
  });
  it("checks date ranges", () => {
    expect(cleanRange("", "", "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-10" });
    expect(() => cleanRange("2026-12-11", "2026-12-10", "2026-12-10")).toThrow(/before/);
    expect(() => cleanRange("2026-01-01", "2026-12-10", "2026-12-10")).toThrow(/at most/);
  });
});

describe("totals", () => {
  it("groups treated pieces by part (done batches only) and never adds part numbers", () => {
    const rows = [
      { status: "done" as const, lots: [{ part_no: "PN-1001", pieces: 10 }, { part_no: "pn-1001", pieces: 5 }, { part_no: "PN-1002", pieces: 3 }] },
      { status: "failed" as const, lots: [{ part_no: "PN-1001", pieces: 50 }] },
    ];
    expect(treatedByPart(rows)).toEqual([
      { part_no: "PN-1001", pieces: 15, batches: 1 },
      { part_no: "PN-1002", pieces: 3, batches: 1 },
    ]);
    expect(codeKey(" pn-1 ")).toBe("PN-1");
  });
  it("writes safe CSV", () => {
    expect(toCsv([{ a: "=SUM(A1)", b: "x,y" }], [{ key: "a", label: "A" }, { key: "b", label: "B" }])).toBe('A,B\r\n\'=SUM(A1),"x,y"\r\n');
  });
});

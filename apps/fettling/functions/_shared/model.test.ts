import { describe, expect, it } from "vitest";
import {
  addDays,
  available,
  checkPieces,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanOps,
  cleanRejects,
  dayConfig,
  isoToLocal,
  localToIso,
  lotCleaned,
  minutesBetween,
  needsMachine,
  nextRecordId,
  productionDate,
  productionDayBounds,
  productivity,
  rejectsByReason,
  rejectTotal,
  takenByLot,
  toCsv,
} from "./model";

const OPS = ["Cut-off", "Grinding", "Shot blasting", "Chipping"];

describe("fettling record id", () => {
  it("numbers records per production date", () => {
    expect(nextRecordId("2026-12-10", [])).toBe("FT-20261210-001");
    expect(nextRecordId("2026-12-10", ["FT-20261210-002", "FT-20261210-011", "FT-20261209-050"])).toBe("FT-20261210-012");
  });
});

describe("pieces", () => {
  it("works out what a lot has left: recovered less pieces already taken", () => {
    expect(available(100, 0)).toBe(100);
    expect(available(100, 60)).toBe(40);
    expect(available(100, 130)).toBe(0);
    const taken = takenByLot([{ lot_id: "CL-20261210-001", pieces_in: 30 }, { lot_id: "cl-20261210-001", pieces_in: 20 }, { lot_id: "CL-20261210-002", pieces_in: 5 }]);
    expect(taken.get("CL-20261210-001")).toBe(50);
    expect(taken.get("CL-20261210-002")).toBe(5);
  });
  it("lets pieces in up to what's available, and cleaned + rejected up to pieces in", () => {
    expect(checkPieces(40, 35, 3, 40)).toBe(2);
    expect(checkPieces(40, 40, 0, null)).toBe(0);
    expect(() => checkPieces(41, 0, 0, 40)).toThrow(/more than the lot has left/);
    expect(() => checkPieces(40, 38, 3, 40)).toThrow(/more than the 40 pieces/);
    expect(() => checkPieces(0, 0, 0, 40)).toThrow(/at least 1/);
  });
});

describe("operations and rejects", () => {
  it("keeps operations from the list and needs one", () => {
    expect(cleanOps(["Grinding", "Cut-off", "Grinding", ""], OPS)).toEqual(["Grinding", "Cut-off"]);
    expect(() => cleanOps([], OPS)).toThrow(/at least one/);
    expect(() => cleanOps(["Polishing"], OPS)).toThrow(/must be one of/);
    expect(cleanOps(["Old op"], OPS, ["Old op"])).toEqual(["Old op"]);
  });
  it("knows shot blasting needs a machine", () => {
    expect(needsMachine(["Grinding", "Shot blasting"])).toBe(true);
    expect(needsMachine(["Cut-off"])).toBe(false);
  });
  it("cleans rejects by reason", () => {
    const r = cleanRejects([{ reason: "Crack", pieces: "2" }, { reason: "Crack", pieces: "1" }, { reason: "", pieces: "" }], ["Crack", "Other"]);
    expect(r).toEqual([{ reason: "Crack", pieces: 3 }]);
    expect(rejectTotal(r)).toBe(3);
    expect(() => cleanRejects([{ reason: "Nope", pieces: 1 }], ["Crack"])).toThrow(/must be one of/);
    expect(() => cleanRejects([{ reason: "Crack", pieces: 0 }], ["Crack"])).toThrow(/1 to/);
  });
});

describe("totals", () => {
  const rows = [
    { lot_id: "CL-20261210-001", operator: "Team A", date: "2026-12-10", pieces_in: 40, cleaned_pieces: 36, rejected_pieces: 2, minutes: 120, operations: ["Grinding"], rejects: [{ reason: "Crack", pieces: 2 }] },
    { lot_id: "CL-20261210-001", operator: "Team B", date: "2026-12-10", pieces_in: 20, cleaned_pieces: 20, rejected_pieces: 0, minutes: null, operations: ["Cut-off"], rejects: [] },
    { lot_id: "CL-20261210-002", operator: "Team A", date: "2026-12-11", pieces_in: 10, cleaned_pieces: 9, rejected_pieces: 1, minutes: 60, operations: ["Grinding"], rejects: [{ reason: "Surface defect", pieces: 1 }] },
  ];
  it("sums a lot's cleaned and rejected pieces", () => {
    expect(lotCleaned(rows, "cl-20261210-001")).toEqual({ cleaned_pieces: 56, rejected_pieces: 2 });
    expect(lotCleaned(rows, "CL-X")).toEqual({ cleaned_pieces: 0, rejected_pieces: 0 });
  });
  it("gives output per operator, with pieces per hour from timed records only", () => {
    expect(productivity(rows, (r) => r.operator)).toEqual([
      { key: "Team A", records: 2, pieces_in: 50, cleaned: 45, rejected: 3, minutes: 180, per_hour: 15 },
      { key: "Team B", records: 1, pieces_in: 20, cleaned: 20, rejected: 0, minutes: 0, per_hour: null },
    ]);
  });
  it("lists rejects by reason", () => {
    expect(rejectsByReason(rows)).toEqual([{ reason: "Crack", pieces: 2 }, { reason: "Surface defect", pieces: 1 }]);
  });
});

describe("production day and times", () => {
  it("puts 06:59 in the previous day and 07:00 in the new day", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
    expect(productionDayBounds("2026-12-10", 330, 7)).toEqual({ start: "2026-12-10T01:30:00.000Z", end: "2026-12-11T01:30:00.000Z" });
  });
  it("reads settings with safe defaults and converts plant time", () => {
    expect(dayConfig({})).toEqual({ startHour: 7, tz: 330 });
    expect(dayConfig({ day_start_hour: "6", tz: "0" })).toEqual({ startHour: 6, tz: 0 });
    expect(localToIso("2026-12-10T07:00", 330)).toBe("2026-12-10T01:30:00.000Z");
    expect(isoToLocal("2026-12-10T01:30:00.000Z", 330)).toBe("2026-12-10T07:00");
    expect(minutesBetween("2026-12-10T01:30:00.000Z", "2026-12-10T03:00:00.000Z")).toBe(90);
    expect(minutesBetween(null, "2026-12-10T03:00:00.000Z")).toBeNull();
  });
  it("checks dates, numbers and codes", () => {
    expect(cleanDate("2026-12-10")).toBe("2026-12-10");
    expect(() => cleanDate("2026-02-30")).toThrow(/date/);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(cleanInt("0", "X", 0, 5)).toBe(0);
    expect(() => cleanInt("x", "X", 0, 5)).toThrow(/whole/);
    expect(cleanCode(" CL-20261210-001 ", "Lot")).toBe("CL-20261210-001");
    expect(() => cleanCode("CL;1", "Lot")).toThrow(/letters/);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and formula-like text", () => {
    const csv = toCsv([{ a: 'x,"y"', b: "=1+1", c: -5 }], [{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }]);
    expect(csv).toBe('A,B,C\r\n"x,""y""",\'=1+1,-5\r\n');
  });
});

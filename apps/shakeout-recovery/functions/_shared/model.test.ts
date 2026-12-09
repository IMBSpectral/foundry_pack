import { describe, expect, it } from "vitest";
import {
  addDays,
  byDay,
  byLot,
  byPart,
  cleanCode,
  cleanDate,
  cleanInt,
  cleanRejects,
  dayConfig,
  earliestDue,
  isoToLocal,
  localToIso,
  lossByReason,
  lotKey,
  nextLotId,
  NOT_FOUND,
  overCap,
  pourDate,
  productionDate,
  productionDayBounds,
  recoveryPct,
  rejectTotal,
  toCsv,
} from "./model";

const REASONS = ["Broken", "Cold shut", "Other"];

describe("casting lot id", () => {
  it("numbers lots per production date", () => {
    expect(nextLotId("2026-12-10", [])).toBe("CL-20261210-001");
    expect(nextLotId("2026-12-10", ["CL-20261210-001", "CL-20261210-009", "CL-20261209-040"])).toBe("CL-20261210-010");
  });
  it("keys one lot per pour line, ignoring case and spaces", () => {
    expect(lotKey(" pr-20261210-001 ", "pn-1001")).toBe("PR-20261210-001|PN-1001");
  });
  it("reads the production date from a pour record id", () => {
    expect(pourDate("PR-20261210-004")).toBe("2026-12-10");
    expect(pourDate("pr-20261210-4")).toBe("2026-12-10");
    expect(pourDate("PR-20261332-001")).toBeNull();
    expect(pourDate("POUR-7")).toBeNull();
  });
});

describe("counts at shakeout", () => {
  it("allows recovered + rejected up to moulds × cavities", () => {
    // 40 moulds × 2 cavities = 80
    expect(overCap(76, 4, 80)).toBe(0);
    expect(overCap(78, 4, 80)).toBe(2);
    expect(overCap(81, 0, 80)).toBe(1);
    expect(overCap(500, 0, null)).toBe(0);
  });
  it("cleans rejects by reason and merges repeats", () => {
    const r = cleanRejects([{ reason: "Broken", pieces: "2" }, { reason: "Broken", pieces: 1 }, { reason: "", pieces: "" }, { reason: "Cold shut", pieces: "3" }], REASONS);
    expect(r).toEqual([{ reason: "Broken", pieces: 3 }, { reason: "Cold shut", pieces: 3 }]);
    expect(rejectTotal(r)).toBe(6);
  });
  it("refuses unknown reasons, zero pieces and a count without a reason", () => {
    expect(() => cleanRejects([{ reason: "Gremlins", pieces: 1 }], REASONS)).toThrow(/must be one of/);
    expect(cleanRejects([{ reason: "Old reason", pieces: 1 }], REASONS, ["Old reason"])).toEqual([{ reason: "Old reason", pieces: 1 }]);
    expect(() => cleanRejects([{ reason: "Broken", pieces: 0 }], REASONS)).toThrow(/1 to/);
    expect(() => cleanRejects([{ reason: "", pieces: 2 }], REASONS)).toThrow(/reason/);
  });
  it("gives recovery % with one decimal, and none without an estimate", () => {
    expect(recoveryPct(190, 200)).toBe(95);
    expect(recoveryPct(2, 3)).toBe(66.7);
    expect(recoveryPct(5, 0)).toBeNull();
  });
});

describe("reconciliation", () => {
  const lots = [
    { lot_id: "CL-20261210-001", date: "2026-12-10", part_no: "PN-1001", estimated_pieces: 200, recovered_pieces: 190, rejected_pieces: 6, rejects: [{ reason: "Broken", pieces: 6 }] },
    { lot_id: "CL-20261210-002", date: "2026-12-10", part_no: "PN-1002", estimated_pieces: 100, recovered_pieces: 80, rejected_pieces: 5, rejects: [{ reason: "Cold shut", pieces: 5 }] },
    { lot_id: "CL-20261211-001", date: "2026-12-11", part_no: "pn-1001", estimated_pieces: 50, recovered_pieces: 50, rejected_pieces: 0, rejects: [] },
  ];
  it("totals by part without adding part numbers, and flags low recovery", () => {
    const parts = byPart(lots, 90);
    expect(parts).toEqual([
      { key: "PN-1001", lots: 2, estimated: 250, recovered: 240, rejected: 6, unaccounted: 4, pct: 96, low: false },
      { key: "PN-1002", lots: 1, estimated: 100, recovered: 80, rejected: 5, unaccounted: 15, pct: 80, low: true },
    ]);
  });
  it("totals by day and by lot", () => {
    expect(byDay(lots, 90).map((d) => [d.key, d.recovered, d.pct])).toEqual([
      ["2026-12-10", 270, 90],
      ["2026-12-11", 50, 100],
    ]);
    expect(byLot(lots, 90).filter((l) => l.low).map((l) => l.key)).toEqual(["CL-20261210-002"]);
  });
  it("never counts unaccounted below zero when more is found than estimated", () => {
    expect(byLot([{ ...lots[2], recovered_pieces: 60 }], 90)[0]).toMatchObject({ unaccounted: 0, pct: 120 });
  });
  it("splits the loss by reason and pieces not found", () => {
    expect(lossByReason(lots)).toEqual([
      { reason: NOT_FOUND, pieces: 19 },
      { reason: "Broken", pieces: 6 },
      { reason: "Cold shut", pieces: 5 },
    ]);
  });
});

describe("production day and shakeout due", () => {
  it("puts 06:59 in the previous day and 07:00 in the new day", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
    expect(productionDate(Date.parse("2026-12-10T19:00:00Z"), 330, 7)).toBe("2026-12-10");
  });
  it("gives the day's bounds and the earliest shakeout time", () => {
    expect(productionDayBounds("2026-12-10", 330, 7)).toEqual({ start: "2026-12-10T01:30:00.000Z", end: "2026-12-11T01:30:00.000Z" });
    // 07:00 IST + 4 h = 11:00 IST = 05:30 UTC
    expect(earliestDue("2026-12-10", 4, 330, 7)).toBe("2026-12-10T05:30:00.000Z");
    expect(earliestDue("2026-12-10", 0, 330, 7)).toBe("2026-12-10T01:30:00.000Z");
  });
  it("reads settings with safe defaults and converts plant time", () => {
    expect(dayConfig({})).toEqual({ startHour: 7, tz: 330 });
    expect(dayConfig({ day_start_hour: "25", tz: "x" })).toEqual({ startHour: 7, tz: 330 });
    expect(localToIso("2026-12-10T07:00", 330)).toBe("2026-12-10T01:30:00.000Z");
    expect(isoToLocal("2026-12-10T01:30:00.000Z", 330)).toBe("2026-12-10T07:00");
    expect(localToIso("2026-02-30T10:00", 330)).toBeNull();
  });
  it("checks dates, numbers and codes", () => {
    expect(cleanDate("2026-12-10")).toBe("2026-12-10");
    expect(() => cleanDate("2026-13-01")).toThrow(/date/);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(cleanInt("5", "X", 0, 10)).toBe(5);
    expect(cleanInt("", "X", 0, 10, true)).toBeNull();
    expect(() => cleanInt("2.5", "X", 0, 10)).toThrow(/whole/);
    expect(() => cleanInt("-1", "X", 0, 10)).toThrow(/0 to 10/);
    expect(cleanCode(" PN-1001 ", "Part")).toBe("PN-1001");
    expect(() => cleanCode("PN#1", "Part")).toThrow(/letters/);
  });
});

describe("csv", () => {
  it("quotes commas, quotes and formula-like text", () => {
    const csv = toCsv([{ a: 'x,"y"', b: "=1+1", c: -5 }], [{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }]);
    expect(csv).toBe('A,B,C\r\n"x,""y""",\'=1+1,-5\r\n');
  });
});

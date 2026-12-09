import { describe, expect, it } from "vitest";
import {
  addDays,
  cleanDelta,
  cleanPicks,
  cleanRef,
  dayConfig,
  fifoPick,
  lotStock,
  nextDispatchId,
  nextFgLotId,
  orderLineRoom,
  productionDate,
  readyVsOrdered,
  receivable,
  toCsv,
} from "./model";

describe("identifiers", () => {
  it("numbers FG lots per production date", () => {
    expect(nextFgLotId("2026-12-10", [])).toBe("FG-20261210-001");
    expect(nextFgLotId("2026-12-10", ["FG-20261210-001", "FG-20261210-007", "FG-20261209-020"])).toBe("FG-20261210-008");
  });
  it("numbers dispatch notes per year", () => {
    expect(nextDispatchId("2026-12-10", ["DN-2026-0041", "DN-2025-0999"])).toBe("DN-2026-0042");
    expect(nextDispatchId("2027-01-01", ["DN-2026-0041"])).toBe("DN-2027-0001");
  });
});

describe("production date", () => {
  it("starts the day at 07:00 plant time", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
    expect(dayConfig({ day_start_hour: "6", tz: "0" })).toEqual({ startHour: 6, tz: 0 });
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("receiving from Quality", () => {
  it("never receives more than accepted, counting this app's own lots as taken", () => {
    expect(receivable(100, 0, 0)).toBe(100);
    expect(receivable(100, 30, 0)).toBe(70); // Quality knows 30 went to FG
    expect(receivable(100, 0, 40)).toBe(60); // Quality doesn't know yet: our 40 count
    expect(receivable(100, 40, 40)).toBe(60); // both count the same pieces: not twice
    expect(receivable(100, 120, 0)).toBe(0);
  });
});

describe("lot stock", () => {
  it("keeps on hand and available apart", () => {
    expect(lotStock({ received: 100, adjusted: -2, dispatched: 60, reserved: 10 })).toEqual({ received: 100, adjusted: -2, dispatched: 60, reserved: 10, on_hand: 38, available: 28 });
  });
});

describe("picking", () => {
  const lots = [
    { fg_lot_id: "FG-20261205-002", part_no: "PN-1001", date: "2026-12-05", available: 30 },
    { fg_lot_id: "FG-20261205-001", part_no: "pn-1001", date: "2026-12-05", available: 20 },
    { fg_lot_id: "FG-20261201-001", part_no: "PN-1001", date: "2026-12-01", available: 10 },
    { fg_lot_id: "FG-20261130-001", part_no: "PN-1002", date: "2026-11-30", available: 99 },
    { fg_lot_id: "FG-20261129-001", part_no: "PN-1001", date: "2026-11-29", available: 0 },
  ];
  it("suggests the oldest lots of the part first", () => {
    expect(fifoPick(lots, "PN-1001", 45)).toEqual({
      picks: [
        { fg_lot_id: "FG-20261201-001", pieces: 10 },
        { fg_lot_id: "FG-20261205-001", pieces: 20 },
        { fg_lot_id: "FG-20261205-002", pieces: 15 },
      ],
      short: 0,
    });
    expect(fifoPick(lots, "PN-1001", 100).short).toBe(40);
  });
  const avail = new Map(lots.map((l) => [l.fg_lot_id, { part_no: l.part_no, available: l.available }]));
  it("accepts picks within what each lot has available", () => {
    expect(cleanPicks([{ fg_lot_id: "fg-20261205-002", pieces: "30" }, { fg_lot_id: "", pieces: "" }], "PN-1001", 30, avail)).toEqual([{ fg_lot_id: "FG-20261205-002", pieces: 30 }]);
  });
  it("refuses more than a lot has, another part, repeats and wrong totals", () => {
    expect(() => cleanPicks([{ fg_lot_id: "FG-20261201-001", pieces: 11 }], "PN-1001", 11, avail)).toThrow(/only 10/);
    expect(() => cleanPicks([{ fg_lot_id: "FG-20261130-001", pieces: 5 }], "PN-1001", 5, avail)).toThrow(/PN-1002/);
    expect(() => cleanPicks([{ fg_lot_id: "FG-20261201-001", pieces: 5 }, { fg_lot_id: "FG-20261201-001", pieces: 5 }], "PN-1001", 10, avail)).toThrow(/twice/);
    expect(() => cleanPicks([{ fg_lot_id: "FG-20261201-001", pieces: 5 }], "PN-1001", 8, avail)).toThrow(/add up to 5/);
    expect(() => cleanPicks([{ fg_lot_id: "FG-1", pieces: 1 }], "PN-1001", 1, avail)).toThrow(/no FG lot/);
  });
});

describe("order lines", () => {
  it("uses the larger of the order's and this app's dispatched pieces, and counts drafts", () => {
    expect(orderLineRoom(100, null, 0, 0)).toBe(100);
    expect(orderLineRoom(100, 40, 30, 0)).toBe(60);
    expect(orderLineRoom(100, 20, 50, 10)).toBe(40);
  });
  it("compares ready FG pieces with what each customer still needs", () => {
    const lines = [
      { order_id: "SO-2026-0001", line: 1, customer_id: "CU-0001", customer_name: "Acme Castings", part_no: "PN-1001", qty: 100, due_date: "2026-12-20", balance: 60 },
      { order_id: "SO-2026-0002", line: 1, customer_id: "CU-0001", customer_name: "Acme Castings", part_no: "pn-1001", qty: 50, due_date: "2026-12-12", balance: 50 },
      { order_id: "SO-2026-0003", line: 2, customer_id: "CU-0002", customer_name: "Beta Pumps", part_no: "PN-1001", qty: 10, due_date: "2026-12-15", balance: 10 },
      { order_id: "SO-2026-0003", line: 3, customer_id: "CU-0002", customer_name: "Beta Pumps", part_no: "PN-1009", qty: 10, due_date: "2026-12-15", balance: 0 },
    ];
    const rows = readyVsOrdered(lines, new Map([["PN-1001", 80]]));
    expect(rows).toEqual([
      { customer_id: "CU-0001", customer_name: "Acme Castings", part_no: "PN-1001", lines: 2, balance: 110, next_due: "2026-12-12", fg_available: 80, ready: 80 },
      { customer_id: "CU-0002", customer_name: "Beta Pumps", part_no: "PN-1001", lines: 1, balance: 10, next_due: "2026-12-15", fg_available: 80, ready: 10 },
    ]);
  });
});

describe("input", () => {
  it("checks adjustments and references", () => {
    expect(cleanDelta("-5")).toBe(-5);
    expect(() => cleanDelta("0")).toThrow(/zero/);
    expect(() => cleanDelta("1.5")).toThrow(/whole/);
    expect(cleanRef("  PN  1001 ", "Part")).toBe("PN 1001");
    expect(() => cleanRef("=cmd", "Part")).toThrow(/letters/);
    expect(cleanRef("", "Order", true)).toBe("");
  });
  it("writes CSV safely", () => {
    expect(toCsv([{ a: "-x", b: -5 }], [{ key: "a", label: "A" }, { key: "b", label: "B" }])).toBe("A,B\r\n'-x,-5\r\n");
  });
});

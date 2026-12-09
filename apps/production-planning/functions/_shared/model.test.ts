import { describe, expect, it } from "vitest";
import {
  capacityFrom,
  capacityLoad,
  cleanDemand,
  cleanPlanLines,
  compareOrders,
  formatOrderId,
  isDate,
  isOverdue,
  layoutsForPart,
  linesToRows,
  materialByGrade,
  mergePlanActual,
  mouldsNeeded,
  nextOrderSeq,
  normaliseDate,
  parseDemandCsv,
  planIdFor,
  productionDate,
  rowsToLines,
  splitCsvLine,
  suggestSchedule,
  weekDays,
  weekStart,
} from "./model";

describe("moulds needed", () => {
  it("rounds up pieces divided by cavities", () => {
    expect(mouldsNeeded(100, 4)).toBe(25);
    expect(mouldsNeeded(101, 4)).toBe(26);
    expect(mouldsNeeded(3, 4)).toBe(1);
    expect(mouldsNeeded(100, 0)).toBe(0);
    expect(mouldsNeeded(0, 4)).toBe(0);
  });
});

describe("dates", () => {
  it("works out the production date from plant time and the day start", () => {
    // 2026-12-10 01:00 UTC = 06:30 at UTC+5:30, before 07:00 so still the 9th
    expect(productionDate(Date.parse("2026-12-10T01:00:00Z"), 330, 7)).toBe("2026-12-09");
    // 02:00 UTC = 07:30 plant time
    expect(productionDate(Date.parse("2026-12-10T02:00:00Z"), 330, 7)).toBe("2026-12-10");
    expect(productionDate(Date.parse("2026-12-10T02:00:00Z"), 0, 0)).toBe("2026-12-10");
  });
  it("finds Monday and the week", () => {
    expect(weekStart("2026-12-10")).toBe("2026-12-07"); // Thursday
    expect(weekStart("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(weekDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });
  it("checks dates strictly and turns day-first dates round", () => {
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("2026-02-28")).toBe(true);
    expect(normaliseDate("5/1/2027")).toBe("2027-01-05");
    expect(normaliseDate("2027.01.05")).toBe("2027-01-05");
  });
});

describe("identifiers", () => {
  it("numbers orders per year", () => {
    expect(formatOrderId(2026, 7)).toBe("PO-2026-0007");
    expect(nextOrderSeq(["PO-2026-0007", "PO-2026-0012", "PO-2025-0099", "X"], 2026)).toBe(13);
    expect(nextOrderSeq([], 2027)).toBe(1);
    expect(planIdFor("2026-12-07")).toBe("PL-2026-12-07");
  });
});

describe("demand", () => {
  it("validates a demand line", () => {
    expect(cleanDemand({ customer: "Sample Customer A", part_no: " PN-100 ", qty: "250", due_date: "20-12-2026" })).toEqual({ customer: "Sample Customer A", part_no: "PN-100", qty: 250, due_date: "2026-12-20", note: "" });
    expect(() => cleanDemand({ part_no: "PN-1", qty: 1, due_date: "2026-12-20" })).toThrow(/Customer/);
    expect(() => cleanDemand({ customer: "C", part_no: "PN-1", qty: 0, due_date: "2026-12-20" })).toThrow(/Quantity/);
    expect(() => cleanDemand({ customer: "C", part_no: "PN-1", qty: 2.5, due_date: "2026-12-20" })).toThrow(/Quantity/);
    expect(() => cleanDemand({ customer: "C", part_no: "PN-1", qty: 5, due_date: "soon" })).toThrow(/Due date/);
  });

  it("splits CSV lines with quotes", () => {
    expect(splitCsvLine('a,"b, c","d ""x"""')).toEqual(["a", "b, c", 'd "x"']);
  });

  it("parses a demand CSV with aliases, separators and errors", () => {
    const csv = "Customer,Part Number,Qty,Due Date,Notes\nTest Co One,PN-1,\"1,200\",2026-12-20,first\n\nTest Co Two,PN-2,abc,2026-12-21,\nTest Co Two,PN-3,10,31/12/2026,";
    const r = parseDemandCsv(csv);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ customer: "Test Co One", part_no: "PN-1", qty: 1200, note: "first" });
    expect(r.rows[1].due_date).toBe("2026-12-31");
    expect(r.errors).toEqual([{ line: 4, message: expect.stringMatching(/Quantity/) }]);
    expect(parseDemandCsv("customer;part;pcs;due\nX;PN-9;5;2026-12-24").rows[0]).toMatchObject({ part_no: "PN-9", qty: 5 });
  });

  it("refuses a CSV without the needed columns", () => {
    expect(parseDemandCsv("name,qty\nx,1").errors[0].message).toMatch(/part_no, due_date|customer/);
    expect(parseDemandCsv("").errors[0].message).toMatch(/empty/);
  });
});

describe("orders", () => {
  it("flags overdue open orders only", () => {
    expect(isOverdue({ status: "open", due_date: "2026-12-09" }, "2026-12-10")).toBe(true);
    expect(isOverdue({ status: "open", due_date: "2026-12-10" }, "2026-12-10")).toBe(false);
    expect(isOverdue({ status: "done", due_date: "2026-12-01" }, "2026-12-10")).toBe(false);
  });
  it("sorts by priority, sort order, due date", () => {
    const list = [
      { order_id: "PO-1", priority: "normal", sort_order: 0, due_date: "2026-12-01" },
      { order_id: "PO-2", priority: "urgent", sort_order: 5, due_date: "2026-12-30" },
      { order_id: "PO-3", priority: "urgent", sort_order: 1, due_date: "2026-12-30" },
      { order_id: "PO-4", priority: "high", sort_order: 0, due_date: "2026-12-20" },
      { order_id: "PO-5", priority: "high", sort_order: 0, due_date: "2026-12-15" },
    ];
    expect([...list].sort(compareOrders).map((o) => o.order_id)).toEqual(["PO-3", "PO-2", "PO-5", "PO-4", "PO-1"]);
  });
  it("finds layouts that make a part", () => {
    const pats = [
      { pattern_code: "PT-1", layout: [{ part_no: "PN-1", cavities: 4 }] },
      { pattern_code: "PT-2", layout: [{ part_no: "pn-1", cavities: 2 }, { part_no: "PN-2", cavities: 2 }] },
      { pattern_code: "PT-3", layout: [{ part_no: "PN-3", cavities: 1 }] },
    ];
    expect(layoutsForPart(pats, "PN-1").map((p) => [p.pattern_code, p.cavities])).toEqual([["PT-1", 4], ["PT-2", 2]]);
  });
});

describe("plan lines and the grid", () => {
  const days = weekDays("2026-12-07");
  it("drops empty lines, checks dates, shifts and duplicates", () => {
    const l = cleanPlanLines([{ date: "2026-12-08", order_id: "PO-2026-0001", moulds: 10 }, { date: "2026-12-09", order_id: "PO-2026-0001", moulds: 0 }], days, ["A", "B"]);
    expect(l).toEqual([{ date: "2026-12-08", shift: "", order_id: "PO-2026-0001", moulds: 10, line: "", furnace: "", team: "" }]);
    expect(() => cleanPlanLines([{ date: "2026-12-20", order_id: "PO-1", moulds: 1 }], days, [])).toThrow(/week/);
    expect(() => cleanPlanLines([{ date: "2026-12-08", order_id: "PO-1", moulds: 1, shift: "C" }], days, ["A", "B"])).toThrow(/Shift/);
    expect(() => cleanPlanLines([{ date: "2026-12-08", order_id: "PO-1", moulds: -1 }], days, [])).toThrow(/Moulds/);
    expect(() =>
      cleanPlanLines(
        [
          { date: "2026-12-08", order_id: "PO-1", moulds: 1 },
          { date: "2026-12-08", order_id: "po-1", moulds: 2 },
        ],
        days,
        [],
      ),
    ).toThrow(/twice/);
  });
  it("round-trips lines through grid rows", () => {
    const lines = [
      { date: "2026-12-08", shift: "A", order_id: "PO-1", moulds: 10, line: "Line 1", furnace: "", team: "" },
      { date: "2026-12-09", shift: "A", order_id: "PO-1", moulds: 12, line: "Line 1", furnace: "", team: "" },
      { date: "2026-12-08", shift: "", order_id: "PO-2", moulds: 5, line: "", furnace: "F1", team: "" },
    ];
    const rows = linesToRows(lines);
    expect(rows).toHaveLength(2);
    expect(rows[0].cells).toEqual({ "2026-12-08": 10, "2026-12-09": 12 });
    expect(rowsToLines(rows, days)).toEqual(lines);
  });
});

describe("capacity and material", () => {
  const parts = { "PN-1": { gross_wt: 2.5, material_code: "EN-GJS-500-7" }, "PN-2": { gross_wt: null, material_code: "EN-GJL-250" } };
  const lines = [
    { date: "2026-12-08", part_no: "PN-1", moulds: 100, cavities: 4 },
    { date: "2026-12-08", part_no: "PN-2", moulds: 50, cavities: 2 },
    { date: "2026-12-09", part_no: "PN-1", moulds: 10, cavities: 4 },
  ];
  it("reads capacity settings, empty meaning not set", () => {
    expect(capacityFrom({ moulds_per_hour: "60", hours_per_day: "2", heats_per_day: "1", kg_per_heat: "800" })).toEqual({ mouldsPerDay: 120, heatsPerDay: 1, kgPerHeat: 800, kgPerDay: 800 });
    expect(capacityFrom({ moulds_per_hour: "", hours_per_day: "16" }).mouldsPerDay).toBeNull();
  });
  it("works out load per day and flags overload", () => {
    const cap = capacityFrom({ moulds_per_hour: "60", hours_per_day: "2", heats_per_day: "1", kg_per_heat: "800" });
    const [mon, tue, wed] = capacityLoad(lines, parts, cap, ["2026-12-08", "2026-12-09", "2026-12-10"]);
    expect(mon).toMatchObject({ moulds: 150, pieces: 500, kg: 1000, missingWeight: ["PN-2"], heats: 2, mouldPct: 125, overMoulds: true, overFurnace: true });
    expect(tue).toMatchObject({ moulds: 10, kg: 100, overMoulds: false, overFurnace: false, heats: 1 });
    expect(wed).toMatchObject({ moulds: 0, kg: 0, heats: 0 });
    const none = capacityLoad(lines, parts, capacityFrom({}), ["2026-12-08"])[0];
    expect(none.mouldPct).toBeNull();
    expect(none.overMoulds).toBe(false);
  });
  it("adds up metal per grade", () => {
    const g = materialByGrade(lines, parts);
    expect(g[0]).toMatchObject({ grade: "EN-GJS-500-7", pieces: 440, kg: 1100, missingWeight: [] });
    expect(g[1]).toMatchObject({ grade: "EN-GJL-250", pieces: 100, kg: 0, missingWeight: ["PN-2"] });
    expect(materialByGrade([{ part_no: "PN-X", moulds: 1, cavities: 1 }], {})[0].grade).toBe("Unknown grade");
  });
  it("suggests a schedule within free capacity, most urgent first", () => {
    const s = suggestSchedule(
      [
        { order_id: "PO-N", priority: "normal", due_date: "2026-12-01", remaining: 50 },
        { order_id: "PO-U", priority: "urgent", due_date: "2026-12-30", remaining: 150 },
      ],
      ["2026-12-08", "2026-12-09"],
      { "2026-12-08": 20 },
      100,
    );
    expect(s).toEqual([
      { date: "2026-12-08", order_id: "PO-U", moulds: 80 },
      { date: "2026-12-09", order_id: "PO-U", moulds: 70 },
      { date: "2026-12-09", order_id: "PO-N", moulds: 30 },
    ]);
    expect(suggestSchedule([{ order_id: "PO-1", priority: "normal", due_date: "", remaining: 5 }], ["2026-12-08"], {}, 0)).toEqual([]);
  });
});

describe("plan vs actual", () => {
  const planned = [
    { date: "2026-12-08", part_no: "PN-1", moulds: 100, cavities: 4 },
    { date: "2026-12-08", part_no: "PN-2", moulds: 50, cavities: 2 },
  ];
  it("merges moulded and poured per day and part", () => {
    const rows = mergePlanActual(
      planned,
      [
        { date: "2026-12-08", part_no: "pn-1", moulds: 90 },
        { date: "2026-12-09", part_no: "PN-3", moulds: 7 },
      ],
      [
        { date: "2026-12-08", moulds_poured: 40, lines: [{ part_no: "PN-1", cavities: 4, estimated_pieces: 160 }, { part_no: "PN-2", cavities: 2, estimated_pieces: 80 }] },
        { date: "2026-12-08", moulds_poured: 45, lines: [{ part_no: "PN-1", cavities: 4, estimated_pieces: 180 }] },
      ],
    );
    expect(rows.map((r) => r.part_no)).toEqual(["PN-1", "PN-2", "PN-3"]);
    expect(rows[0]).toMatchObject({ planned_moulds: 100, planned_pieces: 400, moulded: 90, poured: 85, est_pieces: 340, gap_moulded: -10, gap_poured: -15 });
    expect(rows[1]).toMatchObject({ planned_moulds: 50, moulded: 0, poured: 40, est_pieces: 80, gap_moulded: -50 });
    expect(rows[2]).toMatchObject({ date: "2026-12-09", planned_moulds: 0, moulded: 7, poured: 0, gap_moulded: 7 });
  });
  it("keeps not-connected sources as null, not zero", () => {
    const [r] = mergePlanActual(planned.slice(0, 1), null, null);
    expect(r).toMatchObject({ moulded: null, poured: null, est_pieces: null, gap_moulded: null, gap_poured: null });
  });
});

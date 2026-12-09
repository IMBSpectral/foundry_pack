import { describe, expect, it } from "vitest";
import {
  batchBalances,
  batchId,
  belowReorder,
  canMove,
  checkDraws,
  checkReceipt,
  cleanInspection,
  cleanMaterial,
  cleanPoLines,
  cleanQty,
  cleanSupplier,
  dayConfig,
  fifoPick,
  fourEyesBlock,
  materialBalances,
  nextYearId,
  PO_FLOW,
  poBalance,
  poFullyReceived,
  PR_FLOW,
  productionDate,
  round3,
  stockRows,
  toCsv,
} from "./model";

describe("identifiers", () => {
  it("numbers GRNs and issues per year from the production date", () => {
    expect(nextYearId("GRN", "2026-12-10", [])).toBe("GRN-2026-0001");
    expect(nextYearId("GRN", "2026-12-10", ["GRN-2026-0001", "GRN-2026-0009", "GRN-2025-0044", "junk"])).toBe("GRN-2026-0010");
    expect(nextYearId("IS", "2027-01-01", ["IS-2026-0120"])).toBe("IS-2027-0001");
    expect(batchId("GRN-2026-0003", 2)).toBe("GRN-2026-0003-2");
  });
});

describe("production date", () => {
  it("starts the day at 07:00 plant time", () => {
    // 10 Dec 06:59 India = 01:29 UTC → still 9 Dec
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
    expect(dayConfig({ day_start_hour: "x", tz: "99999" })).toEqual({ startHour: 7, tz: 330 });
  });
});

describe("quantities", () => {
  it("keeps three decimals and refuses zero, negatives and more decimals", () => {
    expect(cleanQty("1250.125", "Qty")).toBe(1250.125);
    expect(() => cleanQty("0", "Qty")).toThrow(/more than 0/);
    expect(cleanQty("0", "Qty", { allowZero: true })).toBe(0);
    expect(() => cleanQty("-1", "Qty")).toThrow();
    expect(() => cleanQty("1.0001", "Qty")).toThrow(/3 decimals/);
    expect(cleanQty("", "Qty", { optional: true })).toBeNull();
    expect(round3(0.1 + 0.2)).toBe(0.3);
  });
});

describe("masters", () => {
  it("checks a material", () => {
    const m = cleanMaterial({ code: "RM-SCR-01", description: "Steel scrap HMS", uom: "kg", category: "scrap", reorder_level: "5000" }, ["kg", "t"]);
    expect(m).toEqual({ code: "RM-SCR-01", description: "Steel scrap HMS", uom: "kg", category: "scrap", reorder_level: 5000, grade_code: "" });
    expect(() => cleanMaterial({ code: "X", description: "d", uom: "kg", category: "gold" }, [])).toThrow(/Category/);
    expect(() => cleanMaterial({ code: "X", description: "d", uom: "box", category: "sand" }, ["kg"])).toThrow(/Unit/);
  });
  it("checks a supplier and de-duplicates its materials", () => {
    const s = cleanSupplier({ code: "SUP-01", name: "Acme Metals", approved: true, materials: "RM-1, rm-1, RM-2" });
    expect(s.approved).toBe(true);
    expect(s.materials).toEqual(["RM-1", "RM-2"]);
    expect(() => cleanSupplier({ code: "SUP-02", name: "B", email: "nope" })).toThrow(/email/);
  });
});

describe("purchasing", () => {
  it("follows the status flow", () => {
    expect(canMove(PR_FLOW, "open", "approved")).toBe(true);
    expect(canMove(PR_FLOW, "rejected", "approved")).toBe(false);
    expect(canMove(PO_FLOW, "draft", "approved")).toBe(true);
    expect(canMove(PO_FLOW, "cancelled", "approved")).toBe(false);
    expect(canMove(PO_FLOW, "received", "draft")).toBe(false);
  });
  it("applies the four-eyes rule only when on", () => {
    expect(fourEyesBlock(true, "u1", "u1")).toMatch(/Someone else/);
    expect(fourEyesBlock(true, "u1", "u2")).toBeNull();
    expect(fourEyesBlock(false, "u1", "u1")).toBeNull();
  });
  it("checks order lines", () => {
    const l = cleanPoLines([{ material_code: "RM-1", qty: "100", rate: "42.5" }, { material_code: "" }, { material_code: "RM-2", qty: 5 }]);
    expect(l.map((x) => [x.line, x.material_code, x.qty, x.rate])).toEqual([[1, "RM-1", 100, 42.5], [2, "RM-2", 5, null]]);
    expect(() => cleanPoLines([{ material_code: "RM-1", qty: 1 }, { material_code: "rm-1", qty: 2 }])).toThrow(/twice/);
    expect(() => cleanPoLines([])).toThrow(/at least one/);
  });
  it("works out what is left to receive and refuses over-receipt beyond tolerance", () => {
    const lines = cleanPoLines([{ material_code: "RM-1", qty: 1000 }, { material_code: "RM-2", qty: 10 }]);
    const bal = poBalance(lines, [{ material_code: "rm-1", qty: 600 }, { material_code: "RM-1", qty: 300 }]);
    expect(bal.map((b) => [b.received, b.remaining])).toEqual([[900, 100], [0, 10]]);
    expect(poFullyReceived(bal)).toBe(false);
    expect(() => checkReceipt("RM-1", 150, bal[0], 5)).not.toThrow(); // 1050 − 900 = 150 allowed
    expect(() => checkReceipt("RM-1", 150.001, bal[0], 5)).toThrow(/more than the order allows/);
    expect(() => checkReceipt("RM-2", 11, bal[1], 0)).toThrow();
    expect(poFullyReceived(poBalance(lines, [{ material_code: "RM-1", qty: 1000 }, { material_code: "RM-2", qty: 10 }]))).toBe(true);
  });
});

describe("incoming inspection", () => {
  it("splits the received quantity into accepted and rejected", () => {
    expect(cleanInspection(100, "100", "")).toEqual({ accepted: 100, rejected: 0, status: "accepted" });
    expect(cleanInspection(100, "92.5", "")).toEqual({ accepted: 92.5, rejected: 7.5, status: "partial" });
    expect(cleanInspection(100, "0", "100")).toEqual({ accepted: 0, rejected: 100, status: "rejected" });
    expect(() => cleanInspection(100, "101", "")).toThrow(/more than received/);
    expect(() => cleanInspection(100, "90", "5")).toThrow(/must equal/);
  });
});

describe("stock ledger", () => {
  const moves = [
    { material_code: "RM-1", batch_id: "GRN-2026-0001-1", qty: 500 },
    { material_code: "RM-1", batch_id: "GRN-2026-0002-1", qty: 300 },
    { material_code: "rm-1", batch_id: "GRN-2026-0001-1", qty: -200 },
    { material_code: "RM-2", batch_id: "GRN-2026-0002-2", qty: 50 },
  ];
  it("adds movements per batch and per material", () => {
    expect(batchBalances(moves).get("GRN-2026-0001-1")).toBe(300);
    expect(materialBalances(moves).get("RM-1")).toBe(600);
  });
  it("flags materials at or below their reorder level, never those without one", () => {
    expect(belowReorder(100, 100)).toBe(true);
    expect(belowReorder(100.001, 100)).toBe(false);
    expect(belowReorder(0, 0)).toBe(false);
    const rows = stockRows(
      [
        { code: "RM-2", description: "Ferro silicon", uom: "kg", category: "ferro_alloys", reorder_level: 60 },
        { code: "RM-1", description: "Scrap", uom: "kg", category: "scrap", reorder_level: 100 },
        { code: "RM-3", description: "Binder", uom: "kg", category: "binder", reorder_level: 0 },
      ],
      moves,
    );
    expect(rows.map((r) => [r.material_code, r.on_hand, r.below_reorder])).toEqual([["RM-1", 600, false], ["RM-2", 50, true], ["RM-3", 0, false]]);
  });
});

describe("issues", () => {
  const batches = [
    { batch_id: "GRN-2026-0002-1", received_date: "2026-12-02", balance: 300 },
    { batch_id: "GRN-2026-0001-1", received_date: "2026-12-01", balance: 100 },
    { batch_id: "GRN-2026-0003-1", received_date: "2026-12-03", balance: 0 },
  ];
  it("suggests the oldest batches first (FIFO)", () => {
    expect(fifoPick(batches, 250)).toEqual([{ batch_id: "GRN-2026-0001-1", qty: 100 }, { batch_id: "GRN-2026-0002-1", qty: 150 }]);
    expect(fifoPick(batches, 50)).toEqual([{ batch_id: "GRN-2026-0001-1", qty: 50 }]);
  });
  it("never lets stock go negative", () => {
    expect(() => fifoPick(batches, 400.5)).toThrow(/Only 400 in stock/);
    expect(fifoPick(batches, 400)).toHaveLength(2);
  });
  it("checks batches picked by hand", () => {
    expect(checkDraws([{ batch_id: "grn-2026-0002-1", qty: 20 }], batches, 20)).toEqual([{ batch_id: "GRN-2026-0002-1", qty: 20 }]);
    expect(() => checkDraws([{ batch_id: "GRN-2026-0001-1", qty: 101 }], batches, 101)).toThrow(/only 100 left/);
    expect(() => checkDraws([{ batch_id: "GRN-2026-0001-1", qty: 10 }], batches, 20)).toThrow(/add up to 10/);
    expect(() => checkDraws([{ batch_id: "GRN-2026-0009-1", qty: 10 }], batches, 10)).toThrow(/no stock/);
    expect(() => checkDraws([{ batch_id: "GRN-2026-0003-1", qty: 1 }], batches.filter((b) => b.balance > 0), 1)).toThrow(/no stock/);
  });
});

describe("CSV", () => {
  it("quotes commas and neutralises formulas", () => {
    expect(toCsv([{ a: "x,y", b: "=1+1", c: -5 }], [{ key: "a", label: "A" }, { key: "b", label: "B" }, { key: "c", label: "C" }])).toBe('A,B,C\r\n"x,y",\'=1+1,-5\r\n');
  });
});

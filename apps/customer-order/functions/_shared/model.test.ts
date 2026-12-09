import { describe, expect, it } from "vitest";
import {
  addDays,
  allocateDispatched,
  cleanContacts,
  cleanCustomer,
  cleanLines,
  cleanMoney,
  cleanSchedule,
  cleanTaxId,
  dayConfig,
  dueBucket,
  groupImport,
  lineBalance,
  nextCustomerId,
  nextOrderId,
  orderValue,
  parseCsv,
  productionDate,
  toCsv,
} from "./model";

describe("identifiers", () => {
  it("numbers customers CU-####", () => {
    expect(nextCustomerId([])).toBe("CU-0001");
    expect(nextCustomerId(["CU-0001", "CU-0009", "XX-0100"])).toBe("CU-0010");
  });
  it("numbers orders SO-YYYY-#### per year of the production date", () => {
    expect(nextOrderId("2026-12-10", ["SO-2026-0001", "SO-2026-0002", "SO-2025-0099"])).toBe("SO-2026-0003");
    expect(nextOrderId("2027-01-01", ["SO-2026-0040"])).toBe("SO-2027-0001");
  });
});

describe("production date", () => {
  it("starts the day at 07:00 plant time", () => {
    const at = (iso: string) => Date.parse(iso);
    expect(productionDate(at("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09"); // 06:59 IST
    expect(productionDate(at("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10"); // 07:00 IST
    expect(dayConfig({})).toEqual({ startHour: 7, tz: 330 });
    expect(dayConfig({ day_start_hour: "25", tz: "x" })).toEqual({ startHour: 7, tz: 330 });
  });
});

describe("customers", () => {
  it("cleans a customer and upper-cases the code", () => {
    const c = cleanCustomer({ code: "acme", name: "Acme Castings", tax_id: "27abcde1234f1z5", payment_terms: "30 days", contacts: [{ name: "Buyer", email: "BUYER@example.com" }, {}] }, ["30 days"]);
    expect(c.code).toBe("ACME");
    expect(c.tax_id).toBe("27ABCDE1234F1Z5");
    expect(c.status).toBe("active");
    expect(c.contacts).toEqual([{ name: "Buyer", role: "", phone: "", email: "buyer@example.com" }]);
  });
  it("rejects bad input", () => {
    expect(() => cleanCustomer({ code: "A", name: "" })).toThrow(/name/);
    expect(() => cleanCustomer({ code: "A B", name: "X" })).toThrow(/code/);
    expect(() => cleanCustomer({ code: "A", name: "X", payment_terms: "7 days" }, ["30 days"])).toThrow(/Payment terms/);
    expect(() => cleanTaxId("27ABCDE1234F1X5")).toThrow(/GSTIN/);
    expect(cleanTaxId("VAT 123-45")).toBe("VAT 123-45");
    expect(() => cleanContacts([{ email: "a@b.co" }])).toThrow(/name/);
  });
});

describe("order lines", () => {
  const raw = [
    { part_no: "PN-1001", qty: "100", price: "12.50", due_date: "2026-12-20", priority: "high" },
    { part_no: "PN-1002", qty: 50, due_date: "2026-12-24" },
  ];
  it("numbers new lines and keeps known numbers through amendments", () => {
    const first = cleanLines(raw);
    expect(first.map((l) => l.line)).toEqual([1, 2]);
    expect(first[0]).toMatchObject({ qty: 100, price: 12.5, priority: "high" });
    expect(first[1]).toMatchObject({ price: null, priority: "normal" });
    // Amendment: line 1 removed, line 2 kept, one new line → number 3 (never re-uses 1).
    const amended = cleanLines([{ ...raw[1], line: 2 }, { part_no: "PN-1003", qty: 5, due_date: "2027-01-05" }], [1, 2]);
    expect(amended.map((l) => [l.line, l.part_no])).toEqual([[2, "PN-1002"], [3, "PN-1003"]]);
    // A line number the order never had is not trusted.
    expect(cleanLines([{ ...raw[0], line: 99 }], [1]).map((l) => l.line)).toEqual([2]);
  });
  it("rejects bad lines", () => {
    expect(() => cleanLines([])).toThrow(/at least one line/);
    expect(() => cleanLines([{ ...raw[0], qty: 0 }])).toThrow(/quantity/);
    expect(() => cleanLines([{ ...raw[0], qty: 2.5 }])).toThrow(/whole number/);
    expect(() => cleanLines([{ ...raw[0], due_date: "2026-02-30" }])).toThrow(/due date/);
    expect(() => cleanLines([{ ...raw[0], priority: "asap" }])).toThrow(/Priority/);
    expect(() => cleanMoney("1.234", "Price")).toThrow(/2 decimals/);
  });
  it("adds up order value from pieces × price", () => {
    expect(orderValue([{ qty: 100, price: 12.5 }, { qty: 3, price: null }])).toBe(1250);
  });
});

describe("dispatched pieces and the balance", () => {
  const lines = [
    { line: 1, part_no: "PN-1001", qty: 100, due_date: "2026-12-20" },
    { line: 2, part_no: "pn-1001", qty: 50, due_date: "2026-12-10" },
    { line: 3, part_no: "PN-1002", qty: 40, due_date: "2026-12-15" },
  ];
  it("gives a part's dispatched pieces to its lines in due-date order", () => {
    const m = allocateDispatched(lines, { "PN-1001": 80, "PN-1002": 0 });
    expect(m.get(2)).toBe(50); // due first, filled first
    expect(m.get(1)).toBe(30);
    expect(m.get(3)).toBe(0);
  });
  it("shows an over-dispatch on the last line instead of losing it", () => {
    const m = allocateDispatched(lines, { "PN-1001": 170 });
    expect(m.get(2)).toBe(50);
    expect(m.get(1)).toBe(120);
    expect(lineBalance(100, 120)).toBe(0);
  });
  it("keeps the whole quantity due when dispatches aren't known", () => {
    expect(lineBalance(100, null)).toBe(100);
    expect(lineBalance(100, 30)).toBe(70);
  });
  it("sorts lines into overdue, due soon and later", () => {
    expect(dueBucket("2026-12-09", "2026-12-10", 7)).toBe("overdue");
    expect(dueBucket("2026-12-10", "2026-12-10", 7)).toBe("due_soon");
    expect(dueBucket("2026-12-16", "2026-12-10", 7)).toBe("due_soon");
    expect(dueBucket("2026-12-17", "2026-12-10", 7)).toBe("later");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("delivery schedules", () => {
  it("splits a line into dates, never more pieces than the line", () => {
    expect(cleanSchedule([{ date: "2026-12-20", qty: "30" }, { date: "2026-12-13", qty: 20 }, { date: "", qty: "" }], 50)).toEqual([
      { date: "2026-12-13", qty: 20 },
      { date: "2026-12-20", qty: 30 },
    ]);
    expect(() => cleanSchedule([{ date: "2026-12-20", qty: 60 }], 50)).toThrow(/60 pieces/);
    expect(() => cleanSchedule([{ date: "2026-12-20", qty: 1 }, { date: "2026-12-20", qty: 2 }], 50)).toThrow(/twice/);
  });
});

describe("CSV", () => {
  it("parses quotes, commas and line breaks", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","he said ""hi"""\n"multi\nline",2\n\n')).toEqual([
      ["a", "b"],
      ["x, y", 'he said "hi"'],
      ["multi\nline", "2"],
    ]);
  });
  it("writes CSV that round-trips and defuses formulas", () => {
    const csv = toCsv([{ a: "=SUM(A1)", b: "x,y" }], [{ key: "a", label: "A" }, { key: "b", label: "B" }]);
    expect(parseCsv(csv)).toEqual([["A", "B"], ["'=SUM(A1)", "x,y"]]);
  });
  it("groups import rows into one order per customer and PO", () => {
    const t = parseCsv(
      [
        "Customer,PO No,Part No,Qty,Price,Due Date,Priority",
        "acme,PO-1,PN-1001,100,12.5,2026-12-20,high",
        "ACME,PO-1,PN-1002,50,,2026-12-24,",
        "ACME,PO-2,PN-1001,10,,2026-12-30,",
        "BETA,,PN-1003,0,,2026-12-30,",
        "BETA,,PN-1003,5,,2026-13-01,",
      ].join("\n"),
    );
    const { orders, errors } = groupImport(t);
    expect(orders.map((o) => [o.customer, o.po_no, o.lines.length])).toEqual([["ACME", "PO-1", 2], ["ACME", "PO-2", 1]]);
    expect(errors.map((e) => e.row)).toEqual([5, 6]);
  });
  it("names missing columns", () => {
    expect(groupImport(parseCsv("customer,part_no\nA,B")).errors[0].error).toMatch(/qty/);
  });
});

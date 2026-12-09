import { describe, expect, it } from "vitest";
import { approvalGaps, changedFields, cleanLimits, cleanPartData, cleanPartNo, cleanRoute, DEFAULT_ROUTE, nextRev, parseTable, partKey } from "./model";

describe("nextRev", () => {
  it("counts letters A..Z then AA", () => {
    expect(nextRev("", "letters")).toBe("A");
    expect(nextRev("A", "letters")).toBe("B");
    expect(nextRev("Z", "letters")).toBe("AA");
    expect(nextRev("AZ", "letters")).toBe("BA");
    expect(nextRev("ZZ", "letters")).toBe("AAA");
  });
  it("counts numbers", () => {
    expect(nextRev("", "numbers")).toBe("1");
    expect(nextRev("9", "numbers")).toBe("10");
  });
});

describe("part numbers", () => {
  it("keeps the typed form and compares case-insensitively", () => {
    expect(cleanPartNo("  pn-10  01 ")).toBe("pn-10 01");
    expect(partKey("pn-1001")).toBe(partKey("PN-1001"));
  });
  it("refuses empty and odd characters", () => {
    expect(() => cleanPartNo("")).toThrow(/required/);
    expect(() => cleanPartNo("PN;1")).toThrow();
  });
});

describe("part data", () => {
  const base = { description: "Bracket", category: "General", net_wt: "4.2", gross_wt: "5", route: DEFAULT_ROUTE };
  it("cleans numbers and keeps route in plant order without duplicates", () => {
    const d = cleanPartData({ ...base, route: [{ op: "pouring" }, { op: "moulding" }, { op: "pouring" }, { op: "bogus" }] }, ["General"]);
    expect(d.net_wt).toBe(4.2);
    expect(d.route.map((s) => s.op)).toEqual(["pouring", "moulding"]);
    expect(cleanRoute([{ op: "moulding", outsourced: 1 }])[0].outsourced).toBe(true);
  });
  it("refuses gross below net, unknown category, missing description", () => {
    expect(() => cleanPartData({ ...base, gross_wt: 3 }, ["General"])).toThrow(/Gross/);
    expect(() => cleanPartData({ ...base, category: "X" }, ["General"])).toThrow(/Category/);
    expect(() => cleanPartData({ ...base, description: "" }, ["General"])).toThrow(/Description/);
  });
  it("lists what's missing before approval", () => {
    const d = cleanPartData({ description: "x", category: "General", route: [] }, ["General"]);
    expect(approvalGaps(d)).toEqual(["material grade", "net weight", "gross casting weight", "process route"]);
  });
  it("reports changed fields", () => {
    const a = cleanPartData(base, ["General"]);
    const b = { ...a, net_wt: 4.5 };
    expect(changedFields(a, b)).toEqual(["net_wt"]);
    expect(changedFields(null, b).length).toBe(9);
  });
});

describe("chemistry", () => {
  it("drops empty elements and checks min <= max", () => {
    expect(cleanLimits({ C: { min: "3.4", max: "3.8" }, Si: { min: "", max: "" } })).toEqual({ C: { min: 3.4, max: 3.8 } });
    expect(() => cleanLimits({ C: { min: 4, max: 3 } })).toThrow(/minimum/);
  });
});

describe("parseTable", () => {
  it("reads CSV and TSV with quotes and normalises headers", () => {
    expect(parseTable('Part No,Description\nPN-1,"Bracket, left"\n')).toEqual([{ part_no: "PN-1", description: "Bracket, left" }]);
    expect(parseTable("part_no\tnet_wt\nPN-2\t4")).toEqual([{ part_no: "PN-2", net_wt: "4" }]);
  });
});

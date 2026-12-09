import { describe, expect, it } from "vitest";
import { filterParts, parsePc, type Part } from "./parts";

const P = (id: string, customer: string, part_no: string, part_name: string): Part => ({ id, customer, part_no, part_name, mould_no: "" });
const parts = [P("1", "CUST-A", "1001 2002 3003", "ARTICULATION STOPPER"), P("2", "CUST-B", "PA00101", "TOOTH ADAPTER"), P("3", "CUST-B", "PA00202", "ADAPTER")];

describe("filterParts", () => {
  it("returns everything for an empty search", () => expect(filterParts(parts, "")).toHaveLength(3));
  it("matches part numbers ignoring spaces", () => expect(filterParts(parts, "100120023003").map((p) => p.id)).toEqual(["1"]));
  it("matches every word across name and customer", () => expect(filterParts(parts, "cust-b adapter").map((p) => p.id)).toEqual(["2", "3"]));
  it("returns nothing when no part matches", () => expect(filterParts(parts, "zzz")).toEqual([]));
});

describe("parsePc", () => {
  it("reads saved pattern-change JSON and tolerates bad input", () => {
    expect(parsePc('{"new_part_no":"P2"}')?.new_part_no).toBe("P2");
    expect(parsePc("not json")).toBeNull();
    expect(parsePc("")).toBeNull();
  });
});

import { decodeParts, encodeParts } from "./parts";
describe("encode/decode parts", () => {
  it("round-trips several parts", () => {
    const l = [{ part_no: "A1", part_name: "Arm" }, { part_no: "B2", part_name: "Hub" }];
    const e = encodeParts(l);
    expect(decodeParts(e.part_no, e.part_name)).toEqual(l);
    expect(decodeParts("", "")).toEqual([]);
  });
});

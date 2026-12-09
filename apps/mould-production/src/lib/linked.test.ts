import { describe, expect, it } from "vitest";
import { cavitiesByPart, estimatePieces, mergeParts } from "../../functions/_shared/linked";

describe("mergeParts", () => {
  const local = [{ id: "1", part_no: "PN-1", part_name: "Local name", customer: "A", mould_no: "M1" }];
  it("keeps local parts and adds only new linked ones, read-only", () => {
    const m = mergeParts(local, [
      { part_no: "pn-1", part_name: "From 02", customer: "B" },
      { part_no: "PN-2", part_name: "Cover", customer: "C" },
      { part_no: "", part_name: "blank", customer: "" },
    ]);
    expect(m).toHaveLength(2);
    expect(m[0]).toBe(local[0]);
    expect(m[1]).toMatchObject({ id: "product:PN-2", part_no: "PN-2", source: "product", mould_no: "" });
  });
  it("changes nothing when not linked", () => {
    expect(mergeParts(local, [])).toEqual(local);
  });
});

describe("estimated pieces", () => {
  const cav = cavitiesByPart([
    { pattern_code: "PT-1", layout: [{ part_no: "PN-1", cavities: 4 }, { part_no: "PN-2", cavities: 2 }] },
    { pattern_code: "PT-2", layout: [{ part_no: "pn-1", cavities: 4 }] },
    { pattern_code: "PT-3", layout: [{ part_no: "PN-2", cavities: 3 }, { part_no: "PN-3", cavities: 0 }] },
  ]);
  it("uses the cavity count when every layout agrees", () => {
    expect(cav["PN-1"]).toEqual({ cavities: 4, patterns: ["PT-1", "PT-2"] });
    expect(estimatePieces("pn-1", 100, cav)).toBe(400);
  });
  it("gives no estimate when layouts differ or the part has none", () => {
    expect(cav["PN-2"].cavities).toBeNull();
    expect(estimatePieces("PN-2", 100, cav)).toBeNull();
    expect(estimatePieces("PN-9", 100, cav)).toBeNull();
    expect(cav["PN-3"]).toBeUndefined();
  });
});

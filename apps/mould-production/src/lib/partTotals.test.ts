import { describe, expect, it } from "vitest";
import { aggregatePartMoulds } from "../../functions/_shared/partmoulds";

describe("aggregatePartMoulds", () => {
  it("sums moulds per part and tracks dates", () => {
    const r = aggregatePartMoulds([
      { date: "2025-08-02", moulds: 10, part_no: "A", part_name: "Alpha" },
      { date: "2025-08-01", moulds: 5, part_no: "A", part_name: "Alpha" },
      { date: "2025-08-01", moulds: 0, part_no: "B", part_name: "Beta" },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ part_no: "A", total_moulds: 15, hours_run: 2, first_date: "2025-08-01", last_date: "2025-08-02" });
  });
  it("splits multi-part hours with remainder to the first", () => {
    const r = aggregatePartMoulds([{ date: "d", moulds: 7, part_no: "A | B", part_name: "a | b" }]);
    expect(r.find((x) => x.part_no === "A")?.total_moulds).toBe(4);
    expect(r.find((x) => x.part_no === "B")?.total_moulds).toBe(3);
  });
});

describe("recorded split", () => {
  it("uses per-part moulds when they add up", () => {
    const r = aggregatePartMoulds([{ date: "d", moulds: 7, part_no: "A | B", part_name: "a | b", part_split: "[1,6]" }]);
    expect(r.find((x) => x.part_no === "A")?.total_moulds).toBe(1);
    expect(r.find((x) => x.part_no === "B")?.total_moulds).toBe(6);
  });
  it("falls back to equal split when the record doesn't add up", () => {
    const r = aggregatePartMoulds([{ date: "d", moulds: 7, part_no: "A | B", part_name: "a | b", part_split: "[1,2]" }]);
    expect(r.find((x) => x.part_no === "A")?.total_moulds).toBe(4);
  });
});

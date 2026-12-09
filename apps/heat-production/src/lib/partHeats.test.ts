import { describe, expect, it } from "vitest";
import { heatsByPart } from "./partHeats";
import type { Entry } from "./furnace";

const e = (part_no: string, heats: number) => ({ id: part_no + heats, ts: "2026-01-01T08:00", furnace: "F1", part_no, heats }) as unknown as Entry;

describe("heatsByPart", () => {
  it("totals heats per part and counts parts", () => {
    const r = heatsByPart([e("A", 2), e("A", 1), e("B", 2), e("C", 0)]);
    expect(r.totalHeats).toBe(5);
    expect(r.partCount).toBe(2);
    expect(r.rows[0]).toMatchObject({ part: "A", heats: 3, entries: 2 });
  });
  it("counts multi-part entries under each part but once in the total", () => {
    const r = heatsByPart([e("A | B", 2)]);
    expect(r.totalHeats).toBe(2);
    expect(r.rows.map((x) => x.part)).toEqual(["A", "B"]);
    expect(r.rows[0].heats).toBe(2);
  });
});

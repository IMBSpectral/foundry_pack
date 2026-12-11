import { describe, expect, it } from "vitest";
import { emptyCtx, entryLines, fromPatterns, heatTonnage, normPart, partsFromProduct, tonnageOf, unitsOf, type TonCtx, type TonEntry } from "./tonnage";
import { ctxFromReply, notReadyText } from "./tonnage";

// Made-up parts. PN-L and PN-R are made together in one mould (pattern PT-LR), 2 cavities each.
const product = [
  { part_no: "PN-L 100", description: "Left", material_code: "GRADE-1", gross_wt: 10, net_wt: 9 },
  { part_no: "PN-R 100", description: "Right", material_code: "GRADE-1", gross_wt: 12, net_wt: 11 },
  { part_no: "PN-S1", description: "Single", material_code: "GRADE-2", gross_wt: null, net_wt: 9 },
  { part_no: "PN-NW", description: "No weight", material_code: "GRADE-2", gross_wt: null, net_wt: null },
];
const patterns = [
  { pattern_code: "PT-LR", pair_group_id: "PG-PT-LR", layout: [{ part_no: "PN-L 100", cavities: 2 }, { part_no: "PN-R 100", cavities: 2 }] },
  { pattern_code: "PT-S1", pair_group_id: null, layout: [{ part_no: "PN-S1", cavities: 1 }] },
  { pattern_code: "PT-NW-A", layout: [{ part_no: "PN-NW", cavities: 1 }] },
  { pattern_code: "PT-NW-B", layout: [{ part_no: "PN-NW", cavities: 3 }] },
];
const ctx = (withPatterns = true): TonCtx => {
  const c = emptyCtx();
  c.parts = partsFromProduct(product);
  if (withPatterns) Object.assign(c, fromPatterns(patterns));
  c.customerOf = (p) => (p.startsWith("PN-S") ? "Customer B" : "Customer A");
  return c;
};
const e = (o: Partial<TonEntry>): TonEntry => ({ ts: "2026-12-01T10:00", furnace: "F1", heats: 1, part_no: "", moulds: 0, ...o });

describe("masters", () => {
  it("matches part numbers with and without spaces, in any case", () => {
    expect(normPart("pn-l 100")).toBe(normPart("PN-L100"));
  });
  it("takes the gross weight, or the net weight when there is no gross", () => {
    const p = partsFromProduct(product);
    expect(p.get(normPart("PN-L 100"))?.weight_kg).toBe(10);
    expect(p.get(normPart("PN-S1"))?.weight_kg).toBe(9);
    expect(p.get(normPart("PN-NW"))?.weight_kg).toBeNull();
    expect(p.get(normPart("PN-L 100"))?.grade).toBe("GRADE-1");
  });
  it("reads cavities and the parts made together from the patterns", () => {
    const { cavities, pairs } = fromPatterns(patterns);
    expect(cavities.get(normPart("PN-L 100"))).toBe(2);
    expect(cavities.get(normPart("PN-NW"))).toBeNull(); // layouts disagree
    expect(pairs.codeOf.get(normPart("PN-R 100"))).toBe("PG-PT-LR");
    expect(pairs.codeOf.has(normPart("PN-S1"))).toBe(false);
    expect(unitsOf(pairs, ["PN-L 100", "PN-R 100", "PN-S1"])).toEqual([["PN-L 100", "PN-R 100"], ["PN-S1"]]);
  });
});

describe("tonnage", () => {
  it("moulds × cavities × weight for one part", () => {
    const x = entryLines(e({ part_no: "PN-S1", moulds: 10 }), ctx());
    expect(x.lines[0].primary).toBeCloseTo(0.09); // 10 × 1 × 9 kg
    expect(x.lines[0].basic).toBeCloseTo(0.09);
    expect(x.lines[0].pieces).toBe(10);
  });
  it("parts made together share one mould: both parts count the moulds", () => {
    const x = entryLines(e({ part_no: "PN-L 100 | PN-R 100", moulds: 10 }), ctx());
    expect(x.moulds).toBe(10);
    expect(x.lines.map((l) => l.moulds)).toEqual([10, 10]);
    expect(x.lines.map((l) => l.pieces)).toEqual([20, 20]);
    expect(x.lines.reduce((a, l) => a + l.primary, 0)).toBeCloseTo(0.44); // 10 × 2 × (10 + 12) kg
    expect(x.lines.reduce((a, l) => a + l.basic, 0)).toBeCloseTo(0.22);
  });
  it("moulds are shared equally between units, a pair being one unit", () => {
    const x = entryLines(e({ part_no: "PN-L 100 | PN-R 100 | PN-S1", moulds: 11 }), ctx());
    expect(x.moulds).toBe(11);
    expect(x.lines.map((l) => l.moulds)).toEqual([6, 6, 5]);
  });
  it("without Pattern & Tooling every part is 1 cavity and not paired", () => {
    const x = entryLines(e({ part_no: "PN-L 100 | PN-R 100", moulds: 10 }), ctx(false));
    expect(x.lines.map((l) => l.moulds)).toEqual([5, 5]);
    expect(x.noCavity).toEqual(["PN-L 100", "PN-R 100"]);
  });
  it("reports parts with no weight and adds up by day, furnace, customer and grade", () => {
    const r = tonnageOf([e({ part_no: "PN-S1", moulds: 100 }), e({ part_no: "PN-NW", moulds: 5, furnace: "F3" }), e({ part_no: "PN-L 100 | PN-R 100", moulds: 1, ts: "2026-12-02T09:00" })], ctx());
    expect(r.total.primary).toBeCloseTo(0.9 + 0.044);
    expect(r.byDay.get("2026-12-01")?.primary).toBeCloseTo(0.9);
    expect(r.byFurnace.get("F1")?.primary).toBeCloseTo(0.944);
    expect(r.byCustomer.get("Customer B")?.primary).toBeCloseTo(0.9);
    expect(r.byGrade.get("GRADE-1")?.primary).toBeCloseTo(0.044);
    expect(r.byMonth.get("2026-12")?.moulds).toBe(106);
    expect(Array.from(r.missing)).toEqual(["PN-NW"]);
    expect(Array.from(r.noCavity)).toEqual(["PN-NW"]);
  });
  it("ignores entries with no moulds or no parts", () => {
    expect(entryLines(e({ part_no: "PN-S1", moulds: 0 }), ctx()).lines).toHaveLength(0);
    expect(entryLines(e({ part_no: "", moulds: 5 }), ctx()).lines).toHaveLength(0);
  });
});

describe("heat feed (strict)", () => {
  it("sends weight in kg and the grade when every part is known", () => {
    expect(heatTonnage(e({ part_no: "PN-L 100 | PN-R 100", moulds: 10 }), ctx())).toEqual({ grade: "GRADE-1", weight_kg: 440, moulds: 10, pieces: 40, missing: [] });
  });
  it("sends null weight, never a wrong figure, when a part has no weight or no single cavity count", () => {
    const h = heatTonnage(e({ part_no: "PN-NW", moulds: 4 }), ctx());
    expect(h.weight_kg).toBeNull();
    expect(h.grade).toBe("GRADE-2");
    expect(h.missing).toEqual(["PN-NW"]);
  });
  it("keeps the grade but not the weight without Pattern & Tooling", () => {
    const h = heatTonnage(e({ part_no: "PN-S1", moulds: 4 }), ctx(false));
    expect(h).toMatchObject({ grade: "GRADE-2", weight_kg: null, pieces: null });
  });
  it("sends no grade when the parts disagree or a part is unknown", () => {
    expect(heatTonnage(e({ part_no: "PN-L 100 | PN-S1", moulds: 2 }), ctx()).grade).toBeNull();
    expect(heatTonnage(e({ part_no: "PN-X", moulds: 2 }), ctx())).toMatchObject({ grade: null, weight_kg: null, missing: ["PN-X"] });
  });
  it("sends nulls when Product & Engineering is not linked", () => {
    expect(heatTonnage(e({ part_no: "PN-S1", moulds: 4 }), null)).toEqual({ grade: null, weight_kg: null, moulds: null, pieces: null, missing: [] });
  });
});

describe("browser masters", () => {
  const ok = { linked: true, error: null };
  it("needs Product & Engineering; Pattern & Tooling is optional", () => {
    expect(ctxFromReply(null)).toBeNull();
    expect(ctxFromReply({ product: { linked: false, error: null }, pattern: ok, parts: [], patterns: [] })).toBeNull();
    expect(ctxFromReply({ product: { linked: true, error: "down" }, pattern: ok, parts: [], patterns: [] })).toBeNull();
    const c = ctxFromReply({ product: ok, pattern: { linked: false, error: null }, parts: product, patterns });
    expect(c?.parts.size).toBe(4);
    expect(c?.cavities.size).toBe(0);
  });
  it("says why there is no tonnage", () => {
    expect(notReadyText({ loaded: false, error: "", product: ok })).toMatch(/Loading/);
    expect(notReadyText({ loaded: true, error: "", product: { linked: false, error: null } })).toMatch(/Not connected/);
    expect(notReadyText({ loaded: true, error: "", product: ok })).toBe("");
  });
});

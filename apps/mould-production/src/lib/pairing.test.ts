import { describe, expect, it } from "vitest";
import {
  cleanCavity, cleanPairCode, hourPair, nextPairCode, pairMap, pairProblem, pairSelection, pairTotals, partKey, resolvePairing, toLocalPair,
  type KnownPart, type LocalPair, type PatternLayout,
} from "../../functions/_shared/pairing";
import { aggregatePartMoulds } from "../../functions/_shared/partmoulds";
import { buildMouldEc2, mouldsByDayPair, mouldsByDayPart } from "../../functions/_shared/summary";
import { togglePart } from "./pairPick";

// Generic test parts only.
const known: KnownPart[] = [
  { part_no: "P-100", part_name: "Bracket LH", customer: "Customer 1" },
  { part_no: "P-101", part_name: "Bracket RH", customer: "Customer 1" },
  { part_no: "P-200", part_name: "Housing" },
  { part_no: "P-300", part_name: "Cover A" },
  { part_no: "P-301", part_name: "Cover B" },
  { part_no: "P-400", part_name: "Plate" },
];
const lp = (part_no: string, pair_code = "", cavity = 1): LocalPair => ({ part_no, pair_code, cavity });
const layouts: PatternLayout[] = [
  { pattern_code: "PT-1", pair_group_id: "PG-PT-1", layout: [{ part_no: "p-100", cavities: 2 }, { part_no: "P-101 ", cavities: 2 }] },
  { pattern_code: "PT-2", pair_group_id: null, layout: [{ part_no: "P-200", cavities: 4 }] },
];

describe("cleaning", () => {
  it("validates cavities and cleans pair codes", () => {
    expect(cleanCavity("2")).toBe(2);
    expect(cleanCavity(0)).toBeNull();
    expect(cleanCavity(1.5)).toBeNull();
    expect(cleanCavity(17)).toBeNull();
    expect(cleanPairCode("  pr  7 ")).toBe("PR 7");
    expect(toLocalPair({ part_no: " X ", cavity: null }).cavity).toBe(1);
    expect(partKey(" ab-1 ")).toBe("AB-1");
  });
  it("suggests the next local code", () => {
    expect(nextPairCode([])).toBe("PR-001");
    expect(nextPairCode(["PR-009", "PG-PT-1"])).toBe("PR-010");
  });
});

describe("resolvePairing", () => {
  it("uses only the local list when Pattern & Tooling isn't linked", () => {
    const p = resolvePairing(known, [lp("P-300", "PR-001", 2), lp("P-301", "PR-001", 1), lp("P-400", "PR-002")], null);
    const a = p.parts.find((x) => x.part_no === "P-300")!;
    expect(a).toMatchObject({ cavity: 2, pair: "PR-001", source: "local", status: "paired", partners: ["P-301"] });
    expect(p.parts.find((x) => x.part_no === "P-400")!.status).toBe("incomplete");
    expect(p.parts.find((x) => x.part_no === "P-200")!).toMatchObject({ cavity: null, pair: "", source: null, status: "single" });
    const g = p.groups.find((x) => x.pair_code === "PR-001")!;
    expect(g).toMatchObject({ complete: true, total_cavities: 3, source: "local" });
    expect([...pairMap(p).keys()].sort()).toEqual(["P-300", "P-301"]);
    expect(p.fromPattern).toBe(false);
  });

  it("takes pairs and cavities from Pattern & Tooling's layouts, matching part numbers case-insensitively", () => {
    const p = resolvePairing(known, [lp("P-100", "PR-009", 3), lp("P-300", "PR-001"), lp("P-301", "PR-001")], layouts);
    const lh = p.parts.find((x) => x.part_no === "P-100")!;
    expect(lh).toMatchObject({ cavity: 2, pair: "PG-PT-1", source: "pattern", patterns: ["PT-1"], status: "paired", partners: ["P-101"] });
    expect(lh.note).toMatch(/not used/);
    expect(p.parts.find((x) => x.part_no === "P-200")!).toMatchObject({ cavity: 4, pair: "", source: "pattern" });
    // Local pairs still work for parts on no layout.
    expect(p.parts.find((x) => x.part_no === "P-300")!.status).toBe("paired");
    expect(p.groups.map((g) => g.pair_code)).toEqual(["PG-PT-1", "PR-001"]);
    expect(p.groups[0]).toMatchObject({ source: "pattern", complete: true, total_cavities: 4 });
    expect(p.fromPattern).toBe(true);
  });

  it("makes a pair group from a layout with no Pair Group ID, and ignores local PG- codes", () => {
    const p = resolvePairing([], [lp("Q-1", "PG-X")], [{ pattern_code: "PT-9", layout: [{ part_no: "Q-2", cavities: 1 }, { part_no: "Q-3", cavities: 3 }] }]);
    expect(p.parts.find((x) => x.part_no === "Q-2")!.pair).toBe("PG-PT-9");
    expect(p.parts.find((x) => x.part_no === "Q-1")!.pair).toBe("");
  });

  it("does not guess when a part is on two pair patterns or has different cavities", () => {
    const two: PatternLayout[] = [
      { pattern_code: "A", pair_group_id: "PG-A", layout: [{ part_no: "X", cavities: 1 }, { part_no: "Y", cavities: 1 }] },
      { pattern_code: "B", pair_group_id: "PG-B", layout: [{ part_no: "X", cavities: 2 }, { part_no: "Z", cavities: 2 }] },
    ];
    const p = resolvePairing([], [], two);
    const x = p.parts.find((r) => r.part_no === "X")!;
    expect(x.pair).toBe("");
    expect(x.cavity).toBeNull();
    expect(x.note).toMatch(/2 pair patterns/);
    // X is not counted as paired, so an hour of X + Y is split by hand.
    expect(pairMap(p).has("X")).toBe(false);
    expect(hourPair(["X", "Y"], pairMap(p))).toBe("");
  });
});

describe("pairProblem", () => {
  const rows = [lp("A", "PR-001"), lp("B", "PR-001")];
  it("refuses a third part and Pattern & Tooling's codes", () => {
    expect(pairProblem(rows, "C", "PR-001")).toContain("at most 2");
    expect(pairProblem(rows, "b ", "PR-001")).toBe("");
    expect(pairProblem(rows, "C", "")).toBe("");
    expect(pairProblem(rows, "C", "PG-PT-1")).toMatch(/Pattern & Tooling/);
  });
});

describe("counting moulds with pairs", () => {
  const p = resolvePairing(known, [lp("P-300", "PR-001", 2), lp("P-301", "PR-001", 1)], layouts);
  const pairOf = pairMap(p);
  const rows = [
    { date: "2026-01-05", slot: 0, moulds: 10, part_no: "P-100 | P-101", part_name: "Bracket LH | Bracket RH" },
    { date: "2026-01-05", slot: 1, moulds: 6, part_no: "P-100", part_name: "Bracket LH" },
    { date: "2026-01-05", slot: 2, moulds: 8, part_no: "P-200 | P-400", part_name: "Housing | Plate", part_split: "[5,3]" },
    { date: "2026-01-06", slot: 0, moulds: 4, part_no: "p-300 | P-301", part_name: "Cover A | Cover B" },
  ];

  it("finds an hour run by one pair", () => {
    expect(hourPair(["P-100", "P-101"], pairOf)).toBe("PG-PT-1");
    expect(hourPair(["P-100"], pairOf)).toBe("");
    expect(hourPair(["P-100", "P-300"], pairOf)).toBe("");
    expect(hourPair(["P-100", "P-101"], undefined)).toBe("");
  });

  it("gives each part of a pair the hour's full moulds; other hours keep their split", () => {
    const t = new Map(aggregatePartMoulds(rows, pairOf).map((a) => [a.part_no, a.total_moulds]));
    expect(t.get("P-100")).toBe(16);
    expect(t.get("P-101")).toBe(10);
    expect(t.get("P-200")).toBe(5);
    expect(t.get("P-400")).toBe(3);
    expect(t.get("p-300")).toBe(4);
    expect(t.get("P-301")).toBe(4);
    // Without the pairing the old equal split is used.
    expect(new Map(aggregatePartMoulds(rows).map((a) => [a.part_no, a.total_moulds])).get("P-101")).toBe(5);
  });

  it("works out pair-wise totals, pieces and the balance gap", () => {
    const per = new Map(aggregatePartMoulds(rows, pairOf).map((a) => [partKey(a.part_no), a.total_moulds]));
    const t = pairTotals(rows, p, per);
    const br = t.find((x) => x.pair_code === "PG-PT-1")!;
    expect(br).toMatchObject({ moulds: 10, hours: 1, total_cavities: 4, pair_pieces: 40, estimated_pieces: 52, pieces_gap: 12 });
    expect(br.parts.map((x) => x.estimated_pieces)).toEqual([32, 20]);
    const cv = t.find((x) => x.pair_code === "PR-001")!;
    expect(cv).toMatchObject({ moulds: 4, pair_pieces: 12, pieces_gap: 4 });
  });

  it("serves pair-aware reads and EC2 facts", () => {
    const day = mouldsByDayPart(rows, p).filter((r) => r.date === "2026-01-05");
    expect(day.find((r) => r.part_no === "P-101")!.moulds).toBe(10);
    const pairs = mouldsByDayPair(rows, p);
    expect(pairs).toEqual([
      { date: "2026-01-05", pair_code: "PG-PT-1", source: "pattern", moulds: 10, estimated_pieces: 40, parts: [
        { part_no: "P-100", cavities: 2, moulds: 16, estimated_pieces: 32 },
        { part_no: "P-101", cavities: 2, moulds: 10, estimated_pieces: 20 },
      ] },
      { date: "2026-01-06", pair_code: "PR-001", source: "local", moulds: 4, estimated_pieces: 12, parts: [
        { part_no: "P-300", cavities: 2, moulds: 4, estimated_pieces: 8 },
        { part_no: "P-301", cavities: 1, moulds: 4, estimated_pieces: 4 },
      ] },
    ]);
    const nowMs = Date.parse("2026-01-05T10:00:00Z"); // 15:30 plant time (UTC+5:30), production day 2026-01-05
    const base = { nowMs, tz: 330, target: 10, lunch: [], goLiveMs: 0, weekOff: false, rows };
    const ec2 = buildMouldEc2({ ...base, pairing: p });
    expect(ec2.facts.moulds_by_pair).toEqual([{ key: "PG-PT-1", value: 10, pieces: 40 }]);
    expect(ec2.facts.moulds_by_part.find((x) => x.key === "P-101")!.value).toBe(10);
    expect(buildMouldEc2(base).facts.moulds_by_pair).toBeUndefined();
  });
});

describe("picking parts in the hourly entry", () => {
  const p = resolvePairing(known, [], layouts);
  const pairOf = pairMap(p);
  const parts = known.map((k, i) => ({ id: String(i), customer: k.customer ?? "", part_no: k.part_no, part_name: k.part_name ?? "", mould_no: "" }));
  it("selects the whole pair and removes it together", () => {
    expect(pairSelection("P-101", p)).toEqual(["P-101", "P-100"]);
    expect(pairSelection("P-200", p)).toEqual(["P-200"]);
    const on = togglePart([], { part_no: "P-100", part_name: "Bracket LH" }, p, parts, pairOf);
    expect(on.map((x) => x.part_no)).toEqual(["P-100", "P-101"]);
    expect(on[1].part_name).toBe("Bracket RH");
    expect(togglePart(on, { part_no: "P-101", part_name: "Bracket RH" }, p, parts, pairOf)).toEqual([]);
    const single = togglePart([], { part_no: "P-200", part_name: "Housing" }, p, parts, pairOf);
    expect(single).toHaveLength(1);
    expect(togglePart(single, { part_no: "P-200", part_name: "Housing" }, p, parts, pairOf)).toEqual([]);
  });
});

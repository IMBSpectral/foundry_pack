import { describe, expect, it } from "vitest";
import { cleanCode, dayConfig, emptySnapshot, genealogy, genealogyOut, indexSnapshot, productionDate, search, toCsv, windows, wipByStage, type Snapshot } from "./model";

const TODAY = "2026-12-10";

function snap(): Snapshot {
  return {
    ...emptySnapshot(),
    pours: [
      { pour_id: "PR-20261201-001", date: "2026-12-01", heat_no: "H-4001", pattern_code: "PT-101", pair_group_id: "PG-PT-101", moulds_poured: 50, lines: [{ part_no: "PN-1001", cavities: 2, estimated_pieces: 100 }, { part_no: "PN-1002", cavities: 1, estimated_pieces: 50 }] },
      { pour_id: "PR-20261205-001", date: "2026-12-05", heat_no: "H-4002", pattern_code: "PT-102", pair_group_id: null, moulds_poured: 20, lines: [{ part_no: "PN-1003", cavities: 2, estimated_pieces: 40 }] },
    ],
    lots: [
      { lot_id: "CL-20261201-001", date: "2026-12-01", pour_id: "PR-20261201-001", heat_no: "H-4001", pattern_code: "PT-101", pair_group_id: "PG-PT-101", part_no: "PN-1001", estimated_pieces: 100, recovered_pieces: 96, rejected_pieces: 4, status: "closed" },
      { lot_id: "CL-20261201-002", date: "2026-12-01", pour_id: "PR-20261201-001", heat_no: "H-4001", pattern_code: "PT-101", pair_group_id: "PG-PT-101", part_no: "PN-1002", estimated_pieces: 50, recovered_pieces: 48, rejected_pieces: 0, status: "closed" },
      { lot_id: "CL-20261205-001", date: "2026-12-05", pour_id: "PR-20261205-001", heat_no: "H-4002", pattern_code: "PT-102", pair_group_id: null, part_no: "PN-1003", estimated_pieces: 40, recovered_pieces: 40, rejected_pieces: 0, status: "open" },
    ],
    fettling: [
      { record_id: "FT-20261202-001", date: "2026-12-02", lot_id: "CL-20261201-001", part_no: "PN-1001", pieces_in: 96, cleaned_pieces: 94, rejected_pieces: 2 },
      { record_id: "FT-20261202-002", date: "2026-12-02", lot_id: "cl-20261201-002", part_no: "PN-1002", pieces_in: 30, cleaned_pieces: 30, rejected_pieces: 0 },
    ],
    batches: [{ batch_id: "TB-20261203-001", date: "2026-12-03", status: "done", lots: [{ lot_id: "CL-20261201-001", part_no: "PN-1001", pieces: 94 }], treated_pieces: 94 }],
    inspections: [{ inspection_id: "IL-20261204-001", date: "2026-12-04", lot_id: "CL-20261201-001", part_no: "PN-1001", stage: "After heat treatment", pieces_inspected: 94, accepted: 90, rejected: 4, rework: 0, disposition: "partial" }],
    jobs: [
      { job_id: "MJ-20261205-001", date: "2026-12-05", lot_id: "CL-20261201-001", part_no: "PN-1001", pieces_in: 60, machined_ok: 58, rejected: 2, outsourced_to: null, status: "done" },
      { job_id: "MJ-20261206-001", date: "2026-12-06", lot_id: "CL-20261201-001", part_no: "PN-1001", pieces_in: 30, machined_ok: 0, rejected: 0, outsourced_to: "Acme Machining", status: "sent" },
    ],
    // Dispatch's shape: 58 received, 40 dispatched, so 18 on hand (pieces) and 18 available.
    fg: [{ fg_lot_id: "FG-20261207-001", part_no: "PN-1001", pieces: 18, available: 18, received: 58, adjusted: 0, dispatched: 40, reserved: 0, on_hand: 18, inspection_id: "IL-20261204-001" }],
    dispatches: [{ dispatch_id: "DN-2026-0007", date: "2026-12-08", part_no: "PN-1001", pieces: 40 }],
  };
}

describe("genealogy", () => {
  it("follows a lot from heat to finished goods with each stage's pieces", () => {
    const idx = indexSnapshot(snap());
    const g = genealogy("cl-20261201-001", idx, TODAY);
    expect(g.found).toBe(true);
    expect(g.heat_no).toBe("H-4001");
    expect(g.records.map((r) => `${r.stage}:${r.ref}:${r.pieces_in}->${r.pieces_out}`)).toEqual([
      "pour_estimate:PR-20261201-001:null->100",
      "recovery:CL-20261201-001:100->96",
      "fettling:FT-20261202-001:96->94",
      "treatment:TB-20261203-001:94->94",
      "inspection:IL-20261204-001:94->90",
      "machining:MJ-20261205-001:60->58",
      "machining:MJ-20261206-001:30->null",
      "fg:FG-20261207-001:58->40",
    ]);
    expect(g.records[0].estimate).toBe(true);
    expect(g.flags).toEqual([]);
    // WIP: 30 pieces at the vendor (in process at machining), 0 waiting elsewhere.
    expect(g.wip).toBe(30);
    expect(g.wip_stage).toBe("machining");
    expect(g.fg_available).toBe(18);
    expect(g.dispatched).toBe(40);
    const out = genealogyOut(g);
    expect(Object.keys(out)).toEqual(["lot_id", "part_no", "heat_no", "pour_id", "pattern_code", "stages"]);
    expect(Object.keys(out.stages[0])).toEqual(["stage", "ref", "date", "pieces_in", "pieces_out"]);
  });

  it("flags a stage with more out than in, and more taken than came out", () => {
    const s = snap();
    s.fettling![0] = { ...s.fettling![0], cleaned_pieces: 99, rejected_pieces: 0 };
    s.inspections![0] = { ...s.inspections![0], pieces_inspected: 120, accepted: 110, rejected: 10 };
    const g = genealogy("CL-20261201-001", indexSnapshot(s), TODAY);
    expect(g.flags.some((f) => f.includes("FT-20261202-001: 3 more out than in"))).toBe(true);
    expect(g.flags.some((f) => f.includes("Inspection took 120 but only 94 came out of heat treatment"))).toBe(true);
  });

  it("flags pieces unaccounted for", () => {
    const s = snap();
    s.fettling![0] = { ...s.fettling![0], cleaned_pieces: 90, rejected_pieces: 2 };
    s.batches![0].lots[0].pieces = 90;
    s.inspections![0] = { ...s.inspections![0], pieces_inspected: 90, accepted: 86, rejected: 4 };
    const g = genealogy("CL-20261201-001", indexSnapshot(s), TODAY);
    expect(g.flags).toContain("FT-20261202-001: 4 piece(s) unaccounted");
  });

  it("works for a lot only a downstream app knows (no Recovery link)", () => {
    const s = { ...snap(), lots: null, pours: null };
    const g = genealogy("CL-20261201-002", indexSnapshot(s), TODAY);
    expect(g.found).toBe(false);
    expect(g.part_no).toBe("PN-1002");
    expect(g.records.map((r) => r.stage)).toEqual(["fettling"]);
  });
});

describe("WIP by stage", () => {
  it("counts output not yet taken by the next stage, per part, with the oldest lot", () => {
    const { rows, total, lots } = wipByStage(indexSnapshot(snap()), TODAY);
    expect(rows).toEqual([
      { stage: "recovery", part_no: "PN-1002", pieces: 18, lots: 1, oldest_date: "2026-12-01", oldest_lot: "CL-20261201-002", age_days: 9 },
      { stage: "recovery", part_no: "PN-1003", pieces: 40, lots: 1, oldest_date: "2026-12-05", oldest_lot: "CL-20261205-001", age_days: 5 },
      { stage: "fettling", part_no: "PN-1002", pieces: 30, lots: 1, oldest_date: "2026-12-02", oldest_lot: "CL-20261201-002", age_days: 8 },
      { stage: "machining", part_no: "PN-1001", pieces: 30, lots: 1, oldest_date: "2026-12-06", oldest_lot: "CL-20261201-001", age_days: 4 },
    ]);
    expect(total).toBe(118);
    expect(lots).toBe(3);
  });
  it("is empty with nothing connected", () => {
    expect(wipByStage(indexSnapshot(emptySnapshot()), TODAY)).toEqual({ rows: [], total: 0, lots: 0 });
  });
});

describe("search", () => {
  const idx = indexSnapshot(snap());
  it("finds lots by lot, heat, pour, part and record IDs", () => {
    expect(search("CL-20261201-001", idx, TODAY).lots.map((l) => l.lot_id)).toEqual(["CL-20261201-001"]);
    expect(search("h-4001", idx, TODAY).lots.map((l) => l.lot_id).sort()).toEqual(["CL-20261201-001", "CL-20261201-002"]);
    expect(search("PR-20261205-001", idx, TODAY).lots.map((l) => l.lot_id)).toEqual(["CL-20261205-001"]);
    expect(search("PN-1003", idx, TODAY).lots.map((l) => l.lot_id)).toEqual(["CL-20261205-001"]);
    expect(search("MJ-20261206-001", idx, TODAY).lots[0].matched).toBe("machining job MJ-20261206-001");
    expect(search("FG-20261207-001", idx, TODAY).lots.map((l) => l.lot_id)).toEqual(["CL-20261201-001"]);
    expect(search("20261205", idx, TODAY).lots.map((l) => l.lot_id)).toEqual(["CL-20261205-001"]);
  });
  it("goes back from a dispatch to its lot and heat, by part when the dispatch doesn't name its FG lot", () => {
    const r = search("DN-2026-0007", idx, TODAY);
    expect(r.lots.map((l) => [l.lot_id, l.heat_no])).toEqual([["CL-20261201-001", "H-4001"]]);
    expect(r.lots[0].matched).toMatch(/matched by part only/);
    expect(r.note).toMatch(/doesn't name its FG lot/);
  });
  it("uses the FG lot when the dispatch names it", () => {
    const s = snap();
    s.dispatches![0].fg_lot_id = "FG-20261207-001";
    const r = search("DN-2026-0007", indexSnapshot(s), TODAY);
    expect(r.lots[0].matched).toBe("dispatch DN-2026-0007");
    expect(r.note).toBeNull();
    expect(genealogy("CL-20261201-001", indexSnapshot(s), TODAY).records.some((x) => x.stage === "dispatch")).toBe(true);
  });
  it("traces an FG lot dispatched in full (nothing on hand) to its lot, with no flags", () => {
    const s = snap();
    s.fg = [{ fg_lot_id: "FG-20261207-001", part_no: "PN-1001", pieces: 0, available: 0, received: 58, adjusted: 0, dispatched: 58, reserved: 0, on_hand: 0, inspection_id: "IL-20261204-001" }];
    s.dispatches = [{ dispatch_id: "DN-2026-0007", date: "2026-12-08", part_no: "PN-1001", pieces: 58, fg_lot_id: "FG-20261207-001" }];
    const i = indexSnapshot(s);
    expect(search("DN-2026-0007", i, TODAY).lots[0].matched).toBe("dispatch DN-2026-0007");
    const g = genealogy("CL-20261201-001", i, TODAY);
    expect(g.records.filter((x) => x.stage === "fg" || x.stage === "dispatch").map((r) => `${r.stage}:${r.pieces_in}->${r.pieces_out}`)).toEqual(["fg:58->58", "dispatch:58->58"]);
    expect(g.fg_available).toBe(0);
    expect(g.dispatched).toBe(58);
    expect(g.flags).toEqual([]);
  });
});

describe("basics", () => {
  it("production date, windows, codes and CSV", () => {
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"))).toBe("2026-12-09");
    expect(dayConfig({ day_start_hour: "x" })).toEqual({ startHour: 7, tz: 330 });
    expect(windows("2026-01-01", "2026-12-10").length).toBe(4);
    expect(() => cleanCode("", "Lot")).toThrow(/required/);
    expect(toCsv([{ a: "@x" }], [{ key: "a", label: "A" }])).toBe("A\r\n'@x\r\n");
  });
});

describe("FG reconciliation — receipt, adjustments, reservations and confirmed dispatch", () => {
  const fgId = "FG-20261207-001";
  const lotId = "CL-20261201-001";
  const movement = (adjusted: number, dispatched: number, reserved: number) => {
    const s = snap();
    const received = 58;
    const on_hand = received + adjusted - dispatched;
    s.fg = [{ fg_lot_id: fgId, part_no: "PN-1001", pieces: on_hand, available: on_hand - reserved, received, adjusted, dispatched, reserved, on_hand, inspection_id: "IL-20261204-001" }];
    s.dispatches = dispatched ? [{ dispatch_id: "DN-2026-0007", date: "2026-12-08", part_no: "PN-1001", pieces: dispatched, fg_lot_id: fgId }] : [];
    return s;
  };
  it.each([
    [1, 8, 0, 51, 51],
    [-2, 8, 0, 48, 48],
    [3, 0, 0, 61, 61],
    [0, 0, 12, 58, 46],
    [1, 8, 4, 51, 47],
    [1, 0, 0, 59, 59],
    [-58, 0, 0, 0, 0],
    [0, 58, 0, 0, 0],
  ])("adjusted %i, shipped %i, reserved %i gives on hand %i and ready %i", (adjusted, shipped, reserved, onHand, ready) => {
    const g = genealogy(lotId, indexSnapshot(movement(adjusted, shipped, reserved)), TODAY);
    expect(g).toMatchObject({ fg_on_hand: onHand, fg_reserved: reserved, fg_adjusted: adjusted, fg_available: ready, dispatched: shipped, fg_accounting_complete: true });
    expect(g.records.find((r) => r.stage === "fg")).toMatchObject({ pieces_in: 58, pieces_out: shipped });
    expect(g.flags).toEqual([]);
  });
  it("does not double-count several dispatches or multiple FG lots", () => {
    const s = movement(3, 8, 2);
    s.fg![0] = { ...s.fg![0], received: 30, on_hand: 25, pieces: 25, available: 23 };
    s.fg!.push({ ...s.fg![0], fg_lot_id: "FG-2", received: 28, adjusted: -2, dispatched: 5, reserved: 1, on_hand: 21, pieces: 21, available: 20 });
    s.dispatches = [
      { dispatch_id: "DN-1", date: TODAY, part_no: "PN-1001", fg_lot_id: fgId, pieces: 5 },
      { dispatch_id: "DN-2", date: TODAY, part_no: "PN-1001", fg_lot_id: fgId, pieces: 3 },
      { dispatch_id: "DN-2", date: TODAY, part_no: "PN-1001", fg_lot_id: "FG-2", pieces: 5 },
    ];
    const g = genealogy(lotId, indexSnapshot(s), TODAY);
    expect(g).toMatchObject({ dispatched: 13, fg_adjusted: 1, fg_reserved: 3, fg_on_hand: 46, fg_available: 43, flags: [] });
  });
  it("uses the cumulative ledger when dated dispatch history is missing", () => {
    const s = movement(-2, 8, 0);
    s.dispatches = [];
    expect(genealogy(lotId, indexSnapshot(s), TODAY)).toMatchObject({ dispatched: 8, flags: [] });
  });
  it("marks legacy cache incomplete instead of inventing shipments from corrections", () => {
    const s = movement(-2, 8, 0);
    s.fg = [{ fg_lot_id: fgId, part_no: "PN-1001", pieces: 48, available: 48, received: 58, inspection_id: "IL-20261204-001" }];
    const g = genealogy(lotId, indexSnapshot(s), TODAY);
    expect(g).toMatchObject({ dispatched: 8, fg_available: 48, fg_adjusted: null, fg_accounting_complete: false });
    expect(g.flags.join(" ")).toMatch(/Older FG snapshot/);
    s.dispatches = [];
    expect(genealogy(lotId, indexSnapshot(s), TODAY).dispatched).toBe(0);
  });
  it("flags genuine ledger or linked dispatch discrepancies, not legitimate adjustments", () => {
    const s = movement(1, 8, 0);
    s.fg![0].on_hand = 50;
    s.dispatches![0].pieces = 9;
    const g = genealogy(lotId, indexSnapshot(s), TODAY);
    expect(g.dispatched).toBe(8);
    expect(g.flags.join(" ")).toMatch(/on-hand balance/);
    expect(g.flags.join(" ")).toMatch(/exceed the FG ledger/);
  });
});

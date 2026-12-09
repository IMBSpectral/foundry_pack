import { describe, expect, it } from "vitest";
import {
  awaiting,
  boxLife,
  cleanBatch,
  cleanCoreBox,
  cleanRange,
  dayConfig,
  nextBatchId,
  partNeeds,
  productionDate,
  readiness,
  stockOf,
  toCsv,
} from "./model";

describe("core batch IDs", () => {
  it("numbers batches per production date", () => {
    expect(nextBatchId("2026-12-10", [])).toBe("CB-20261210-001");
    expect(nextBatchId("2026-12-10", ["CB-20261210-001", "CB-20261210-009", "CB-20261209-050"])).toBe("CB-20261210-010");
  });
});

describe("production date", () => {
  it("starts the day at 07:00 plant time", () => {
    // 06:59 IST on 10 Dec = 01:29 UTC → still 9 Dec
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
  });
  it("falls back to 07:00 India time", () => {
    expect(dayConfig({})).toEqual({ startHour: 7, tz: 330 });
    expect(dayConfig({ day_start_hour: "6", tz: "0" })).toEqual({ startHour: 6, tz: 0 });
  });
  it("limits ranges", () => {
    expect(cleanRange("", "", "2026-12-10")).toEqual({ from: "2026-12-10", to: "2026-12-10" });
    expect(() => cleanRange("2026-01-01", "2026-12-10", "2026-12-10", 92)).toThrow(/at most 92/);
    expect(() => cleanRange("2026-12-11", "2026-12-10", "2026-12-10")).toThrow();
  });
});

describe("core batches", () => {
  it("never passes more cores than were made", () => {
    expect(() => cleanBatch({ made: 100, ok: 95, rejected: 10, rejects: [{ reason: "Broken", qty: 10 }] })).toThrow(/more than the 100/);
  });
  it("needs reasons that add up to the rejected count", () => {
    expect(() => cleanBatch({ made: 100, ok: 90, rejected: 10, rejects: [{ reason: "Broken", qty: 4 }] })).toThrow(/add up to 4/);
    const b = cleanBatch({ made: 100, ok: 90, rejected: 10, rejects: [{ reason: "Broken", qty: 4 }, { reason: "Sand drop", qty: 6 }] });
    expect(b.rejected).toBe(10);
    expect(awaiting(b)).toBe(0);
  });
  it("takes the rejected count from the reasons when left empty, and keeps uninspected cores apart", () => {
    const b = cleanBatch({ made: 100, ok: 80, rejects: [{ reason: "Broken", qty: 5 }] });
    expect(b.rejected).toBe(5);
    expect(awaiting(b)).toBe(15);
  });
  it("checks shifts and reasons against the settings", () => {
    expect(() => cleanBatch({ made: 10, ok: 10, shift: "D" }, { shifts: ["A", "B"] })).toThrow(/Shift/);
    expect(() => cleanBatch({ made: 10, ok: 9, rejects: [{ reason: "Bad", qty: 1 }] }, { reasons: ["Broken"] })).toThrow(/Reject reason/);
  });
});

describe("core boxes", () => {
  const box = { code: "CBX-01", parts: [{ part_no: "PN-1001", cores_per_piece: 2 }], cores_per_box: 4, process: "CO2", box_life: 1000 };
  it("needs parts and a known process", () => {
    expect(cleanCoreBox(box).parts).toEqual([{ part_no: "PN-1001", cores_per_piece: 2 }]);
    expect(() => cleanCoreBox({ ...box, parts: [] })).toThrow(/at least one part/);
    expect(() => cleanCoreBox({ ...box, process: "Sand" })).toThrow(/Process/);
    expect(() => cleanCoreBox({ ...box, parts: [{ part_no: "PN-1", cores_per_piece: 1 }, { part_no: "pn-1", cores_per_piece: 1 }] })).toThrow(/twice/);
  });
  it("counts box life in shots", () => {
    expect(boxLife(10, 4, 0, 1000).shots).toBe(3);
    expect(boxLife(3600, 4, 0, 1000, 90)).toMatchObject({ shots: 900, left: 100, used_pct: 90, state: "near" });
    expect(boxLife(4000, 4, 10, 1000).state).toBe("worn");
    expect(boxLife(4000, 4, 0, null).state).toBe("untracked");
  });
});

describe("core stock", () => {
  it("is ok cores less issued and scrapped, per part and core box", () => {
    const s = stockOf(
      [
        { part_no: "PN-1001", core_box: "CBX-01", ok: 90 },
        { part_no: "pn-1001", core_box: "cbx-01", ok: 10 },
        { part_no: "PN-1002", core_box: "CBX-02", ok: 50 },
      ],
      [
        { part_no: "PN-1001", core_box: "CBX-01", qty: 30, kind: "issue" },
        { part_no: "PN-1001", core_box: "CBX-01", qty: 5, kind: "scrap" },
      ],
    );
    expect(s).toEqual([
      { part_no: "PN-1001", core_box: "CBX-01", ok: 100, issued: 30, scrapped: 5, available: 65 },
      { part_no: "PN-1002", core_box: "CBX-02", ok: 50, issued: 0, scrapped: 0, available: 50 },
    ]);
  });
});

describe("core readiness", () => {
  const layouts = [{ pattern_code: "PT-201", layout: [{ part_no: "PN-1001", cavities: 2 }, { part_no: "PN-1002", cavities: 1 }] }];
  it("counts a pair pattern's moulds once for every part of its layout", () => {
    const n = partNeeds(
      [
        { part_no: "PN-1001", pattern_code: "PT-201", planned_moulds: 40, planned_pieces: 80 },
        { part_no: "PN-1002", pattern_code: "pt-201", planned_moulds: 40, planned_pieces: 40 },
      ],
      layouts,
    );
    expect(n).toEqual([
      { part_no: "PN-1001", moulds: 40, pieces: 80, patterns: ["PT-201"], from_layout: true },
      { part_no: "PN-1002", moulds: 40, pieces: 40, patterns: ["PT-201"], from_layout: true },
    ]);
  });
  it("uses the plan's own pieces when the layout isn't known", () => {
    expect(partNeeds([{ part_no: "PN-3", pattern_code: "PT-9", planned_moulds: 10, planned_pieces: 30 }, { part_no: "PN-3", planned_moulds: 5 }], [])).toEqual([
      { part_no: "PN-3", moulds: 15, pieces: 35, patterns: ["PT-9"], from_layout: false },
    ]);
  });
  it("compares cores needed with cores in stock per core box", () => {
    const needs = [
      { part_no: "PN-1001", moulds: 40, pieces: 80, patterns: [], from_layout: true },
      { part_no: "PN-7", moulds: 5, pieces: 5, patterns: [], from_layout: false },
    ];
    const boxes = [
      { code: "CBX-01", status: "active", parts: [{ part_no: "PN-1001", cores_per_piece: 2 }] },
      { code: "CBX-02", status: "active", parts: [{ part_no: "PN-1001", cores_per_piece: 1 }] },
      { code: "CBX-OLD", status: "retired", parts: [{ part_no: "PN-1001", cores_per_piece: 1 }] },
    ];
    const stock = [
      { part_no: "PN-1001", core_box: "CBX-01", ok: 200, issued: 50, scrapped: 0, available: 150 },
      { part_no: "PN-1001", core_box: "CBX-02", ok: 100, issued: 0, scrapped: 0, available: 100 },
    ];
    expect(readiness(needs, boxes, stock)).toEqual([
      { part_no: "PN-1001", core_box: "CBX-01", moulds: 40, pieces: 80, cores_per_piece: 2, needed: 160, available: 150, short: 10, state: "short" },
      { part_no: "PN-1001", core_box: "CBX-02", moulds: 40, pieces: 80, cores_per_piece: 1, needed: 80, available: 100, short: 0, state: "ready" },
      { part_no: "PN-7", core_box: null, moulds: 5, pieces: 5, cores_per_piece: null, needed: null, available: null, short: null, state: "no_box" },
    ]);
  });
});

describe("CSV", () => {
  it("quotes formulas and commas", () => {
    expect(toCsv([{ a: "=1+1", b: "x,y" }], [{ key: "a", label: "A" }, { key: "b", label: "B" }])).toBe("A,B\r\n'=1+1,\"x,y\"\r\n");
  });
});

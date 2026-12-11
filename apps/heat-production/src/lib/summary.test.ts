import { describe, expect, it } from "vitest";
import * as F from "./furnace";
import { DEFAULT_LUNCH as APP_LUNCH } from "./lunch";
import {
  DEFAULT_LUNCH, FURNACES, LINING_EVERY, LINING_WARN, PATCH_EVERY, PATCH_WARN,
  buildHeatEc2, counters, heatsForDate, productionDate, productionDateOf, slotOf, slotStamps,
} from "../../functions/_shared/heats";
import { emptyCtx, fromPatterns, partsFromProduct, type TonCtx } from "../../functions/_shared/tonnage";

// Made-up data. Plant offset 330 min (UTC+5:30); production day starts 07:00 plant time.
const TZ = 330;
const at = (date: string, hh: number, mm = 0) => Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10), hh, mm) - TZ * 60000;
const e = (ts: string, furnace: string, heats: number, extra: Record<string, unknown> = {}) => ({ id: `${ts}-${furnace}`, ts, furnace, heat_code: heats ? `H-${ts.slice(11, 13)}${furnace}` : "", heats, hours: 1, stop_min: heats ? 0 : 30, reason: heats ? "" : "Furnace › GLD Tripping", ...extra });

describe("rules match the app", () => {
  it("uses the same furnaces, limits and default lunch", () => {
    expect(FURNACES).toEqual([...F.FURNACES]);
    expect([PATCH_EVERY, PATCH_WARN, LINING_EVERY, LINING_WARN]).toEqual([F.PATCH_EVERY, F.PATCH_WARN, F.LINING_EVERY, F.LINING_WARN]);
    expect(DEFAULT_LUNCH).toEqual(APP_LUNCH);
  });
});

describe("production day", () => {
  it("runs 07:00 to 07:00", () => {
    expect(productionDate(at("2026-03-10", 6, 59), TZ)).toBe("2026-03-09");
    expect(productionDate(at("2026-03-10", 7, 0), TZ)).toBe("2026-03-10");
    expect(productionDateOf("2026-03-01T03:00")).toBe("2026-02-28");
    expect(productionDateOf("2026-03-01T07:00")).toBe("2026-03-01");
    expect(slotOf("2026-03-01T07:00")).toBe(0);
    expect(slotOf("2026-03-02T06:00")).toBe(23);
    const s = slotStamps("2026-02-28");
    expect(s[0]).toBe("2026-02-28T07:00");
    expect(s[16]).toBe("2026-02-28T23:00");
    expect(s[17]).toBe("2026-03-01T00:00");
    expect(s[23]).toBe("2026-03-01T06:00");
  });
});

describe("heatsForDate", () => {
  const none = { grade: null, weight_kg: null, weight_basis: null, part_nos: [], moulds: null, pieces: null, missing: [] };
  it("lists heats of the production day only; grade and weight are null without Product & Engineering", () => {
    const rows = [e("2026-03-10T08:00", "F3", 1), e("2026-03-10T08:00", "F1", 1), e("2026-03-10T09:00", "F1", 0), e("2026-03-11T02:00", "F3", 1), e("2026-03-10T06:00", "F1", 1)];
    expect(heatsForDate(rows, "2026-03-10")).toEqual([
      { heat_no: "H-08F1", date: "2026-03-10", furnace: "F1", status: "completed", tapped_at: null, ...none },
      { heat_no: "H-08F3", date: "2026-03-10", furnace: "F3", status: "completed", tapped_at: null, ...none },
      { heat_no: "H-02F3", date: "2026-03-10", furnace: "F3", status: "completed", tapped_at: null, ...none },
    ]);
  });
  it("sends grade and weight from the part masters", () => {
    const rows = [
      e("2026-03-10T08:00", "F1", 1, { part_no: "PN-A | PN-B", moulds: 6 }),
      e("2026-03-10T09:00", "F3", 1, { part_no: "PN-C", moulds: 4 }),
    ];
    const r = heatsForDate(rows, "2026-03-10", ctx());
    expect(r[0]).toMatchObject({ grade: "GRADE-1", weight_kg: 6 * (2 * 5 + 1 * 8), weight_basis: "castings", part_nos: ["PN-A", "PN-B"], moulds: 6, pieces: 18, missing: [] });
    expect(r[1]).toMatchObject({ grade: "GRADE-2", weight_kg: null, weight_basis: null, moulds: 4, missing: ["PN-C"] });
  });
});

// Made-up masters: PN-A and PN-B are made together (2 + 1 cavities); PN-C has no weight.
function ctx(): TonCtx {
  const c = emptyCtx();
  c.parts = partsFromProduct([
    { part_no: "PN-A", material_code: "GRADE-1", gross_wt: 5 },
    { part_no: "PN-B", material_code: "GRADE-1", gross_wt: 8 },
    { part_no: "PN-C", material_code: "GRADE-2", gross_wt: null },
  ]);
  Object.assign(c, fromPatterns([
    { pattern_code: "PT-AB", layout: [{ part_no: "PN-A", cavities: 2 }, { part_no: "PN-B", cavities: 1 }] },
    { pattern_code: "PT-C", layout: [{ part_no: "PN-C", cavities: 1 }] },
  ]));
  return c;
}

describe("counters", () => {
  it("counts heats since the last lining and since any maintenance", () => {
    const entries = [e("2026-03-01T07:00", "F1", 1), e("2026-03-01T08:00", "F1", 1), e("2026-03-01T10:00", "F1", 1), e("2026-03-01T11:00", "F1", 1)];
    const maint = [{ furnace: "F1", kind: "lining", start: "2026-03-01T07:30", end: "2026-03-01T07:59" }, { furnace: "F1", kind: "patching", start: "2026-03-01T09:10", end: "2026-03-01T09:50" }];
    expect(counters("F1", entries, maint)).toEqual({ lining: 3, patch: 2 });
    expect(counters("F2", entries, maint)).toEqual({ lining: 0, patch: 0 });
  });
});

describe("buildHeatEc2", () => {
  // 12:30 on 10 Mar: slots 0-4 closed, slot 5 (lunch) open.
  const now = at("2026-03-10", 12, 30);
  const today = [
    e("2026-03-10T07:00", "F1", 1), e("2026-03-10T07:00", "F3", 1),
    e("2026-03-10T08:00", "F1", 1), e("2026-03-10T08:00", "F3", 0),
    e("2026-03-10T10:00", "F1", 1), e("2026-03-10T10:00", "F3", 1),
  ];
  it("builds facts and KPIs for today", () => {
    const r = buildHeatEc2({ nowMs: now, tz: TZ, lunch: [5], entries: [e("2026-03-09T20:00", "F2", 1), ...today], maint: [] });
    expect(r.asOf).toBe(new Date(now).toISOString());
    expect(r.facts).toEqual({
      date: "2026-03-10",
      heats_today: 5,
      heats_by_furnace: [{ key: "F1", value: 3 }, { key: "F2", value: 0 }, { key: "F3", value: 2 }, { key: "F4", value: 0 }],
    });
    expect(r.kpis[0]).toMatchObject({ label: "Heats today", value: 5, target: 6, tone: "warn" });
    expect(r.kpis[1]).toMatchObject({ label: "Hours logged", value: 3, target: 5, tone: "warn" });
    expect(r.kpis[2]).toMatchObject({ value: 30, unit: "min", tone: "warn" });
    expect(r.kpis[3]).toMatchObject({ label: "Furnaces in maintenance", value: 0, tone: "good" });
    expect(r.alerts).toEqual([
      { text: "2 hours not logged today: 09:00, 11:00", level: "warn" },
      { text: "1 furnace-hour without a heat today: 08:00 F3 (Furnace › GLD Tripping)", level: "warn" },
    ]);
  });
  it("warns about lining and patching, and lists maintenance under way", () => {
    const many = Array.from({ length: 52 }, (_, i) => e(`2026-02-${String(1 + Math.floor(i / 24)).padStart(2, "0")}T${String(i % 24).padStart(2, "0")}:00`, "F1", 1));
    const patch = Array.from({ length: 15 }, (_, i) => e(`2026-03-0${1 + Math.floor(i / 24)}T${String(8 + i).padStart(2, "0")}:00`, "F3", 1));
    const maint = [
      { furnace: "F3", kind: "patching", start: "2026-02-20T08:00", end: "2026-02-20T12:00" },
      { furnace: "F2", kind: "lining", start: "2026-03-10T09:15", end: null },
    ];
    const r = buildHeatEc2({ nowMs: now, tz: TZ, lunch: [5], entries: [...many, ...patch], maint });
    // Sorted bad, then warn, then info. Nothing is logged today, so all 5 closed hours are missing.
    expect(r.alerts).toEqual([
      { text: "5 hours not logged today: 07:00, 08:00, 09:00, 10:00, 11:00", level: "bad" },
      { text: "F3 has reached 15 heats: patching is due now (limit 15)", level: "bad" },
      { text: "F1 is at 52 heats: lining due in 3 heats", level: "warn" },
      { text: "F2 lining under way since 2026-03-10 09:15", level: "info" },
    ]);
    expect(r.kpis[3]).toMatchObject({ value: 1, tone: "warn", hint: "F2 lining" });
  });
  it("adds tonnage facts and a KPI only when the part masters are linked", () => {
    const withParts = [
      e("2026-03-10T07:00", "F1", 1, { part_no: "PN-A | PN-B", moulds: 10 }),
      e("2026-03-10T07:00", "F3", 1, { part_no: "PN-C", moulds: 2 }),
    ];
    const r = buildHeatEc2({ nowMs: now, tz: TZ, lunch: [5], entries: withParts, maint: [], ctx: ctx() });
    expect(r.facts.tonnes_today).toBe(0.18); // 10 × (2 × 5 + 1 × 8) kg
    expect(r.facts.tonnes_by_furnace).toEqual([{ key: "F1", value: 0.18 }, { key: "F2", value: 0 }, { key: "F3", value: 0 }, { key: "F4", value: 0 }]);
    expect(r.facts.heats_without_weight_today).toBe(1);
    expect(r.kpis[1]).toMatchObject({ label: "Tonnage today", value: 0.18, unit: "t", tone: "warn" });
    expect(r.alerts).toContainEqual({ text: "1 heat today without a weight. Missing part data for: PN-C", level: "info" });
    const off = buildHeatEc2({ nowMs: now, tz: TZ, lunch: [5], entries: withParts, maint: [] });
    expect(off.facts).not.toHaveProperty("tonnes_today");
    expect(off.kpis.map((k) => k.label)).not.toContain("Tonnage today");
  });
  it("has nothing due before the first hour closes", () => {
    const r = buildHeatEc2({ nowMs: at("2026-03-10", 7, 40), tz: TZ, lunch: [5], entries: [], maint: [] });
    expect(r.kpis[0].tone).toBe("neutral");
    expect(r.kpis[1]).toMatchObject({ value: 0, target: 0, tone: "neutral" });
    expect(r.alerts).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { buildSeed, plantNow, hourKey, minuteKey, parseKey, productionDay, checkEntry, computeAlerts, furnaceStates, mouldsReady, runningFurnaces, sectionOf, validPair, type Data } from "./furnace";
import { applyFilter, totals } from "./analytics";

describe("pairing", () => {
  it("pairs one furnace from F1/F2 with one from F3/F4 only", () => {
    expect(validPair("F1", "F2")).toBe(false);
    expect(validPair("F1", "F3")).toBe(true);
    expect(validPair("F2", "F4")).toBe(true);
    expect(validPair("F3", "F4")).toBe(false);
    expect(validPair("F1", "F1")).toBe(false);
  });
});

describe("seed data", () => {
  const d = buildSeed(new Date(Date.UTC(2025, 5, 20, 14, 0)));
  it("runs one furnace from each section in every hour", () => {
    const by = new Map<string, Set<string>>();
    d.entries.forEach((e) => by.set(e.ts, (by.get(e.ts) ?? new Set()).add(e.furnace)));
    for (const s of by.values()) {
      expect(s.size).toBeLessThanOrEqual(2);
      expect(new Set([...s].map(sectionOf)).size).toBe(s.size);
    }
  });
  it("matches counters to the lining limits", () => {
    for (const s of furnaceStates(d)) {
      expect(s.lining).toBeLessThanOrEqual(56);
      expect(s.patch).toBeLessThanOrEqual(16);
    }
  });
  it("keeps moulds used within the moulds made", () => {
    for (const p of Object.keys(d.stock)) expect(mouldsReady(d, p)).toBeGreaterThanOrEqual(0);
    expect(Object.values(d.stock).some((n) => n === 0)).toBe(true);
    expect(d.entries.filter((e) => e.heats === 0).every((e) => (e.stop_min ?? 0) >= 15)).toBe(true);
  });
  it("filters and totals", () => {
    const f1 = applyFilter(d.entries, { furnace: "F1" });
    expect(f1.every((e) => e.furnace === "F1")).toBe(true);
    expect(totals(d.entries).heats).toBeLessThanOrEqual(totals(d.entries).target);
  });
});

describe("alerts", () => {
  const data: Data = {
    entries: [
      { id: "1", ts: "2025-06-01T10:00", furnace: "F1", heat_code: "H-1", part_no: "5103", heats: 1, hours: 1, moulds: 12, reason: "" },
      { id: "2", ts: "2025-06-01T10:00", furnace: "F3", heat_code: "H-2", part_no: "5103", heats: 1, hours: 1, reason: "" },
    ],
    maint: [],
    stock: { "5103": 40 },
    base: { F1: { lining: 12, patch: 10 }, F2: { lining: 3, patch: 3 }, F3: { lining: 50, patch: 5 }, F4: { lining: 2, patch: 2 } },
  };
  it("raises patching at 10 and lining at 50 and names the second pair", () => {
    const states = furnaceStates(data);
    const al = computeAlerts(states, runningFurnaces(data));
    expect(al.find((a) => a.furnace === "F1")?.kind).toBe("patching");
    const f3 = al.find((a) => a.furnace === "F3");
    expect(f3?.kind).toBe("lining");
    expect(f3?.standby).toContain("F2 + F4");
  });
  it("counts moulds ready and ignores the hour being edited", () => {
    expect(mouldsReady(data, "5103")).toBe(28);
    expect(mouldsReady(data, "5103", "2025-06-01T10:00")).toBe(40);
    expect(mouldsReady(data, "9999")).toBe(0);
  });
  it("rejects F4 beside F3", () => {
    expect(checkEntry(data, { furnace: "F4", ts: "2025-06-01T10:00" })).toMatch(/Only 2 furnaces/);
    const one = { ...data, entries: [data.entries[1]] };
    expect(checkEntry(one, { furnace: "F4", ts: "2025-06-01T10:00" })).toMatch(/cannot run together/);
  });
});

describe("plant time", () => {
  it("uses India wall time regardless of the browser timezone", () => {
    expect(minuteKey(plantNow(Date.parse("2026-12-19T18:29:00Z")))).toBe("2026-12-19T23:59");
    expect(minuteKey(plantNow(Date.parse("2026-12-19T18:30:00Z")))).toBe("2026-12-20T00:00");
    expect(hourKey(parseKey("2026-12-20T09:00"))).toBe("2026-12-20T09:00");
  });
  it("keeps overnight production in the previous 07:00 day", () => {
    expect(productionDay(plantNow(Date.parse("2026-12-20T01:29:00Z")))).toBe("2026-12-19");
    expect(productionDay(plantNow(Date.parse("2026-12-20T01:30:00Z")))).toBe("2026-12-20");
  });
});

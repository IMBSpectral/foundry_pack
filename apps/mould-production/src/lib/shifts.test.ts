import { describe, expect, it } from "vitest";
import { dueSlots, escalationLevel, productionDate, slotEndMs, slotLabel } from "../../functions/_shared/shifts";
import { ALL_PERMS, DEFAULT_ROLES } from "../../functions/_shared/perms";

const OFF = 330;
const at = (y: number, m: number, d: number, h: number, min = 0) => Date.UTC(y, m - 1, d, h, min) - OFF * 60000;

describe("production day", () => {
  it("runs 07:00 to 07:00", () => {
    expect(productionDate(at(2026, 10, 15, 5, 0), OFF)).toBe("2026-10-14");
    expect(productionDate(at(2026, 10, 15, 7, 0), OFF)).toBe("2026-10-15");
    expect(slotEndMs("2026-10-15", 0, OFF)).toBe(at(2026, 10, 15, 8, 0));
    expect(slotEndMs("2026-10-15", 23, OFF)).toBe(at(2026, 10, 16, 7, 0));
    expect(slotLabel(0)).toBe("07:00–08:00");
    expect(slotLabel(17)).toBe("00:00–01:00");
  });
});

describe("escalation", () => {
  const end = at(2026, 10, 15, 8, 0);
  const gaps: [number, number, number] = [10, 10, 10];
  it("alerts operator at +10, manager at +20, admin at +30", () => {
    expect(escalationLevel(end - 1, end, gaps)).toBe(0);
    expect(escalationLevel(end + 9 * 60000, end, gaps)).toBe(0);
    expect(escalationLevel(end + 10 * 60000, end, gaps)).toBe(1);
    expect(escalationLevel(end + 20 * 60000, end, gaps)).toBe(2);
    expect(escalationLevel(end + 30 * 60000, end, gaps)).toBe(3);
    expect(escalationLevel(end + 300 * 60000, end, gaps)).toBe(3);
  });
  it("lists only closed, non-lunch hours with no entry", () => {
    const r = dueSlots({
      nowMs: at(2026, 10, 15, 10, 15),
      off: OFF,
      goLiveMs: at(2026, 10, 15, 7, 0),
      lunch: [2],
      entered: new Set(["2026-10-15:0"]),
      gaps,
    });
    expect(r.map((d) => d.slot)).toEqual([1]);
    expect(r[0].level).toBe(3);
  });
});

describe("roles", () => {
  it("gives Admin everything and Operator only entry + level 1", () => {
    expect(DEFAULT_ROLES.find((r) => r.key === "admin")!.permissions).toEqual(ALL_PERMS);
    expect(DEFAULT_ROLES.find((r) => r.key === "operator")!.permissions).toEqual(["entry.create", "plan.view", "alerts.l1"]);
  });
});

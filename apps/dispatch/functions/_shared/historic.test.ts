import { describe, expect, it } from "vitest";
import { backdateOn, canBackdate, historicDate } from "./historic.ts";

const base = { today: "2026-12-10", allowed: true, isAdmin: true, label: "Release date" };
const err = (f: () => unknown) => {
  try {
    f();
  } catch (e) {
    return { status: (e as { status?: number }).status, message: (e as Error).message };
  }
  return null;
};

describe("historicDate", () => {
  it("uses today when no date is given", () => {
    expect(historicDate(undefined, base)).toEqual({ date: "2026-12-10", backdated: false });
    expect(historicDate("", { ...base, allowed: false, isAdmin: false })).toEqual({ date: "2026-12-10", backdated: false });
  });
  it("accepts today's date from anyone", () => {
    expect(historicDate("2026-12-10", { ...base, allowed: false, isAdmin: false })).toEqual({ date: "2026-12-10", backdated: false });
  });
  it("back-dates for an Admin while the setting is on", () => {
    expect(historicDate("2026-07-01", base)).toEqual({ date: "2026-07-01", backdated: true });
  });
  it("refuses an earlier date while the setting is off", () => {
    expect(err(() => historicDate("2026-12-01", { ...base, allowed: false }))?.status).toBe(403);
  });
  it("refuses an earlier date from someone who isn't an Admin", () => {
    expect(err(() => historicDate("2026-12-01", { ...base, isAdmin: false }))).toMatchObject({ status: 403, message: expect.stringMatching(/Only an Admin/) });
  });
  it("refuses future and malformed dates", () => {
    expect(err(() => historicDate("2026-12-11", base))?.status).toBe(400);
    expect(err(() => historicDate("2026-02-30", base))?.status).toBe(400);
    expect(err(() => historicDate("10-12-2026", base))?.status).toBe(400);
  });
  it("never goes before the record it depends on", () => {
    const o = { ...base, notBefore: "2026-08-05", notBeforeLabel: "the inspection" };
    expect(err(() => historicDate("2026-08-04", o))).toMatchObject({ status: 400, message: expect.stringMatching(/the inspection \(2026-08-05\)/) });
    expect(historicDate("2026-08-05", o).date).toBe("2026-08-05");
  });
});

describe("backdateOn / canBackdate", () => {
  it("is off unless the setting is exactly 1", () => {
    expect(backdateOn({})).toBe(false);
    expect(backdateOn({ allow_backdate: "0" })).toBe(false);
    expect(backdateOn({ allow_backdate: "1" })).toBe(true);
  });
  it("needs an Admin too", () => {
    expect(canBackdate({ allow_backdate: "1" }, false)).toBe(false);
    expect(canBackdate({ allow_backdate: "1" }, true)).toBe(true);
  });
});

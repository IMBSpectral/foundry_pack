import { describe, expect, it } from "vitest";
import {
  acceptedOf,
  checkAvailable,
  checkJob,
  cleanCode,
  cleanInt,
  cleanMoney,
  dayConfig,
  isOverdue,
  jobLoss,
  lotDate,
  lotOutput,
  needsMachining,
  nextJobId,
  productionDate,
  toCsv,
  treatedOf,
  vendorStats,
  windows,
  type JobState,
} from "./model";

const base: JobState = {
  mode: "inhouse",
  status: "open",
  pieces_in: 50,
  pieces_received: null,
  machined_ok: null,
  rejected: null,
  sent_date: null,
  expected_date: null,
  received_date: null,
  challan_no: "",
  vendor: "",
  machine: "CNC-1",
  operation: "Turning",
};
const out: JobState = { ...base, mode: "outsourced", machine: "", operation: "", vendor: "Acme Machining" };

describe("job IDs", () => {
  it("numbers jobs per production date", () => {
    expect(nextJobId("2026-12-10", [])).toBe("MJ-20261210-001");
    expect(nextJobId("2026-12-10", ["MJ-20261210-001", "MJ-20261210-009", "MJ-20261209-050", "junk"])).toBe("MJ-20261210-010");
  });
  it("reads the date out of a lot ID", () => {
    expect(lotDate("CL-20261209-004")).toBe("2026-12-09");
    expect(lotDate("cl-20261301-004")).toBeNull();
    expect(lotDate("LOT-7")).toBeNull();
  });
});

describe("production date", () => {
  it("starts the day at 07:00 plant time", () => {
    // 01:29 UTC on 10 Dec = 06:59 India: still the 9 Dec production day.
    expect(productionDate(Date.parse("2026-12-10T01:29:00Z"), 330, 7)).toBe("2026-12-09");
    expect(productionDate(Date.parse("2026-12-10T01:30:00Z"), 330, 7)).toBe("2026-12-10");
    expect(dayConfig({})).toEqual({ startHour: 7, tz: 330 });
    expect(dayConfig({ day_start_hour: "6", tz: "0" })).toEqual({ startHour: 6, tz: 0 });
  });
  it("splits long ranges into 92-day reads", () => {
    const w = windows("2026-01-01", "2026-12-10");
    expect(w[0]).toEqual({ from: "2026-01-01", to: "2026-04-02" });
    expect(w[w.length - 1].to).toBe("2026-12-10");
    expect(windows("2026-12-01", "2026-12-10")).toEqual([{ from: "2026-12-01", to: "2026-12-10" }]);
  });
});

describe("which parts need machining", () => {
  it("comes from the part route", () => {
    expect(needsMachining(["Moulding", "Fettling", "Machining", "Inspection"])).toBe(true);
    expect(needsMachining(["Moulding", "Fettling", "Inspection"])).toBe(false);
    expect(needsMachining(undefined)).toBeNull();
  });
  it("reads Product & Engineering's route steps ({op, outsourced, note})", () => {
    expect(needsMachining([{ op: "moulding", outsourced: false, note: "" }, { op: "machining", outsourced: true, note: "" }])).toBe(true);
    expect(needsMachining([{ op: "moulding", outsourced: false, note: "" }, { op: "pouring", outsourced: false, note: "" }])).toBe(false);
  });
});

describe("pieces available from a lot", () => {
  it("takes the latest stage that has a record", () => {
    expect(lotOutput({ recovered: 100, cleaned: 96, treated: 90, accepted: 88 })).toEqual({ basis: "accepted", pieces: 88 });
    expect(lotOutput({ recovered: 100, cleaned: 96, treated: null, accepted: null })).toEqual({ basis: "cleaned", pieces: 96 });
    expect(lotOutput({ recovered: 100, cleaned: null, treated: 90, accepted: null })).toEqual({ basis: "treated", pieces: 90 });
    expect(lotOutput({ recovered: 100, cleaned: null, treated: null, accepted: null })).toEqual({ basis: "recovered", pieces: 100 });
    expect(lotOutput({ recovered: null, cleaned: null, treated: null, accepted: null })).toBeNull();
    // An inspection that accepted nothing is a record: 0 available, not "fall back to cleaned".
    expect(lotOutput({ recovered: 100, cleaned: 96, treated: null, accepted: 0 })).toEqual({ basis: "accepted", pieces: 0 });
  });
  it("counts accepted pieces of inspections before machining only, not on hold", () => {
    const ins = [
      { lot_id: "CL-20261209-001", stage: "After fettling", accepted: 40, disposition: "partial" },
      { lot_id: "cl-20261209-001 ", stage: "After heat treatment", accepted: 30, disposition: "accepted" },
      { lot_id: "CL-20261209-001", stage: "Final after machining", accepted: 25, disposition: "accepted" },
      { lot_id: "CL-20261209-001", stage: "After fettling", accepted: 10, disposition: "hold" },
      { lot_id: "CL-20261209-002", stage: "After fettling", accepted: 99, disposition: "accepted" },
    ];
    expect(acceptedOf("CL-20261209-001", ins)).toBe(70);
    expect(acceptedOf("CL-20261209-003", ins)).toBeNull();
  });
  it("counts treated pieces of finished batches; a failed batch gives none", () => {
    const b = [
      { status: "done", lots: [{ lot_id: "CL-1", pieces: 40 }, { lot_id: "CL-2", pieces: 10 }] },
      { status: "failed", lots: [{ lot_id: "CL-1", pieces: 20 }] },
      { status: "loaded", lots: [{ lot_id: "CL-3", pieces: 5 }] },
    ];
    expect(treatedOf("cl-1", b)).toBe(40);
    expect(treatedOf("CL-3", b)).toBe(0);
    expect(treatedOf("CL-9", b)).toBeNull();
  });
  it("never lets pieces in exceed what the lot has left", () => {
    expect(checkAvailable(30, 100, 70)).toBe(30);
    expect(() => checkAvailable(31, 100, 70)).toThrow(/Only 30 piece/);
    expect(() => checkAvailable(1, 10, 20)).toThrow(/Only 0 piece/);
  });
});

describe("job checks", () => {
  it("needs a machine and operation in-house, a vendor when outsourced", () => {
    expect(() => checkJob(base)).not.toThrow();
    expect(() => checkJob({ ...base, machine: "" })).toThrow(/machine/);
    expect(() => checkJob({ ...out, vendor: "" })).toThrow(/vendor/);
    expect(() => checkJob({ ...base, status: "sent" })).toThrow(/in-house/);
    expect(() => checkJob({ ...base, pieces_in: 0 })).toThrow(/at least 1/);
  });
  it("needs a challan and dates to send and receive", () => {
    expect(() => checkJob({ ...out, status: "sent" })).toThrow(/challan/);
    const sent = { ...out, status: "sent" as const, challan_no: "CH-77", sent_date: "2026-12-01", expected_date: "2026-12-08" };
    expect(() => checkJob(sent)).not.toThrow();
    expect(() => checkJob({ ...sent, expected_date: "2026-11-30" })).toThrow(/expected/);
    const rec = { ...sent, status: "received" as const, received_date: "2026-12-06", pieces_received: 50 };
    expect(() => checkJob(rec)).not.toThrow();
    expect(() => checkJob({ ...rec, received_date: "2026-11-30" })).toThrow(/before the send/);
    expect(() => checkJob({ ...rec, pieces_received: 51 })).toThrow(/more than pieces sent/);
  });
  it("keeps machined OK + rejected within pieces in, or pieces received back when outsourced", () => {
    expect(() => checkJob({ ...base, status: "done", machined_ok: 45, rejected: 5 })).not.toThrow();
    expect(() => checkJob({ ...base, status: "done", machined_ok: 46, rejected: 5 })).toThrow(/can't be more than pieces in \(50\)/);
    expect(() => checkJob({ ...base, status: "done", machined_ok: null })).toThrow(/machined OK/);
    const rec = { ...out, status: "done" as const, challan_no: "CH-1", sent_date: "2026-12-01", received_date: "2026-12-05", pieces_received: 48 };
    expect(() => checkJob({ ...rec, machined_ok: 46, rejected: 2 })).not.toThrow();
    expect(() => checkJob({ ...rec, machined_ok: 47, rejected: 2 })).toThrow(/pieces received back \(48\)/);
  });
  it("reports pieces not returned and unaccounted", () => {
    const rec = { ...out, status: "done" as const, pieces_received: 48, machined_ok: 40, rejected: 3 };
    expect(jobLoss(rec)).toEqual({ not_returned: 2, unaccounted: 5 });
    expect(jobLoss({ ...base, status: "open" })).toEqual({ not_returned: 0, unaccounted: 0 });
  });
});

describe("vendors", () => {
  const jobs = [
    { mode: "outsourced", status: "sent", vendor: "Acme Machining", pieces_in: 40, pieces_received: null, rejected: null, sent_date: "2026-12-01", received_date: null, expected_date: "2026-12-05" },
    { mode: "outsourced", status: "sent", vendor: "acme machining", pieces_in: 10, pieces_received: null, rejected: null, sent_date: "2026-12-08", received_date: null, expected_date: "2026-12-15" },
    { mode: "outsourced", status: "done", vendor: "Acme Machining", pieces_in: 20, pieces_received: 20, rejected: 1, sent_date: "2026-11-20", received_date: "2026-11-26", expected_date: "2026-11-27" },
    { mode: "outsourced", status: "received", vendor: "Acme Machining", pieces_in: 30, pieces_received: 29, rejected: null, sent_date: "2026-11-25", received_date: "2026-12-05", expected_date: "2026-12-02" },
    { mode: "outsourced", status: "open", vendor: "Precision Works", pieces_in: 5, pieces_received: null, rejected: null, sent_date: null, received_date: null, expected_date: null },
    { mode: "inhouse", status: "open", vendor: "", pieces_in: 99, pieces_received: null, rejected: null, sent_date: null, received_date: null, expected_date: null },
  ];
  it("knows overdue returns", () => {
    expect(isOverdue(jobs[0], "2026-12-10")).toBe(true);
    expect(isOverdue(jobs[0], "2026-12-05")).toBe(false);
    expect(isOverdue(jobs[1], "2026-12-10")).toBe(false);
    expect(isOverdue(jobs[3], "2026-12-10")).toBe(false);
  });
  it("works out turnaround and pieces still out", () => {
    const [acme, pw] = vendorStats(jobs, "2026-12-10");
    expect(acme).toMatchObject({ jobs: 4, at_vendor_jobs: 2, pieces_at_vendor: 50, overdue: 1, returned_jobs: 2, avg_turnaround_days: 8, max_turnaround_days: 10, pieces_sent: 100, pieces_received: 49, rejected: 1 });
    expect(pw).toMatchObject({ jobs: 1, pieces_sent: 0, avg_turnaround_days: null });
  });
});

describe("input", () => {
  it("cleans codes, numbers and money", () => {
    expect(cleanCode("  CL-20261209-001 ", "Lot")).toBe("CL-20261209-001");
    expect(() => cleanCode("=HYPERLINK()", "Lot")).toThrow();
    expect(cleanInt("", "x", 0, 5, true)).toBeNull();
    expect(() => cleanInt("2.5", "x", 0, 5)).toThrow(/whole/);
    expect(cleanMoney("12.345", "Rate")).toBe(12.35);
    expect(() => cleanMoney("-1", "Rate")).toThrow();
  });
  it("writes CSV that a spreadsheet won't run", () => {
    expect(toCsv([{ a: "=1+1", b: "x,y" }], [{ key: "a", label: "A" }, { key: "b", label: "B" }])).toBe('A,B\r\n\'=1+1,"x,y"\r\n');
  });
});

// Shared by the server function and the app. No imports, so both can load it.
// Production day: 07:00 -> 07:00 next morning, 24 one-hour slots (slot 0 = 07:00-08:00), as in the sheet.
// Plant wall time = UTC + offset minutes (India: 330).

const pad = (n: number) => String(n).padStart(2, "0");

export const slotLabel = (slot: number) => {
  const h = (7 + slot) % 24;
  return `${pad(h)}:00–${pad((h + 1) % 24)}:00`;
};

/** 12-hour clock text for a whole hour of the day (0-23), like "7:00 AM". */
export const fmt12 = (h: number) => {
  const x = ((h % 24) + 24) % 24;
  return `${x % 12 === 0 ? 12 : x % 12}:00 ${x < 12 ? "AM" : "PM"}`;
};

/** The hour as "7:00 AM – 8:00 AM". */
export const slotLabel12 = (slot: number) => {
  const h = (7 + slot) % 24;
  return `${fmt12(h)} – ${fmt12(h + 1)}`;
};

export type Shift = "A" | "B";

/** Shift A covers the first `split` hours of the production day (from 7:00 AM); shift B covers the rest. */
export const clampSplit = (n: number) => (Number.isInteger(n) && n >= 1 && n <= 23 ? n : 12);
export const shiftOfSlot = (slot: number, split: number): Shift => (slot < clampSplit(split) ? "A" : "B");

export function shiftRangeLabel(shift: Shift, split: number): string {
  const sp = clampSplit(split);
  const mid = 7 + sp;
  return shift === "A" ? `${fmt12(7)} – ${fmt12(mid)}` : `${fmt12(mid)} – ${fmt12(7)}`;
}

/** uid -> shift, ignoring anything that is not A or B. */
export function parseShiftAssign(raw: string | undefined): Record<string, Shift> {
  try {
    const o = JSON.parse(raw ?? "{}") as Record<string, string>;
    const out: Record<string, Shift> = {};
    if (o && typeof o === "object" && !Array.isArray(o)) for (const [k, v] of Object.entries(o)) if (v === "A" || v === "B") out[k] = v;
    return out;
  } catch {
    return {};
  }
}

export function productionDate(nowMs: number, offMin: number): string {
  const w = new Date(nowMs + offMin * 60000);
  if (w.getUTCHours() < 7) w.setUTCDate(w.getUTCDate() - 1);
  return w.toISOString().slice(0, 10);
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function slotStartMs(date: string, slot: number, offMin: number): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 7 + slot, 0, 0) - offMin * 60000;
}

export const slotEndMs = (date: string, slot: number, offMin: number) => slotStartMs(date, slot, offMin) + 3600000;

/** 0 = nothing due yet; 1 = operator reminder; 2 = manager; 3 = admin. gaps are minutes after the previous step. */
export function escalationLevel(nowMs: number, endMs: number, gaps: [number, number, number]): number {
  const over = (nowMs - endMs) / 60000;
  if (over < 0) return 0;
  let acc = 0;
  let lvl = 0;
  for (const g of gaps) {
    acc += g;
    if (over >= acc) lvl++;
    else break;
  }
  return lvl;
}

/** Lunch hours for one day: that day's own choice if one was saved, otherwise the default lunch hours. */
export function lunchFor(defaults: number[], days: Record<string, number[]>, date?: string): number[] {
  return date && Array.isArray(days[date]) ? days[date] : defaults;
}

export function parseLunchDays(raw: string | undefined): Record<string, number[]> {
  try {
    const o = JSON.parse(raw ?? "{}") as Record<string, number[]>;
    return o && typeof o === "object" && !Array.isArray(o) ? o : {};
  } catch {
    return {};
  }
}

export interface DueSlot {
  date: string;
  slot: number;
  endMs: number;
  overdueMin: number;
  level: number;
}

/** Closed hours (after go-live, not lunch) that have no entry yet, with their escalation level. */
export function dueSlots(o: {
  nowMs: number;
  off: number;
  goLiveMs: number;
  lunch: number[] | ((date: string) => number[]);
  entered: Set<string>; // "date:slot"
  gaps: [number, number, number];
}): DueSlot[] {
  const today = productionDate(o.nowMs, o.off);
  const out: DueSlot[] = [];
  for (const date of [addDays(today, -1), today]) {
    for (let slot = 0; slot < 24; slot++) {
      const endMs = slotEndMs(date, slot, o.off);
      if (endMs > o.nowMs || endMs <= o.goLiveMs) continue;
      if ((typeof o.lunch === "function" ? o.lunch(date) : o.lunch).includes(slot) || o.entered.has(`${date}:${slot}`)) continue;
      out.push({ date, slot, endMs, overdueMin: Math.floor((o.nowMs - endMs) / 60000), level: escalationLevel(o.nowMs, endMs, o.gaps) });
    }
  }
  return out;
}

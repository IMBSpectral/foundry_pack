// Pure logic for the owner dashboard (EC2) and the read API v1. No database or network here, so it can be tested.
// Moulds are split between parts with the same rules as aggregatePartMoulds (recorded part_split wins,
// otherwise an equal split with the remainder to the first part), because it is used for every split below.
// Parts of one pair (pairing.ts) each get the hour's full mould count.
import { aggregatePartMoulds } from "./partmoulds.ts";
import { pairMap, pairTotals, partKey, type Pairing } from "./pairing.ts";
import { productionDate, slotEndMs, slotLabel } from "./shifts.ts";

type Row = Record<string, any>;

export type Tone = "good" | "warn" | "bad" | "neutral";
export interface Kpi { label: string; value: number | string; unit?: string; target?: number; tone: Tone; hint?: string }
export interface Ec2Alert { text: string; level: "info" | "warn" | "bad" }
export interface MouldFacts {
  date: string;
  moulds_today: number;
  moulds_by_hour: { key: string; value: number }[];
  moulds_by_part: { key: string; value: number }[];
  /** Only when the pairing is known: moulds made with each pair running together, pieces when every cavity is known. */
  moulds_by_pair?: { key: string; value: number; pieces?: number }[];
}
export interface MouldEc2 { asOf: string; kpis: Kpi[]; alerts: Ec2Alert[]; facts: MouldFacts }

export const MAX_RANGE_DAYS = 92;

/** A real calendar date written as YYYY-MM-DD. */
export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Days from `from` to `to`, both included (0 when `to` is before `from`). */
export function daysInRange(from: string, to: string): number {
  const ms = Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z");
  return ms < 0 ? 0 : Math.round(ms / 86400000) + 1;
}

/** Checks a from/to pair for moulds_by_day_part; returns an error text or null. */
export function checkRange(from: unknown, to: unknown): string | null {
  if (!isDate(from) || !isDate(to)) return "from and to must be dates written as YYYY-MM-DD.";
  const n = daysInRange(from, to);
  if (n < 1) return "to can't be before from.";
  if (n > MAX_RANGE_DAYS) return `The range can be at most ${MAX_RANGE_DAYS} days.`;
  return null;
}

/** Every date from `from` to `to`, both included. */
export function datesInRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(from + "T00:00:00Z");
  for (let i = 0; i < daysInRange(from, to); i++, d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

function byDate(rows: Row[]): Map<string, Row[]> {
  const m = new Map<string, Row[]>();
  for (const r of rows) {
    const d = String(r.date ?? "");
    if (!d) continue;
    (m.get(d) ?? m.set(d, []).get(d)!).push(r);
  }
  return m;
}

/**
 * Moulds per production date and part number, sorted by date then part. Parts with no moulds are left out.
 * With a pairing, each part of a pair gets the full moulds of the hours the pair ran together (never add them up).
 */
export function mouldsByDayPart(rows: Row[], pairing?: Pairing): { date: string; part_no: string; moulds: number }[] {
  const pairOf = pairing ? pairMap(pairing) : undefined;
  const out: { date: string; part_no: string; moulds: number }[] = [];
  for (const [date, rs] of byDate(rows)) {
    for (const a of aggregatePartMoulds(rs, pairOf)) if (a.total_moulds > 0) out.push({ date, part_no: a.part_no, moulds: a.total_moulds });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.part_no.localeCompare(b.part_no));
}

export interface DayPair {
  date: string;
  pair_code: string;
  source: "pattern" | "local";
  /** Moulds made with the whole pair running together that day. */
  moulds: number;
  /** moulds x pieces per mould of the pair; null when a cavity is unknown. */
  estimated_pieces: number | null;
  /** Each part's moulds that day over every hour it ran, and moulds x its cavities. */
  parts: { part_no: string; cavities: number | null; moulds: number; estimated_pieces: number | null }[];
}

/** Moulds per production date and pair (only days the pair ran together), with estimated pieces per part. */
export function mouldsByDayPair(rows: Row[], pairing: Pairing): DayPair[] {
  const pairOf = pairMap(pairing);
  const out: DayPair[] = [];
  for (const [date, rs] of byDate(rows)) {
    const per = new Map(aggregatePartMoulds(rs, pairOf).map((a) => [partKey(a.part_no), a.total_moulds]));
    for (const t of pairTotals(rs, pairing, per)) {
      if (t.moulds <= 0) continue;
      out.push({ date, pair_code: t.pair_code, source: t.source, moulds: t.moulds, estimated_pieces: t.pair_pieces, parts: t.parts.map((x) => ({ part_no: x.part_no, cavities: x.cavity, moulds: x.moulds, estimated_pieces: x.estimated_pieces })) });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.pair_code.localeCompare(b.pair_code));
}

/** Moulds in each of the 24 hours of one production day (slot 0 = 07:00–08:00). */
export function mouldsByHour(rows: Row[]): { slot: number; label: string; moulds: number }[] {
  const per = new Array<number>(24).fill(0);
  for (const r of rows) {
    const s = Number(r.slot);
    if (Number.isInteger(s) && s >= 0 && s < 24) per[s] += Math.max(0, Number(r.moulds) || 0);
  }
  return per.map((moulds, slot) => ({ slot, label: slotLabel(slot), moulds }));
}

/** "07:00" for slot 0. */
export const hourKey = (slot: number) => `${String((7 + slot) % 24).padStart(2, "0")}:00`;

const slotsText = (slots: number[]) => slots.map(hourKey).join(", ");

/**
 * The EC2 summary for today's production day.
 * rows: today's hourly entries. Hours are "due" once they have closed, after go-live, outside lunch and not on a week off.
 */
export function buildMouldEc2(o: {
  nowMs: number;
  tz: number; // plant offset from UTC in minutes
  target: number; // moulds per hour
  lunch: number[]; // today's lunch slots
  goLiveMs: number;
  weekOff: boolean;
  rows: Row[];
  /** Part pairing; left out when it could not be worked out. */
  pairing?: Pairing;
}): MouldEc2 {
  const date = productionDate(o.nowMs, o.tz);
  const rows = o.rows.filter((r) => String(r.date) === date);
  const lunch = new Set(o.lunch);
  const target = Number.isFinite(o.target) && o.target > 0 ? o.target : 0;

  const closed: number[] = [];
  for (let s = 0; s < 24; s++) if (slotEndMs(date, s, o.tz) <= o.nowMs) closed.push(s);
  const due = o.weekOff ? [] : closed.filter((s) => !lunch.has(s) && slotEndMs(date, s, o.tz) > o.goLiveMs);

  const hours = mouldsByHour(rows);
  const entered = new Set(rows.map((r) => Number(r.slot)).filter((s) => Number.isInteger(s) && s >= 0 && s < 24));
  const mouldsToday = hours.reduce((a, h) => a + h.moulds, 0);
  const stopMin = rows.reduce((a, r) => a + Math.max(0, Number(r.stop_min) || 0), 0);
  const missed = due.filter((s) => !entered.has(s));
  const below = target ? [...entered].filter((s) => !lunch.has(s) && hours[s].moulds < target).sort((a, b) => a - b) : [];

  const goal = target * due.length;
  const ratio = goal ? mouldsToday / goal : 1;
  const kpis: Kpi[] = [
    {
      label: "Moulds today",
      value: mouldsToday,
      unit: "moulds",
      target: goal,
      tone: !goal ? "neutral" : ratio >= 1 ? "good" : ratio >= 0.85 ? "warn" : "bad",
      hint: goal ? `Target ${target} per hour × ${due.length} hour${due.length === 1 ? "" : "s"} due` : "No hours due yet today",
    },
    {
      label: "Hours entered",
      value: due.filter((s) => entered.has(s)).length,
      unit: "hours",
      target: due.length,
      tone: !due.length ? "neutral" : missed.length === 0 ? "good" : missed.length <= 2 ? "warn" : "bad",
      hint: missed.length ? `${missed.length} closed hour${missed.length === 1 ? "" : "s"} without an entry` : "Every closed hour is entered",
    },
    {
      label: "Stoppage today",
      value: stopMin,
      unit: "min",
      tone: stopMin === 0 ? "good" : stopMin < 60 ? "warn" : "bad",
      hint: "Breakdown minutes from today's hourly entries",
    },
  ];

  const alerts: Ec2Alert[] = [];
  if (missed.length) {
    alerts.push({ text: `${missed.length} hour${missed.length === 1 ? "" : "s"} not entered today: ${slotsText(missed)}`, level: missed.length > 2 ? "bad" : "warn" });
  }
  if (below.length) {
    alerts.push({ text: `${below.length} hour${below.length === 1 ? "" : "s"} below the target of ${target} moulds: ${slotsText(below)}`, level: "warn" });
  }

  // Hours of the day so far: every closed hour plus any hour already entered, in production-day order.
  const last = Math.max(closed.length ? closed[closed.length - 1] : -1, ...[...entered]);
  const byHour = hours.slice(0, last + 1).map((h) => ({ key: hourKey(h.slot), value: h.moulds }));
  const pairOf = o.pairing ? pairMap(o.pairing) : undefined;
  const perPart = aggregatePartMoulds(rows, pairOf);
  const byPart = perPart
    .filter((a) => a.total_moulds > 0)
    .map((a) => ({ key: a.part_no, value: a.total_moulds }))
    .sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));

  const facts: MouldFacts = { date, moulds_today: mouldsToday, moulds_by_hour: byHour, moulds_by_part: byPart };
  if (o.pairing) {
    const per = new Map(perPart.map((a) => [partKey(a.part_no), a.total_moulds]));
    facts.moulds_by_pair = pairTotals(rows, o.pairing, per)
      .filter((t) => t.moulds > 0)
      .slice(0, 200)
      .map((t) => (t.pair_pieces === null ? { key: t.pair_code, value: t.moulds } : { key: t.pair_code, value: t.moulds, pieces: t.pair_pieces }));
  }

  return { asOf: new Date(o.nowMs).toISOString(), kpis, alerts, facts };
}

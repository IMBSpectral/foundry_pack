// Date helpers, "working hours affected by a reason" figures and question parsing.
// Plain functions, no UI. Kept free of imports from analytics.ts so analytics.ts can use it.
import type { DayRec } from "./data";

const DAY_MS = 86400000;
const utc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (iso: string, n: number) => isoOf(utc(iso) + n * DAY_MS);
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const weekday = (iso: string) => WEEKDAYS[new Date(utc(iso)).getUTCDay()];

/** Monday to Sunday of the week that contains the date. */
export function weekRange(iso: string): { from: string; to: string } {
  const dow = (new Date(utc(iso)).getUTCDay() + 6) % 7;
  const from = addDays(iso, -dow);
  return { from, to: addDays(from, 6) };
}

/** Every date from `from` to `to`, inclusive. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  if (from > to) return out;
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export const inRange = (days: DayRec[], from: string, to: string) => days.filter((d) => d.date >= from && d.date <= to);

export function normReason(r: string): string {
  const t = (r ?? "").trim().replace(/\s+/g, " ");
  return t || "No reason given";
}

export interface ReasonOccurrence {
  date: string;
  label: string;
  slot?: number;
  min: number;
}

export interface ReasonRow {
  key: string;
  cat: string;
  reason: string;
  /** Stopped minutes. */
  min: number;
  /** Working hours affected (min / 60). */
  hours: number;
  /** Stoppage entries (one hourly entry with two causes counts once for each). */
  entries: number;
  /** Distinct hours (date + slot) touched. */
  slots: number;
  days: number;
  lostBoxes: number;
  shareOfStop: number;
  shareOfSched: number;
  occurrences: ReasonOccurrence[];
}

export interface ReasonImpact {
  rows: ReasonRow[];
  totalMin: number;
  schedHrs: number;
  lostBoxes: number;
}

/** Working hours affected by each reason: stopped minutes per cause + reason, with how often and on which days. */
export function reasonImpact(target: number, days: DayRec[], defaultSched = 22): ReasonImpact {
  const schedHrs = days.reduce((s, d) => s + (d.sched ?? defaultSched), 0);
  const totalMin = days.reduce((s, d) => s + d.events.reduce((a, e) => a + e.min, 0), 0);
  const map = new Map<string, ReasonRow & { slotSet: Set<string>; daySet: Set<string> }>();
  for (const d of days)
    for (const e of d.events) {
      const reason = normReason(e.reason);
      const key = `${e.cat}|${reason.toLowerCase()}`;
      const cur = map.get(key) ?? { key, cat: e.cat, reason, min: 0, hours: 0, entries: 0, slots: 0, days: 0, lostBoxes: 0, shareOfStop: 0, shareOfSched: 0, occurrences: [], slotSet: new Set<string>(), daySet: new Set<string>() };
      cur.min += e.min;
      cur.entries += 1;
      cur.slotSet.add(e.slot === undefined ? `${d.date}:${cur.entries}` : `${d.date}:${e.slot}`);
      cur.daySet.add(d.date);
      cur.occurrences.push({ date: d.date, label: d.label, slot: e.slot, min: e.min });
      map.set(key, cur);
    }
  const rows: ReasonRow[] = [...map.values()].map(({ slotSet, daySet, ...r }) => ({
    ...r,
    hours: r.min / 60,
    slots: slotSet.size,
    days: daySet.size,
    lostBoxes: (r.min / 60) * target,
    shareOfStop: totalMin ? r.min / totalMin : 0,
    shareOfSched: schedHrs ? r.min / 60 / schedHrs : 0,
  }));
  rows.sort((a, b) => b.min - a.min);
  return { rows, totalMin, schedHrs, lostBoxes: (totalMin / 60) * target };
}

const STOP = new Set(
  "the and for how many much what which was were are did does has have had our all any from with this that these those total number hours hour affected affect affecting lost loss time times reason reasons cause causes caused stoppage stoppages stopped downtime impact impacted impacts because due please give show tell list top working work production boxes box day days week weeks month months today yesterday last now minutes mins min running per each every overall cost".split(" "),
);
const stem = (w: string) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w);
const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem);

export interface ReasonMatch {
  rows: ReasonRow[];
  level: "reason" | "cause" | "none";
}

/** Finds the reasons or causes a question is about: full name first, then shared words. */
export function matchReasons(question: string, rows: ReasonRow[]): ReasonMatch {
  const q = question.toLowerCase();
  const qw = new Set(words(q));
  const overlap = (text: string) => words(text).filter((w) => qw.has(w)).length;
  const fullReason = rows.filter((r) => r.reason.length >= 3 && r.reason !== "No reason given" && q.includes(r.reason.toLowerCase()));
  if (fullReason.length) return { rows: fullReason, level: "reason" };
  const fullCat = rows.filter((r) => q.includes(r.cat.toLowerCase()));
  if (fullCat.length) return { rows: fullCat, level: "cause" };
  const wordReason = rows.filter((r) => overlap(r.reason) > 0);
  if (wordReason.length) {
    const best = Math.max(...wordReason.map((r) => overlap(r.reason)));
    return { rows: wordReason.filter((r) => overlap(r.reason) === best), level: "reason" };
  }
  const wordCat = rows.filter((r) => overlap(r.cat) > 0);
  if (wordCat.length) return { rows: wordCat, level: "cause" };
  return { rows: [], level: "none" };
}

const MON = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export interface Period {
  days: DayRec[];
  label: string;
  from?: string;
  to?: string;
}

/** Reads "today", "yesterday", "this/last week", "this/last month", "last 7 days" or a date out of a question. */
export function parsePeriod(question: string, iso: string, days: DayRec[], defaultWeek = false): Period {
  const q = question.toLowerCase();
  const mk = (label: string, from: string, to: string): Period => ({ days: inRange(days, from, to), label, from, to });

  const mon = q.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/);
  if (mon) {
    const label = `${Number(mon[1])} ${mon[2][0].toUpperCase()}${mon[2].slice(1)}`;
    const hit = days.filter((d) => d.label === label);
    return { days: hit, label: `on ${label}`, from: hit[0]?.date, to: hit[0]?.date };
  }
  const num = q.match(/\b(\d{1,2})[-/](\d{1,2})(?:[-/]\d{2,4})?\b/);
  if (num && Number(num[2]) >= 1 && Number(num[2]) <= 12) {
    const suffix = `-${num[2].padStart(2, "0")}-${num[1].padStart(2, "0")}`;
    const hit = days.filter((d) => d.date.endsWith(suffix));
    return { days: hit, label: `on ${num[1]}-${num[2]}`, from: hit[0]?.date, to: hit[0]?.date };
  }
  const lastN = q.match(/last (\d+) days/);
  if (lastN) return mk(`in the last ${lastN[1]} days`, addDays(iso, -(Number(lastN[1]) - 1)), iso);
  if (/yesterday/.test(q)) return mk("yesterday", addDays(iso, -1), addDays(iso, -1));
  if (/last week|previous week/.test(q)) {
    const w = weekRange(addDays(iso, -7));
    return mk("last week", w.from, w.to);
  }
  if (/this week|current week|\bweek\b/.test(q)) {
    const w = weekRange(iso);
    return mk("this week", w.from, w.to);
  }
  if (/last month|previous month/.test(q)) {
    const first = `${iso.slice(0, 7)}-01`;
    const prevEnd = addDays(first, -1);
    return mk("last month", `${prevEnd.slice(0, 7)}-01`, prevEnd);
  }
  if (/this month|current month/.test(q)) return mk("this month", `${iso.slice(0, 7)}-01`, `${iso.slice(0, 7)}-31`);
  if (/today|right now|so far/.test(q)) return mk("today", iso, iso);
  if (defaultWeek) {
    const w = weekRange(iso);
    return mk("this week", w.from, w.to);
  }
  void MON;
  return { days, label: "" };
}

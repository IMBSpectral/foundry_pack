// Pure logic for the owner dashboard (EC2) and the read API v1 of Heat Production. No database or network here.
//
// Data model (as written by src/lib/store.tsx and src/components/ops/EntryForm.tsx):
//   heat_entries: one row per furnace per hour. ts = "YYYY-MM-DDTHH:00", the plant's wall-clock hour (no time zone).
//                 furnace = "F1".."F4"; heat_code = the heat number ("H-4001"), empty when no heat was made;
//                 heats = heats made in that hour (0 or 1); hours = furnace-hours (target is 1 heat per furnace-hour);
//                 part_no ("A | B" for several parts), moulds, stop_min, reason, note.
//   heat_maint:   lining / patching of a furnace: start and end as "YYYY-MM-DDTHH:mm" (end null while it is going on).
//   heat_lunch:   lunch slots per production day ({ day, slots: "[5]" }); default slot 5 (12:00-13:00).
// The production day runs 07:00 to 07:00, 24 one-hour slots (slot 0 = 07:00-08:00), as on the entry screen.
// Grade and weight come from ./tonnage.ts (Product & Engineering and Pattern & Tooling, when linked).
import { heatTonnage, type TonCtx } from "./tonnage.ts";

type Row = Record<string, any>;

export type Tone = "good" | "warn" | "bad" | "neutral";
export interface Kpi { label: string; value: number | string; unit?: string; target?: number; tone: Tone; hint?: string }
export interface Ec2Alert { text: string; level: "info" | "warn" | "bad" }
export interface HeatRow {
  heat_no: string | null; date: string; furnace: string; grade: string | null; status: string; tapped_at: string | null; weight_kg: number | null;
  /** how weight_kg was found: "castings" = moulds × cavities × casting weight; null when weight_kg is null */
  weight_basis: "castings" | null;
  part_nos: string[]; moulds: number | null; pieces: number | null;
  /** parts of this heat that stopped weight_kg (no weight or grade in 02, no single cavity count in 03) */
  missing: string[];
}
export interface HeatEc2 {
  asOf: string;
  kpis: Kpi[];
  alerts: Ec2Alert[];
  facts: {
    date: string; heats_today: number; heats_by_furnace: { key: string; value: number }[];
    /** only when Product & Engineering is linked; tonnes of the heats with a known weight */
    tonnes_today?: number; tonnes_by_furnace?: { key: string; value: number }[]; heats_without_weight_today?: number;
  };
}

// Same rules as src/lib/furnace.ts (a test keeps them equal).
export const FURNACES = ["F1", "F2", "F3", "F4"];
export const PATCH_EVERY = 15;
export const PATCH_WARN = 10;
export const LINING_EVERY = 55;
export const LINING_WARN = 50;
export const DEFAULT_LUNCH = [5];
const DAY_START = 7;

const pad = (n: number) => String(n).padStart(2, "0");

/** A real calendar date written as YYYY-MM-DD. */
export function isDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Today's production date at the plant (offset from UTC in minutes). */
export function productionDate(nowMs: number, offMin: number): string {
  const w = new Date(nowMs + offMin * 60000);
  if (w.getUTCHours() < DAY_START) w.setUTCDate(w.getUTCDate() - 1);
  return w.toISOString().slice(0, 10);
}

/** The production date a wall-clock stamp ("YYYY-MM-DDTHH:mm") belongs to. */
export function productionDateOf(ts: string): string {
  const date = String(ts).slice(0, 10);
  const h = Number(String(ts).slice(11, 13));
  return Number.isFinite(h) && h < DAY_START ? addDays(date, -1) : date;
}

/** Slot (0-23) of a wall-clock stamp in its production day. */
export const slotOf = (ts: string) => (((Number(String(ts).slice(11, 13)) - DAY_START) % 24) + 24) % 24;

/** The 24 hour stamps of a production day, as heat_entries.ts stores them. */
export function slotStamps(date: string): string[] {
  return Array.from({ length: 24 }, (_, s) => {
    const h = DAY_START + s;
    return `${h < 24 ? date : addDays(date, 1)}T${pad(h % 24)}:00`;
  });
}

/** "07:00" for slot 0. */
export const hourKey = (slot: number) => `${pad((DAY_START + slot) % 24)}:00`;

/** Wall-clock stamp of a UTC instant at the plant, "YYYY-MM-DDTHH:mm". */
export const plantStamp = (ms: number, offMin: number) => new Date(ms + offMin * 60000).toISOString().slice(0, 16);

export function parseSlots(raw: unknown): number[] | null {
  try {
    const a = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(a) ? a.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 24) : null;
  } catch {
    return null;
  }
}

/** Heats made on one production date, in time order. Hours logged with 0 heats are not heats and are left out.
 *  ctx = the tonnage masters (null when Product & Engineering is not linked: grade and weight stay null). */
export function heatsForDate(rows: Row[], date: string, ctx: TonCtx | null = null): HeatRow[] {
  return rows
    .filter((r) => r.ts && productionDateOf(String(r.ts)) === date && (Number(r.heats) || 0) > 0)
    .sort((a, b) => String(a.ts).localeCompare(String(b.ts)) || String(a.furnace).localeCompare(String(b.furnace)))
    .map((r) => {
      const t = heatTonnage(r as any, ctx);
      return {
        heat_no: String(r.heat_code ?? "").trim() || null,
        date,
        furnace: String(r.furnace ?? ""),
        grade: t.grade, // the parts' material code in 02, when they all agree
        status: "completed", // a heat is logged once the hour is over
        tapped_at: null, // only the hour is recorded, not the tap time
        weight_kg: t.weight_kg, // metal in the castings poured from this heat
        weight_basis: t.weight_kg === null ? null : ("castings" as const),
        part_nos: String(r.part_no ?? "").split("|").map((p) => p.trim()).filter(Boolean),
        moulds: t.moulds,
        pieces: t.pieces,
        missing: t.missing,
      };
    });
}

/** Heats since the last lining / any maintenance of a furnace. Counting starts at 0 when there is no record yet. */
export function counters(furnace: string, entries: Row[], maint: Row[]) {
  const ms = maint.filter((m) => m.furnace === furnace);
  const lastLining = ms.filter((m) => m.kind === "lining").map((m) => String(m.start)).sort().pop();
  const lastAny = ms.map((m) => String(m.start)).sort().pop();
  const es = entries.filter((e) => e.furnace === furnace);
  const sum = (from?: string) => es.filter((e) => !from || String(e.ts) >= from).reduce((a, e) => a + (Number(e.heats) || 0), 0);
  return { lining: sum(lastLining), patch: sum(lastAny) };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** The EC2 summary for today's production day. entries/maint: all rows; lunch: today's lunch slots. */
export function buildHeatEc2(o: { nowMs: number; tz: number; lunch: number[]; entries: Row[]; maint: Row[]; ctx?: TonCtx | null }): HeatEc2 {
  const date = productionDate(o.nowMs, o.tz);
  const nowStamp = plantStamp(o.nowMs, o.tz);
  const stamps = slotStamps(date);
  const today = o.entries.filter((e) => e.ts && productionDateOf(String(e.ts)) === date);
  const lunch = new Set(o.lunch);

  // A slot is closed once the next hour has started on the plant clock.
  const closed = stamps.map((s, i) => i).filter((i) => (i < 23 ? stamps[i + 1] : `${addDays(date, 1)}T${pad(DAY_START)}:00`) <= nowStamp);
  const due = closed.filter((i) => !lunch.has(i));
  const logged = new Set(today.map((e) => slotOf(String(e.ts))));
  const missed = due.filter((i) => !logged.has(i));

  const heatsToday = today.reduce((a, e) => a + (Number(e.heats) || 0), 0);
  const target = today.reduce((a, e) => a + (Number(e.hours) || 1), 0);
  const stopMin = today.reduce((a, e) => a + Math.max(0, Number(e.stop_min) || 0), 0);
  const ratio = target ? heatsToday / target : 1;
  const down = o.maint.filter((m) => m.end === null || m.end === undefined || m.end === "");
  const downSet = new Set(down.map((m) => String(m.furnace)));

  const kpis: Kpi[] = [
    {
      label: "Heats today",
      value: heatsToday,
      unit: "heats",
      target,
      tone: !target ? "neutral" : ratio >= 0.95 ? "good" : ratio >= 0.8 ? "warn" : "bad",
      hint: target ? `1 heat per furnace-hour logged (${plural(target, "furnace-hour")})` : "No hours logged yet today",
    },
    {
      label: "Hours logged",
      value: due.filter((i) => logged.has(i)).length,
      unit: "hours",
      target: due.length,
      tone: !due.length ? "neutral" : missed.length === 0 ? "good" : missed.length <= 2 ? "warn" : "bad",
      hint: missed.length ? `${plural(missed.length, "closed hour")} without an entry` : "Every closed hour is logged",
    },
    { label: "Stoppage today", value: stopMin, unit: "min", tone: stopMin === 0 ? "good" : stopMin < 60 ? "warn" : "bad", hint: "Minutes lost in hours with no heat" },
    {
      label: "Furnaces in maintenance",
      value: downSet.size,
      tone: downSet.size ? "warn" : "good",
      hint: down.length ? down.map((m) => `${m.furnace} ${m.kind}`).join(", ") : "None",
    },
  ];

  const alerts: Ec2Alert[] = [];
  if (missed.length) alerts.push({ text: `${plural(missed.length, "hour")} not logged today: ${missed.map(hourKey).join(", ")}`, level: missed.length > 2 ? "bad" : "warn" });
  const lost = today.filter((e) => (Number(e.heats) || 0) < (Number(e.hours) || 1)).sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  if (lost.length) {
    const list = lost.slice(0, 6).map((e) => `${hourKey(slotOf(String(e.ts)))} ${e.furnace}${e.reason ? ` (${e.reason})` : ""}`).join(", ");
    alerts.push({ text: `${plural(lost.length, "furnace-hour")} without a heat today: ${list}${lost.length > 6 ? ", …" : ""}`, level: "warn" });
  }
  const furnaces = [...new Set([...FURNACES, ...o.entries.map((e) => String(e.furnace ?? "")).filter(Boolean)])];
  for (const f of furnaces) {
    if (downSet.has(f)) continue;
    const c = counters(f, o.entries, o.maint);
    let kind = "";
    let count = 0;
    let limit = 0;
    if (c.lining >= LINING_WARN) [kind, count, limit] = ["lining", c.lining, LINING_EVERY];
    else if (c.patch >= PATCH_WARN) [kind, count, limit] = ["patching", c.patch, PATCH_EVERY];
    if (!kind) continue;
    if (count >= limit) alerts.push({ text: `${f} has reached ${count} heats: ${kind} is due now (limit ${limit})`, level: "bad" });
    else alerts.push({ text: `${f} is at ${count} heats: ${kind} due in ${plural(limit - count, "heat")}`, level: "warn" });
  }
  for (const m of down) alerts.push({ text: `${m.furnace} ${m.kind} under way since ${String(m.start).replace("T", " ")}`, level: "info" });
  const rank = { bad: 0, warn: 1, info: 2 } as const;
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);

  const byFurnace = furnaces.map((f) => ({ key: f, value: today.filter((e) => e.furnace === f).reduce((a, e) => a + (Number(e.heats) || 0), 0) }));
  const facts: HeatEc2["facts"] = { date, heats_today: heatsToday, heats_by_furnace: byFurnace };

  // Tonnage: only when Product & Engineering is linked. Heats whose weight is not known are counted, not guessed.
  if (o.ctx) {
    const heats = heatsForDate(today, date, o.ctx);
    const kgBy = new Map<string, number>();
    let unknown = 0;
    for (const h of heats) {
      if (h.weight_kg === null) unknown++;
      else kgBy.set(h.furnace, (kgBy.get(h.furnace) ?? 0) + h.weight_kg);
    }
    const t = (kg: number) => Math.round(kg) / 1000;
    const total = [...kgBy.values()].reduce((a, b) => a + b, 0);
    facts.tonnes_today = t(total);
    facts.tonnes_by_furnace = furnaces.map((f) => ({ key: f, value: t(kgBy.get(f) ?? 0) }));
    facts.heats_without_weight_today = unknown;
    kpis.splice(1, 0, {
      label: "Tonnage today",
      value: t(total),
      unit: "t",
      tone: unknown ? "warn" : "neutral",
      hint: unknown ? `${plural(unknown, "heat")} without a known weight (part weight or cavities missing)` : "Moulds × cavities × casting weight",
    });
    if (unknown) {
      const parts = [...new Set(heats.flatMap((h) => h.missing))].slice(0, 6);
      alerts.push({ text: `${plural(unknown, "heat")} today without a weight${parts.length ? `. Missing part data for: ${parts.join(", ")}` : " (no moulds logged)"}`, level: "info" });
      alerts.sort((a, b) => rank[a.level] - rank[b.level]);
    }
  }
  return { asOf: new Date(o.nowMs).toISOString(), kpis, alerts, facts };
}

export const FURNACES = ["F1", "F2", "F3", "F4"] as const;
export type Furnace = (typeof FURNACES)[number];

/** Maintenance rules: patching after 15 heats, lining after 55 heats; alerts 5 heats earlier. */
export const PATCH_EVERY = 15;
export const PATCH_WARN = 10;
export const LINING_EVERY = 55;
export const LINING_WARN = 50;
export const PATCH_HOURS: [number, number] = [4, 5];
export const LINING_HOURS: [number, number] = [16, 24];
/** Each running furnace makes 1 heat per hour (2 furnaces running = 2 heats per hour). */
export const HEATS_PER_FURNACE_HOUR = 1;

/** Breakdown reasons from "Breakdown Reason Shop-1.xlsx": main unit, optional sub unit, then the reason. */
export interface ReasonUnit {
  unit: string;
  subs: string[]; // empty when the unit has no sub unit
  reasons: string[];
}
export const REASON_UNITS: ReasonUnit[] = [
  {
    unit: "Sand Plant",
    subs: ["Conveyor", "Bucket Elevator", "Sand Mixer", "Polygon Screen", "Knockout"],
    reasons: ["Sensor", "Roller damage", "Conveyor Belt damage", "OBMS", "Bearing damage", "FRP Bucket damage", "Plummer Block Bearing", "Plummer Block", "Scraper", "Blender Blade", "V-Belt", "Limit Switch", "Control Panel", "Fluid Coupling", "Coupling Bolt", "Motor winding burn", "Lifting Hoist Crane", "Motor Terminal issue", "Other"],
  },
  { unit: "Moulding Machine", subs: ["Top", "Bottom"], reasons: ["Arm Limit Switch", "Jolting", "Lifting", "Hydraulic oil filling", "Pneumatic Hoist", "Low air pressure", "Other"] },
  { unit: "MHS Line", subs: [], reasons: ["Power Pack", "Limit Switch", "Sensor", "Pushers Cylinder", "Brake Cylinder", "Control Panel", "Hydraulic Oil", "Transfer car", "Solenoid Coil", "Directional Valve", "Pallet Wheel", "Other"] },
  { unit: "Air Compressor", subs: [], reasons: ["Air dryer", "Filters", "Other"] },
  { unit: "Overhead Crane", subs: [], reasons: ["Brake coil", "LT Gear Motor", "Lifting Slings", "Pendant cable & Control", "Other"] },
  { unit: "Furnace", subs: [], reasons: ["GLD Tripping", "High Temperature", "Water pressure Low", "Power Lead Puncher", "Hydraulic Pressure Low", "Hydraulic Cylinder Leakage", "SCR Failure", "Lining Damage", "Patching Damage", "Coil Puncher", "Cooling Tower", "Other"] },
];
export const REASON_SEP = " › ";
export const joinReason = (unit: string, sub: string, reason: string) => [unit, sub, reason].filter(Boolean).join(REASON_SEP);
export function splitReason(r: string): { unit: string; sub: string; rsn: string } {
  const parts = r.split(REASON_SEP);
  if (parts.length >= 3) return { unit: parts[0], sub: parts[1], rsn: parts.slice(2).join(REASON_SEP) };
  if (parts.length === 2) return { unit: parts[0], sub: "", rsn: parts[1] };
  return { unit: "", sub: "", rsn: r };
}

export interface Part {
  part_no: string;
  part_name: string;
  customer: string;
}

// Sample part master (made-up names). Same shape as the Mould Production app part list (customer, part number, part name).
export const PARTS: Part[] = [
  { part_no: "5103", part_name: "Manifold Cover", customer: "Customer A" },
  { part_no: "5111", part_name: "Gear Housing", customer: "Customer A" },
  { part_no: "8120", part_name: "Brake Drum", customer: "Customer B" },
  { part_no: "8134", part_name: "Wheel Hub", customer: "Customer B" },
  { part_no: "8302", part_name: "Differential Case", customer: "Customer C" },
  { part_no: "8315", part_name: "Flywheel Housing", customer: "Customer C" },
  { part_no: "8447", part_name: "Turbo Manifold", customer: "Customer D" },
  { part_no: "8452", part_name: "Cylinder Head", customer: "Customer D" },
  { part_no: "8560", part_name: "Steering Knuckle", customer: "Customer E" },
  { part_no: "8571", part_name: "Gear Carrier", customer: "Customer E" },
  { part_no: "8690", part_name: "Pump Body", customer: "Customer F" },
  { part_no: "8704", part_name: "Valve Casing", customer: "Customer F" },
];
export const CUSTOMERS = Array.from(new Set(PARTS.map((p) => p.customer)));
export const partOf = (no: string) => PARTS.find((p) => p.part_no === no) ?? PARTS.find((p) => p.part_no === no.split(" | ")[0]);
export const customerOf = (no: string) => partOf(no)?.customer ?? "Unmapped";

export interface Entry {
  id: string;
  ts: string; // "YYYY-MM-DDTHH:00" local hour
  furnace: Furnace;
  heat_code: string;
  part_no: string;
  heats: number;
  hours: number;
  moulds?: number; // moulds of this part used in the heat
  stop_min?: number; // breakdown stoppage in minutes
  reason: string;
  note?: string;
}
export interface Maint {
  id: string;
  furnace: Furnace;
  kind: "lining" | "patching";
  start: string; // "YYYY-MM-DDTHH:mm"
  end: string | null;
}
export type Base = Record<Furnace, { lining: number; patch: number }>;
export interface Data {
  entries: Entry[];
  maint: Maint[];
  base: Base;
  /** Total moulds made per part number (from the Mould Production app). */
  stock: Record<string, number>;
}

// Plant wall-clock dates use UTC fields as a neutral representation of IST.
export const PLANT_TZ_MIN = 330;
export const plantNow = (ms = Date.now()) => new Date(ms + PLANT_TZ_MIN * 60000);
const p2 = (n: number) => String(n).padStart(2, "0");
export const hourKey = (d: Date) => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:00`;
export const minuteKey = (d: Date) => `${hourKey(d).slice(0, 14)}${p2(d.getUTCMinutes())}`;
export const parseKey = (s: string) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10), +s.slice(11, 13), +(s.slice(14, 16) || 0)));
export const dayOf = (s: string) => s.slice(0, 10);
export const hourOf = (s: string) => +s.slice(11, 13);
export const dayKey = (d: Date) => hourKey(d).slice(0, 10);
export const productionDay = (d: Date) => dayKey(new Date(d.getTime() - 7 * 3600e3));

/** Furnace 1 section = F1 / F2, Furnace 2 section = F3 / F4. One furnace from each section runs together. */
export const SECTIONS: Furnace[][] = [["F1", "F2"], ["F3", "F4"]];
export const sectionOf = (f: string) => (f === "F1" || f === "F2" ? 0 : 1);
export const validPair = (a: string, b: string) => a !== b && sectionOf(a) !== sectionOf(b);

/** Moulds of a part that are still ready: total from the Moulds project minus moulds used in heats (leaving out one hour being edited). */
export const mouldsReady = (d: Data, part: string, excludeTs?: string) =>
  (d.stock[part] ?? 0) - d.entries.reduce((a, e) => (e.part_no === part && e.ts !== excludeTs ? a + (e.moulds ?? 0) : a), 0);
export const pairKey = (fs: string[]) => [...fs].sort().join(" + ");
export const entryTarget = (e: Entry) => e.hours * HEATS_PER_FURNACE_HOUR;

/** Heats since the last lining / patching of a furnace, counted just before `at` (or now). */
export function counters(f: Furnace, entries: Entry[], maint: Maint[], base: Base, at?: string) {
  const ms = maint.filter((m) => m.furnace === f && (!at || m.start < at));
  const lastLining = ms.filter((m) => m.kind === "lining").map((m) => m.start).sort().pop();
  const lastAny = ms.map((m) => m.start).sort().pop();
  const es = entries.filter((e) => e.furnace === f && (!at || e.ts < at));
  const sum = (from?: string) => es.filter((e) => !from || e.ts >= from).reduce((a, e) => a + e.heats, 0);
  return {
    lining: (lastLining ? 0 : base[f].lining) + sum(lastLining),
    patch: (lastAny ? 0 : base[f].patch) + sum(lastAny),
  };
}

export interface FurnaceState {
  furnace: Furnace;
  lining: number;
  patch: number;
  down: Maint | null;
  running: boolean;
}

export function furnaceStates(d: Data): FurnaceState[] {
  const running = runningFurnaces(d);
  return FURNACES.map((f) => {
    const down = d.maint.find((m) => m.furnace === f && m.end === null) ?? null;
    const c = counters(f, d.entries, d.maint, d.base);
    return { furnace: f, lining: c.lining, patch: c.patch, down, running: !down && running.includes(f) };
  });
}

/** Furnaces that made heats in the latest logged hour (topped up from the hour before if only one). */
export function runningFurnaces(d: Data): Furnace[] {
  const downs = new Set(d.maint.filter((m) => m.end === null).map((m) => m.furnace));
  const stamps = Array.from(new Set(d.entries.map((e) => e.ts))).sort().reverse();
  if (!stamps.length) return [];
  const set = new Set<Furnace>();
  for (const e of d.entries) if (e.ts === stamps[0] && !downs.has(e.furnace)) set.add(e.furnace);
  if (set.size < 2 && stamps[1]) {
    for (const e of d.entries) if (e.ts === stamps[1] && !downs.has(e.furnace) && set.size < 2 && validPairAll(Array.from(set), e.furnace)) set.add(e.furnace);
  }
  return Array.from(set).sort();
}
const validPairAll = (cur: string[], f: string) => cur.every((c) => validPair(c, f));

export interface Alert {
  id: string;
  furnace: Furnace;
  kind: "lining" | "patching";
  count: number;
  limit: number;
  level: "warning" | "critical";
  message: string;
  standby: string;
}

/** Which furnaces to have ready: the full second pair if it is valid, otherwise a single replacement. */
export function secondPair(states: FurnaceState[], running: Furnace[], due: Furnace): string {
  const free = states.filter((s) => !s.down && !running.includes(s.furnace));
  if (free.length >= 2 && validPair(free[0].furnace, free[1].furnace)) return `Be ready with the second pair ${free[0].furnace} + ${free[1].furnace}`;
  const partner = running.find((r) => r !== due);
  const cands = free.filter((s) => !partner || validPair(partner, s.furnace)).sort((a, b) => a.lining - b.lining);
  if (cands.length) return `Be ready with ${cands[0].furnace}${partner ? ` to pair with ${partner}` : ""}`;
  return "No free furnace to take over. Plan the stop carefully";
}

export function computeAlerts(states: FurnaceState[], running: Furnace[]): Alert[] {
  const out: Alert[] = [];
  for (const s of states) {
    if (s.down) continue;
    let kind: Alert["kind"] | null = null;
    let count = 0;
    let limit = 0;
    let warnAt = 0;
    if (s.lining >= LINING_WARN) [kind, count, limit, warnAt] = ["lining", s.lining, LINING_EVERY, LINING_WARN];
    else if (s.patch >= PATCH_WARN) [kind, count, limit, warnAt] = ["patching", s.patch, PATCH_EVERY, PATCH_WARN];
    if (!kind) continue;
    const level = count >= limit ? "critical" : "warning";
    const standby = running.includes(s.furnace) ? secondPair(states, running, s.furnace) : "Furnace is on standby";
    const left = limit - count;
    out.push({
      id: `${s.furnace}-${kind}-${level}`,
      furnace: s.furnace,
      kind,
      count,
      limit,
      level,
      standby,
      message:
        level === "critical"
          ? `${s.furnace} has reached ${count} heats: ${kind} is due now (limit ${limit})`
          : `${s.furnace} is at ${count} heats (alert from ${warnAt}): ${kind} due in ${left} heat${left === 1 ? "" : "s"}`,
    });
  }
  return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "critical" ? -1 : 1));
}

export function nextHeatCode(entries: Entry[]) {
  let max = 4000;
  for (const e of entries) {
    const n = parseInt(e.heat_code.replace(/\D/g, ""), 10);
    if (!Number.isNaN(n) && n > max) max = n;
  }
  return `H-${max + 1}`;
}

/** Checks a new entry against the pairing and maintenance rules. Returns an error text or null. */
export function checkEntry(d: Data, e: { furnace: Furnace; ts: string }): string | null {
  if (d.maint.some((m) => m.furnace === e.furnace && m.end === null && m.start <= `${e.ts.slice(0, 13)}:59`)) return `${e.furnace} is under maintenance at that time`;
  const others = Array.from(new Set(d.entries.filter((x) => x.ts === e.ts && x.furnace !== e.furnace).map((x) => x.furnace)));
  if (d.entries.some((x) => x.ts === e.ts && x.furnace === e.furnace)) return `${e.furnace} already has an entry for this hour`;
  if (others.length >= 2) return "Only 2 furnaces can run in one hour";
  if (others.some((o) => !validPair(o, e.furnace))) return "Furnaces in the same section cannot run together. Pick one from F1/F2 and one from F3/F4";
  return null;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Dummy data: the 1st of this month up to the last full hour. */
export function buildSeed(now: Date): Data {
  const READY = PARTS.slice(0, 10);
  const used: Record<string, number> = {};
  const rnd = mulberry32(5103 + now.getUTCMonth() * 31);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0));
  const endH = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours()));
  const total = Math.max(0, Math.round((endH.getTime() - start.getTime()) / 3600e3));
  const base = {} as Base;
  const cnt = {} as Record<Furnace, { lining: number; patch: number }>;
  FURNACES.forEach((f, i) => {
    const lining = 8 + Math.floor(rnd() * 34) + i;
    const patch = Math.min(lining, Math.floor(rnd() * 12));
    base[f] = { lining, patch };
    cnt[f] = { lining, patch };
  });
  const entries: Entry[] = [];
  const maint: Maint[] = [];
  const down: Partial<Record<Furnace, { until: number; idx: number }>> = {};
  let pair: Furnace[] = ["F1", "F3"];
  const part = {} as Record<Furnace, string>;
  FURNACES.forEach((f) => (part[f] = pick(READY).part_no));
  let loss = 0;
  let lossReason = "";
  let seq = 4000;

  const weighted = [
    joinReason("Furnace", "", "GLD Tripping"),
    joinReason("Furnace", "", "GLD Tripping"),
    joinReason("Furnace", "", "Water pressure Low"),
    joinReason("Furnace", "", "SCR Failure"),
    joinReason("Furnace", "", "High Temperature"),
    joinReason("Furnace", "", "Cooling Tower"),
    joinReason("Sand Plant", "Conveyor", "Sensor"),
    joinReason("Sand Plant", "Sand Mixer", "Motor winding burn"),
    joinReason("Moulding Machine", "Top", "Arm Limit Switch"),
    joinReason("Moulding Machine", "Bottom", "Jolting"),
    joinReason("MHS Line", "", "Pushers Cylinder"),
    joinReason("Air Compressor", "", "Air dryer"),
    joinReason("Overhead Crane", "", "Brake coil"),
  ];
  for (let h = 0; h < total; h++) {
    const t = new Date(start.getTime() + h * 3600e3);
    const ts = hourKey(t);
    for (const f of FURNACES) {
      const d = down[f];
      if (d && h >= d.until) {
        maint[d.idx].end = minuteKey(t);
        delete down[f];
      }
    }
    for (const f of pair) {
      if (down[f]) continue;
      const kind = cnt[f].lining >= LINING_EVERY ? "lining" : cnt[f].patch >= PATCH_EVERY ? "patching" : null;
      if (!kind) continue;
      const dur = kind === "lining" ? 16 + Math.floor(rnd() * 9) : 4 + Math.floor(rnd() * 2);
      maint.push({ id: `m${maint.length + 1}`, furnace: f, kind, start: minuteKey(t), end: null });
      down[f] = { until: h + dur, idx: maint.length - 1 };
      cnt[f].patch = 0;
      if (kind === "lining") cnt[f].lining = 0;
    }
    const avail = FURNACES.filter((f) => !down[f]);
    const cur = pair.filter((f) => avail.includes(f));
    for (const g of [0, 1]) {
      if (cur.some((f) => sectionOf(f) === g)) continue;
      const c = avail.filter((f) => sectionOf(f) === g).sort((a, b) => cnt[a].lining - cnt[b].lining)[0];
      if (c) cur.push(c);
    }
    pair = cur;
    if (loss === 0 && rnd() < 0.045) {
      loss = 1 + Math.floor(rnd() * 3);
      lossReason = pick(weighted);
    }
    for (const f of pair) {
      if (rnd() < 0.06) part[f] = pick(READY).part_no;
      let heats = 1;
      let reason = "";
      if (loss > 0) {
        heats = 0;
        reason = lossReason;
      } else if (rnd() < 0.05) {
        heats = 0;
        reason = pick(weighted);
      }
      seq++;
      const moulds = heats > 0 ? 8 + Math.floor(rnd() * 8) : 0;
      used[part[f]] = (used[part[f]] ?? 0) + moulds;
      entries.push({ id: `e${seq}`, ts, furnace: f, heat_code: `H-${seq}`, part_no: part[f], heats, hours: 1, moulds, stop_min: heats === 0 ? 15 + Math.floor(rnd() * 46) : 0, reason });
      cnt[f].lining += heats;
      cnt[f].patch += heats;
    }
    if (loss > 0) loss--;
    pair = [...pair].sort() as Furnace[];
  }
  const stock: Record<string, number> = {};
  PARTS.forEach((p, i) => (stock[p.part_no] = i < 10 ? (used[p.part_no] ?? 0) + 12 + Math.floor(rnd() * 90) : 0));
  return { entries, maint, base, stock };
}

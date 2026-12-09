import { CATEGORIES, HOUR_LABELS, type DayRec } from "./data";
import { businessDate, forecastText } from "./forecast";
import { dayLabel } from "./liveDays";
import { addDays, daysBetween, inRange, matchReasons, parsePeriod, reasonImpact } from "./period";

export const SCHED_HRS = 22; // 24 h minus two lunch hours (used when a day has no own value)
export const DEFAULT_TARGET = 14;

export const f1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-IN");
export const f0 = (n: number) => Math.round(n).toLocaleString("en-IN");
export const pct = (n: number) => `${Math.round((Number.isFinite(n) ? n : 0) * 100)}%`;
export const hrs = (min: number) => (min >= 60 ? `${f1(min / 60)} h` : `${f0(min)} min`);

export interface DayMetrics {
  day: DayRec;
  bph: number;
  /** Boxes per scheduled hour: the whole day the target is set for. */
  perSched: number;
  loggedMin: number;
  downtimeHrs: number;
  unloggedHrs: number;
  sched: number;
  targetBoxes: number;
  gap: number;
  downtimeLoss: number;
  unloggedLoss: number;
  speedLoss: number; // negative = ran faster than target
  hourlySum: number;
  atTarget: boolean;
}

export function dayMetrics(d: DayRec, target: number): DayMetrics {
  const sched = d.sched ?? SCHED_HRS;
  const loggedMin = d.events.reduce((s, x) => s + x.min, 0);
  const avail = Math.max(0, sched - d.workHrs);
  const downtimeHrs = Math.min(loggedMin / 60, avail);
  const unloggedHrs = Math.max(0, avail - downtimeHrs);
  const bph = d.workHrs ? d.boxes / d.workHrs : 0;
  const targetBoxes = target * sched;
  return {
    day: d,
    bph,
    perSched: sched ? d.boxes / sched : 0,
    loggedMin,
    downtimeHrs,
    unloggedHrs,
    sched,
    targetBoxes,
    gap: targetBoxes - d.boxes,
    downtimeLoss: downtimeHrs * target,
    unloggedLoss: unloggedHrs * target,
    speedLoss: target * d.workHrs - d.boxes,
    hourlySum: d.hourly.reduce((a, b) => a + b, 0),
    atTarget: d.boxes >= targetBoxes,
  };
}

export function allMetrics(target: number, days: DayRec[]) {
  return days.map((d) => dayMetrics(d, target));
}

export function totals(target: number, days: DayRec[]) {
  const m = allMetrics(target, days);
  const sum = (f: (x: DayMetrics) => number) => m.reduce((s, x) => s + f(x), 0);
  const boxes = sum((x) => x.day.boxes);
  const work = sum((x) => x.day.workHrs);
  const bph = work ? boxes / work : 0;
  const schedAll = sum((x) => x.sched);
  const perSched = schedAll ? boxes / schedAll : 0;
  return {
    perSched,
    days: m.length,
    boxes,
    workHrs: work,
    bph,
    attainment: target ? perSched / target : 0,
    runAttainment: target ? bph / target : 0,
    schedHrs: sum((x) => x.sched),
    targetBoxes: sum((x) => x.targetBoxes),
    gap: sum((x) => x.gap),
    downtimeHrs: sum((x) => x.downtimeHrs),
    unloggedHrs: sum((x) => x.unloggedHrs),
    downtimeLoss: sum((x) => x.downtimeLoss),
    unloggedLoss: sum((x) => x.unloggedLoss),
    speedLoss: sum((x) => x.speedLoss),
    daysAtTarget: m.filter((x) => x.atTarget).length,
    best: [...m].sort((a, b) => b.perSched - a.perSched)[0] as DayMetrics | undefined,
    worst: [...m].sort((a, b) => a.perSched - b.perSched)[0] as DayMetrics | undefined,
    metrics: m,
  };
}

export interface CatStat {
  cat: string;
  min: number;
  count: number;
  days: number;
  lostBoxes: number;
  share: number;
  avgMin: number;
}

export function categoryStats(target: number, days: DayRec[]): CatStat[] {
  const total = days.reduce((s, d) => s + d.events.reduce((a, x) => a + x.min, 0), 0) || 1;
  const cats: string[] = [...CATEGORIES];
  for (const d of days) for (const e of d.events) if (!cats.includes(e.cat)) cats.push(e.cat);
  return cats
    .map((cat) => {
      const evs = days.flatMap((d) => d.events.filter((x) => x.cat === cat));
      const min = evs.reduce((s, x) => s + x.min, 0);
      return {
        cat,
        min,
        count: evs.length,
        days: days.filter((d) => d.events.some((x) => x.cat === cat)).length,
        lostBoxes: (min / 60) * target,
        share: min / total,
        avgMin: evs.length ? min / evs.length : 0,
      };
    })
    .sort((a, b) => b.min - a.min);
}

export function hourStats(days: DayRec[]) {
  return HOUR_LABELS.map((label, i) => {
    const vals = days.map((d) => d.hourly[i]);
    const total = vals.reduce((a, b) => a + b, 0);
    return {
      label,
      idx: i,
      shift: i < 12 ? "A" : "B",
      total,
      avg: total / (days.length || 1),
      zeroDays: vals.filter((v) => v === 0).length,
    };
  });
}

export function shiftStats(days: DayRec[]) {
  const h = hourStats(days);
  const part = (s: "A" | "B") => {
    const rows = h.filter((x) => x.shift === s);
    const boxes = rows.reduce((a, b) => a + b.total, 0);
    return { boxes, avgPerSlot: boxes / (rows.length * (days.length || 1)) };
  };
  return { A: part("A"), B: part("B") };
}

export function startupStats(days: DayRec[]) {
  const h = hourStats(days);
  const first2 = (h[0].avg + h[1].avg) / 2;
  const rest = h.slice(2, 12).reduce((a, b) => a + b.avg, 0) / 10;
  return { first2, rest, shortBy: rest - first2 };
}

export function reasonStats(days: DayRec[]) {
  const map = new Map<string, { reason: string; cat: string; min: number; count: number }>();
  for (const d of days)
    for (const x of d.events) {
      const reason = x.reason.split(" – ")[0].split(":")[0];
      const k = `${x.cat}|${reason}`;
      const cur = map.get(k) ?? { reason, cat: x.cat, min: 0, count: 0 };
      cur.min += x.min;
      cur.count += 1;
      map.set(k, cur);
    }
  return [...map.values()].sort((a, b) => b.min - a.min);
}

export function pearson(xs: number[], ys: number[]) {
  const n = xs.length;
  if (n < 3) return 0;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    dx += (xs[i] - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  }
  return dx && dy ? num / Math.sqrt(dx * dy) : 0;
}

export function relations(target: number, days: DayRec[]) {
  const m = allMetrics(target, days);
  const pc = m.map((x) => x.day.events.filter((e) => e.cat === "Pattern change").length);
  return {
    downtimeVsBoxes: pearson(m.map((x) => x.downtimeHrs), m.map((x) => x.day.boxes)),
    changesVsBph: pearson(pc, m.map((x) => x.bph)),
    manpowerVsFirstSlots: pearson(
      m.map((x) => x.day.events.filter((e) => e.cat === "Manpower").reduce((s, e) => s + e.min, 0)),
      m.map((x) => x.day.hourly[0] + x.day.hourly[1]),
    ),
  };
}

export interface Completeness {
  label: string;
  date: string;
  entered: number;
  expected: number;
  missing: number;
}

/** Hours with an entry against the hours that should have one, per day. */
export function completeness(days: DayRec[]): Completeness[] {
  return days.map((d) => {
    const expected = d.sched ?? SCHED_HRS;
    const entered = d.entered ?? 0;
    return { label: d.label, date: d.date, entered, expected, missing: Math.max(0, expected - entered) };
  });
}

export const NO_DATA = "No hourly entries in this period yet.";

export function lackingSummary(target: number, days: DayRec[]): string[] {
  if (!days.length) return [NO_DATA];
  const t = totals(target, days);
  const cats = categoryStats(target, days).filter((c) => c.min > 0);
  const out: string[] = [];
  out.push(`Average is ${f1(t.perSched)} boxes per scheduled hour (all ${f0(t.schedHrs)} hours of the day, running or not) against a target of ${target}: ${pct(t.attainment)} of target. ${t.daysAtTarget} of ${t.days} days reached the target. While actually running, the speed is ${f1(t.bph)} per hour (${pct(t.runAttainment)}).`);
  out.push(`Against ${f0(t.targetBoxes)} target boxes (${f0(t.schedHrs)} scheduled hours × ${target}), we made ${f0(t.boxes)}: a ${t.gap >= 0 ? "gap" : "surplus"} of ${f0(Math.abs(t.gap))} boxes.`);
  if (t.gap > 0) {
    out.push(`${f0(t.downtimeLoss)} boxes (${pct(t.downtimeLoss / t.gap)} of the gap) were lost to logged stoppages (${f1(t.downtimeHrs)} h), ${f0(t.unloggedLoss)} to hours with no entry, and ${f0(Math.max(0, t.speedLoss))} to running below ${target}/h.`);
  }
  if (cats.length) {
    const top = cats.slice(0, 3).map((c) => `${c.cat} (${f1(c.min / 60)} h)`);
    out.push(`Biggest stoppage cause: ${top[0]} ≈ ${f0(cats[0].lostBoxes)} boxes${top.length > 1 ? `, then ${top.slice(1).join(" and ")}` : ""}.`);
  }
  if (t.worst && t.best) out.push(`Worst day was ${t.worst.day.label} at ${f1(t.worst.perSched)} per scheduled hour; best was ${t.best.day.label} at ${f1(t.best.perSched)}.`);
  return out;
}

export interface Rec {
  id: string;
  cat: string;
  priority: "High" | "Medium" | "Low";
  title: string;
  evidence: string;
  actions: string[];
  owner: string;
  kpi: string;
  impact: number; // boxes at the chosen recovery %
}

const PLAYBOOK: Record<string, { title: string; owner: string; kpi: string; actions: string[] }> = {
  Manpower: {
    title: "Fix late starts and manpower gaps at shift change",
    owner: "Production Supervisor / HR",
    kpi: "Moulding start on time; first-2-hour output at target",
    actions: [
      "Fix a hard start time and track the daily 'first mould' time.",
      "Create a standby operator roster (2 trained backups per shift) and a call-out rule before shift start.",
      "Stagger shift handover so the line is never left unmanned; incoming crew pre-stages sand, boxes and cores.",
      "Review attendance patterns weekly with the contractor / HR.",
    ],
  },
  "Pattern change": {
    title: "Cut pattern-change time (SMED) and sequence jobs",
    owner: "Moulding Engineer / Pattern shop",
    kpi: "Average changeover ≤ 20 min; ≤ 3 changes per day",
    actions: [
      "Stage the next pattern, clamps and tools at the machine before the change (external setup).",
      "Group same-family patterns to reduce changes per day.",
      "Standardise mounting fixtures and write a one-page changeover checklist.",
      "Record start/stop of each changeover so the real duration is visible.",
    ],
  },
  "Box line": {
    title: "Stop moulding-line starvation: box availability",
    owner: "Maintenance / Material handling",
    kpi: "Zero 'box not available' events",
    actions: [
      "Audit the box pool: repair or replace damaged and leaking boxes; set a minimum buffer at the line.",
      "Add a daily check of the track, limit switches and wheels before shift start.",
      "Add a visual box-count board so the crew can act before the line runs empty.",
      "Pre-assign a box-recovery operator from the knock-out area.",
    ],
  },
  "Power cut": {
    title: "Protect production from power cuts",
    owner: "Plant Head / Electrical",
    kpi: "Lost power-cut time < 1 h/week",
    actions: [
      "Raise recurring utility interruptions with the supplier and log exact times.",
      "Assess DG backup or a priority-load changeover for the sand plant, mixer and moulding machine.",
      "Plan pattern changes and maintenance inside known outage windows.",
      "Create a restart checklist so output resumes within 10 minutes after power returns.",
    ],
  },
  Breakdown: {
    title: "Move breakdown maintenance to preventive on repeat assets",
    owner: "Maintenance Head",
    kpi: "Breakdown time < 1 h/day; no repeat failure within 30 days",
    actions: [
      "Fit a preventive schedule for the assets that fail most often (see the largest reasons above).",
      "Hold critical spares: bearings, belts, pins, limit switches, hoist parts.",
      "Do a root-cause analysis for each long breakdown.",
      "Use vibration/temperature checks on motors and elevators weekly.",
    ],
  },
  "Raw material shortage": {
    title: "Secure raw material before each shift",
    owner: "Stores / Purchase",
    kpi: "Material stop = 0 min/day",
    actions: ["Check sand, bentonite and additive stock at shift start.", "Set reorder levels and confirm delivery times.", "Keep buffer stock."],
  },
};

const GENERIC = {
  title: "Reduce stoppages with this cause",
  owner: "Production Manager",
  kpi: "Stoppage minutes for this cause trending down",
  actions: ["Find the most common reason for this cause in the entry log.", "Name one owner and set a date to remove the root cause.", "Review the minutes lost every week."],
};

export function buildRecs(target: number, recovery: number, days: DayRec[]): Rec[] {
  if (!days.length) return [];
  const cats = categoryStats(target, days).filter((c) => c.min > 0);
  const t = totals(target, days);
  const recs: Rec[] = cats.map((c) => {
    const p = PLAYBOOK[c.cat] ?? { ...GENERIC, title: `Reduce stoppages: ${c.cat}` };
    let evidence = `${f1(c.min / 60)} h lost over ${c.count} hours on ${c.days} days (${pct(c.share)} of logged stoppage time, ≈ ${f0(c.lostBoxes)} boxes at ${target}/h).`;
    const top = reasonStats(days).filter((r) => r.cat === c.cat).slice(0, 3);
    if (top.length) evidence += ` Largest reasons: ${top.map((r) => `${r.reason} (${hrs(r.min)})`).join("; ")}.`;
    if (c.cat === "Pattern change") evidence += ` Average changeover ${f0(c.avgMin)} min.`;
    return { id: c.cat, cat: c.cat, priority: "Low", title: p.title, evidence, actions: p.actions, owner: p.owner, kpi: p.kpi, impact: c.lostBoxes * recovery };
  });

  const slow = t.metrics.filter((m) => !m.atTarget && m.day.workHrs >= 3).sort((a, b) => a.bph - b.bph);
  if (t.speedLoss > 0) {
    recs.push({
      id: "speed",
      cat: "Running speed",
      priority: "Low",
      title: "Lift moulding speed while the machine is running",
      evidence: `While running, we lost ${f0(Math.max(0, t.speedLoss))} boxes versus ${target}/h.${slow.length ? ` Slowest days: ${slow.slice(0, 3).map((m) => `${m.day.label} (${f1(m.bph)})`).join(", ")}.` : ""}`,
      actions: [
        "Set a standard cycle time per pattern and display it at the machine.",
        "Keep sand mixing to standard and check hardness each hour.",
        "Review slow hours for idle gaps (waiting for boxes, cores or metal).",
        "Add an hourly count board vs target for the crew.",
      ],
      owner: "Production Manager",
      kpi: `Boxes per hour ≥ ${target} while running`,
      impact: Math.max(0, t.speedLoss) * recovery,
    });
  }
  if (t.unloggedHrs >= 1) {
    recs.push({
      id: "unlogged",
      cat: "Reporting",
      priority: "Low",
      title: "Close the reporting gaps so no hour is unexplained",
      evidence: `${f1(t.unloggedHrs)} scheduled hours (≈ ${f0(t.unloggedLoss)} boxes) have no entry.`,
      actions: ["Enter every hour, including hours with no production and the reason.", "Act on the missed-hour alerts when they arrive."],
      owner: "Production Planning",
      kpi: "100% of hours entered",
      impact: t.unloggedLoss * recovery * 0.5,
    });
  }
  recs.sort((a, b) => b.impact - a.impact);
  recs.forEach((r, i) => (r.priority = i < 2 ? "High" : i < 4 ? "Medium" : "Low"));
  return recs;
}

/* ---------------- assistant ---------------- */

export const SUGGESTIONS = [
  "Give me a summary",
  "What is the goal achievement today?",
  "What count can we expect by end of today?",
  "Analyse this week",
  "How many hours were affected by each reason this week?",
  "Top reasons by hours lost",
  "Where are we lacking?",
  "Which was the worst day and why?",
  "How much did manpower cost us?",
  "Which hours are weakest?",
  "What should we fix first?",
  "Is there a data problem?",
];

/** Plain-language findings for a period, compared with the days just before it. */
export function periodFindings(target: number, days: DayRec[], prev: DayRec[] = []): string[] {
  if (!days.length) return [NO_DATA];
  const t = totals(target, days);
  const imp = reasonImpact(target, days);
  const out: string[] = [];
  out.push(`${t.days} day(s) with entries: ${f0(t.boxes)} boxes against ${f0(t.targetBoxes)} target boxes = ${pct(t.attainment)} goal achievement (${f1(t.perSched)} per scheduled hour, target ${target}). ${t.daysAtTarget} of ${t.days} days reached target.`);
  if (prev.length) {
    const p = totals(target, prev);
    if (p.perSched) {
      const d = (t.perSched - p.perSched) / p.perSched;
      out.push(`Compared with the previous ${prev.length} day(s) with entries (${f1(p.perSched)} per scheduled hour, ${pct(p.attainment)}): ${d >= 0 ? "up" : "down"} ${Math.abs(Math.round(d * 100))}%.`);
    }
  }
  if (imp.totalMin > 0) {
    const top = imp.rows.slice(0, 3).map((r) => `${r.reason} [${r.cat}] ${f1(r.hours)} h`);
    out.push(`${f1(imp.totalMin / 60)} working hours were affected by stoppages (${pct(imp.schedHrs ? imp.totalMin / 60 / imp.schedHrs : 0)} of ${f0(imp.schedHrs)} scheduled hours), about ${f0(imp.lostBoxes)} boxes. Biggest: ${top.join("; ")}.`);
  } else out.push("No stoppage time was logged.");
  if (t.best && t.worst && t.days > 1) out.push(`Best day ${t.best.day.label} (${f1(t.best.perSched)} per hour, ${f0(t.best.day.boxes)} boxes); weakest ${t.worst.day.label} (${f1(t.worst.perSched)} per hour, ${f0(t.worst.day.boxes)} boxes).`);
  const h = hourStats(days).filter((x) => x.total > 0 || days.some((d) => d.slots?.includes(x.idx)));
  if (h.length > 3) {
    const w = [...h].sort((a, b) => a.avg - b.avg).slice(0, 3);
    out.push(`Weakest hours on average: ${w.map((x) => `${x.label} (${f1(x.avg)})`).join(", ")}.`);
  }
  const sh = shiftStats(days);
  if (sh.A.boxes + sh.B.boxes > 0) out.push(`Shift A made ${f0(sh.A.boxes)} boxes (${f1(sh.A.avgPerSlot)} per hour), shift B ${f0(sh.B.boxes)} (${f1(sh.B.avgPerSlot)} per hour).`);
  if (t.unloggedHrs >= 1) out.push(`${f1(t.unloggedHrs)} scheduled hours have no entry, so the real picture may be better or worse than shown.`);
  return out;
}

function reasonAnswer(q: string, target: number, days: DayRec[], iso: string): string {
  const per = parsePeriod(q, iso, days);
  const where = per.label ? ` ${per.label}` : " across all saved days";
  const imp = reasonImpact(target, per.days);
  if (!per.days.length) return `No hourly entries are saved${where}.`;
  if (!imp.rows.length) return `No stoppage time is logged${where}, so no working hours were affected.`;
  const note = "Hours = stopped minutes ÷ 60 from the hourly entries. When one hour lists several causes, its minutes are split between them.";
  const mt = matchReasons(q, imp.rows);
  if (mt.level !== "none") {
    const rows = mt.rows;
    const min = rows.reduce((s, r) => s + r.min, 0);
    const entries = rows.reduce((s, r) => s + r.entries, 0);
    const byDate = new Map<string, number>();
    for (const r of rows) for (const o of r.occurrences) byDate.set(o.date, (byDate.get(o.date) ?? 0) + o.min);
    const name = mt.level === "cause"
      ? [...new Set(rows.map((r) => r.cat))].join(" + ")
      : rows.slice(0, 3).map((r) => `"${r.reason}"`).join(", ") + (rows.length > 3 ? ` +${rows.length - 3} more` : "");
    const lines = [
      `${name}${where}: ${f1(min / 60)} working hours affected (${f0(min)} min) in ${entries} hourly entries on ${byDate.size} day(s), about ${f0((min / 60) * target)} boxes lost at ${target}/h.`,
      `That is ${pct(imp.schedHrs ? min / 60 / imp.schedHrs : 0)} of the ${f0(imp.schedHrs)} scheduled hours and ${pct(imp.totalMin ? min / imp.totalMin : 0)} of all stoppage time.`,
    ];
    if (rows.length > 1) lines.push(`By reason: ${rows.slice(0, 6).map((r) => `${r.reason} [${r.cat}] ${hrs(r.min)}`).join("; ")}.`);
    if (byDate.size > 1) lines.push(`Worst days: ${[...byDate.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([d, m]) => `${dayLabel(d)} ${hrs(m)}`).join(", ")}.`);
    lines.push(note);
    return lines.join("\n");
  }
  const cats = categoryStats(target, per.days).filter((c) => c.min > 0);
  return [
    `Working hours affected by stoppages${where}: ${f1(imp.totalMin / 60)} h of ${f0(imp.schedHrs)} scheduled hours (${pct(imp.schedHrs ? imp.totalMin / 60 / imp.schedHrs : 0)}), about ${f0(imp.lostBoxes)} boxes lost.`,
    `By cause: ${cats.map((c) => `${c.cat} ${f1(c.min / 60)} h`).join("; ")}.`,
    `Top reasons: ${imp.rows.slice(0, 6).map((r) => `${r.reason} [${r.cat}] ${f1(r.hours)} h`).join("; ")}.`,
    "Ask about one reason to get its hours, for example: \"how many hours were affected by \" followed by the reason, and add today, this week or a date to narrow it.",
    note,
  ].join("\n");
}

function periodAnswer(q: string, target: number, days: DayRec[], iso: string): string {
  const per = parsePeriod(q, iso, days, true);
  if (!per.days.length) return `No hourly entries are saved ${per.label || "for that period"}.`;
  const from = per.from ?? per.days[0].date;
  const to = per.to ?? per.days[per.days.length - 1].date;
  const span = Math.max(1, daysBetween(from, to).length);
  const prev = inRange(days, addDays(from, -span), addDays(from, -1));
  return [`Analysis ${per.label}:`, ...periodFindings(target, per.days, prev).map((x) => "• " + x), "Open Week / date analysis for the charts and day-by-day table."].join("\n");
}

function findDay(q: string, days: DayRec[]): DayRec | undefined {
  const m = q.match(/\b(3[01]|[12]\d|0?[1-9])\b/);
  if (!m) return undefined;
  return days.find((d) => d.label.split(" ")[0] === String(Number(m[1])) && q.includes(d.label.split(" ")[1].toLowerCase())) ?? days.find((d) => d.label.split(" ")[0] === String(Number(m[1])) && /explain|day|on /.test(q));
}

export function answer(question: string, target: number, days: DayRec[], now: Date = new Date()): string {
  if (!days.length) return `${NO_DATA} Enter some hours first and I can answer from them.`;
  const q = question.toLowerCase();
  const t = totals(target, days);
  const cats = categoryStats(target, days);
  const catOf = (name: string) => cats.find((x) => x.cat === name);
  const day = findDay(q, days);
  const iso0 = businessDate(now);

  if (/affect|\blost\b|\bloss|impact|stoppage|stopped|downtime|due to|because|reasons|causes|cost/.test(q) && !/goal|achiev|predict|forecast|expect/.test(q)) return reasonAnswer(q, target, days, iso0);
  if (/analy[sz]|week(ly)?\s+(summary|report|review)|how (was|is|did).*(week|month)/.test(q)) return periodAnswer(q, target, days, iso0);

  if (/predict|forecast|expect|estimate|projection|project|end of (the )?day|how many|what can be|will we|will be|count for today|final count/.test(q) && !day) return forecastText(target, days, now);
  if (/goal|success|achiev|percent|%|attainment/.test(q) && !day) {
    const iso = businessDate(now);
    const wantsToday = /today|now|current/.test(q);
    const d = days.find((x) => x.date === iso) ?? (wantsToday ? undefined : [...days].sort((a, b) => b.date.localeCompare(a.date))[0]);
    if (d) {
      const m = dayMetrics(d, target);
      const p = m.targetBoxes ? (d.boxes / m.targetBoxes) * 100 : 0;
      return `Goal achievement for ${d.date === iso ? "today" : d.label + " (latest day with entries)"}: ${p.toFixed(1)}% — ${f0(d.boxes)} of ${f0(m.targetBoxes)} target boxes (target ${target}/h).\nGap: ${f0(Math.max(0, m.gap))} boxes.\nAverage over the whole day: ${f1(m.perSched)} per scheduled hour (${m.sched} h). Speed while running: ${f1(m.bph)} per running hour (${pct(target ? m.bph / target : 0)} of target), which ignores stopped hours.${d.conflicts ? `\nData check: ${d.conflicts} hour(s) show moulds but a full-hour stoppage. I counted 15 min running for each so the average is not inflated; please correct those entries.` : ""}`;
    }
    if (wantsToday) return `No hours are entered for today yet, so today's goal achievement can't be calculated. Overall attainment so far is ${pct(t.attainment)}, with ${t.daysAtTarget} of ${t.days} days at target.`;
  }
  if (day) {
    const m = dayMetrics(day, target);
    const top = [...day.events].sort((a, b) => b.min - a.min).slice(0, 3);
    return `${day.label}: ${day.boxes} boxes in ${f1(day.workHrs)} h running = ${f1(m.bph)} per running hour; over the full ${m.sched} h day that is ${f1(m.perSched)} per hour (${m.atTarget ? "at/above" : `${f1(Math.max(0, target - m.perSched))} below`} target ${target}).\nLogged stoppages ${f1(m.loggedMin / 60)} h${top.length ? `. Biggest: ${top.map((e) => `${e.cat}: ${e.reason} (${hrs(e.min)})`).join("; ")}` : ""}.\nGap to ${f0(m.targetBoxes)} target boxes: ${f0(m.gap)} (stoppages ${f0(m.downtimeLoss)}, no entry ${f0(m.unloggedLoss)}, speed ${f0(m.speedLoss)}).`;
  }
  if (/worst|lowest|bad/.test(q) && t.worst) {
    const w = t.worst;
    const top = [...w.day.events].sort((a, b) => b.min - a.min)[0];
    return `The worst day was ${w.day.label}: ${w.day.boxes} boxes, ${f1(w.perSched)} per scheduled hour.${top ? ` The biggest cause was ${top.cat}: "${top.reason}" (${hrs(top.min)}).` : " No stoppage was logged for it."}`;
  }
  if (/best|highest/.test(q) && t.best) return `Best day: ${t.best.day.label} at ${f1(t.best.perSched)} per scheduled hour (${t.best.day.boxes} boxes). Days at or above target: ${t.daysAtTarget} of ${t.days}.`;
  if (/summary|overview|month|overall/.test(q)) return lackingSummary(target, days).join("\n");
  if (/lack|weak|problem|issue|where/.test(q) && !/hour/.test(q)) return lackingSummary(target, days).slice(1, 5).join("\n") + `\nSee the recommendations tab for the action plan.`;
  const one = (name: string, label: string) => {
    const c = catOf(name);
    if (!c || !c.count) return `No ${label} stoppage has been logged yet.`;
    const r = reasonStats(days).filter((x) => x.cat === name).slice(0, 3);
    return `${label}: ${c.count} hours, ${f1(c.min / 60)} h lost, ≈ ${f0(c.lostBoxes)} boxes at ${target}/h on ${c.days} days.${r.length ? ` Largest: ${r.map((x) => `${x.reason} (${hrs(x.min)})`).join("; ")}.` : ""}`;
  };
  if (/manpower|late|labour|labor|operator/.test(q)) return one("Manpower", "Manpower");
  if (/pattern|changeover|ptn/.test(q)) return one("Pattern change", "Pattern change");
  if (/breakdown|maintenance|motor|machine/.test(q)) return one("Breakdown", "Breakdown");
  if (/power|electric|kv/.test(q)) return one("Power cut", "Power cut");
  if (/material|sand|shortage/.test(q)) return one("Raw material shortage", "Raw material shortage");
  if (/box|pilot|line empty/.test(q)) return one("Box line", "Box line");
  if (/hour|slot|time of day/.test(q)) {
    const h = hourStats(days);
    const worst = [...h].sort((a, b) => a.avg - b.avg).slice(0, 4);
    const best = [...h].sort((a, b) => b.avg - a.avg).slice(0, 3);
    return `Weakest hours (avg moulds): ${worst.map((x) => `${x.label} (${f1(x.avg)})`).join(", ")}. Strongest: ${best.map((x) => `${x.label} (${f1(x.avg)})`).join(", ")}.`;
  }
  if (/shift/.test(q)) {
    const s = shiftStats(days);
    return `Shift A (07–19): ${f0(s.A.boxes)} boxes, ${f1(s.A.avgPerSlot)} per slot. Shift B (19–07): ${f0(s.B.boxes)} boxes, ${f1(s.B.avgPerSlot)} per slot.`;
  }
  if (/fix|first|priority|recommend|action|improve/.test(q)) {
    const r = buildRecs(target, 0.5, days).slice(0, 3);
    if (!r.length) return "No stoppages or shortfalls to fix yet.";
    return `Top priorities (assuming 50% recovery):\n${r.map((x, i) => `${i + 1}. ${x.title} – ≈ +${f0(x.impact)} boxes. First step: ${x.actions[0]}`).join("\n")}`;
  }
  if (/data|quality|error|missing/.test(q)) {
    const bad = completeness(days).filter((x) => x.missing > 0);
    return bad.length ? `Hours with no entry: ${bad.map((x) => `${x.label}: ${x.missing} of ${x.expected}`).join("; ")}.` : "Every scheduled hour has an entry.";
  }
  if (/target|attain/.test(q)) return `At a target of ${target}/h, the average is ${f1(t.perSched)} per scheduled hour (${pct(t.attainment)}); running speed ${f1(t.bph)}/h. ${t.daysAtTarget} of ${t.days} days made it. The target is set in Admin → Target and escalation.`;
  return `I can answer from the saved hourly entries. Try: summary, worst day, manpower, pattern changes, breakdowns, power cuts, box line, weakest hours, shifts, "explain 27 Oct", data problems, or what to fix first.`;
}

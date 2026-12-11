// Maintenance & Utilities (Foundry OS app 18). Accounts, roles, audit, suite sign-in, the read API, EC2 and the
// scheduled run (cron) come from the shared kit (functions/_kit).
//
// Scheduled run: POST {action:"cron"} (e.g. every hour) makes the preventive work orders that are due. The same
// check also runs whenever someone opens Today or the work orders, so nothing is missed without a schedule.
//
// Optional links (the app works without them), for energy per unit of production:
// - Moulding (06): MOULDING_URL, MOULDING_READ_KEY, MOULDING_ANON_KEY → read "moulds_by_day_part" (from, to).
// - Melting (08):  HEAT_URL, HEAT_READ_KEY, HEAT_ANON_KEY → read "heats" (date), one call per day.
import { all, fail, q, readModule, required, serve, text, type Ctx, type Db, type Row, type SysCtx } from "./_kit/core.ts";
import {
  addDays,
  ASSET_STATUSES,
  cleanAsset,
  cleanChecklistItems,
  cleanCode,
  cleanCompletion,
  cleanDate,
  cleanInt,
  cleanNum,
  cleanPlan,
  cleanSpares,
  cleanTimes,
  codeKey,
  datesIn,
  dayConfig,
  daysBetween,
  dueWork,
  isOverdue,
  isoToLocal,
  KIND_UNIT,
  LIMITS,
  METER_KINDS,
  minutesBetween,
  minutesInWindow,
  mouldsPerDay,
  nextAssetId,
  nextDue,
  nextYearId,
  parseList,
  perUnit,
  PERMS,
  productionDate,
  productionDayBounds,
  reliability,
  ROLES,
  round,
  SETTINGS,
  statusOnClose,
  statusOnOpen,
  utilityDays,
  type AssetStatus,
  type CheckItem,
  type MeterKind,
  type PlanLike,
} from "./_shared/model.ts";
import { backdateOn, historicDate } from "./_shared/historic.ts";

const now = () => new Date().toISOString();
const cfg = (settings: Record<string, string>) => dayConfig(settings);
const todayOf = (settings: Record<string, string>) => {
  const { tz, startHour } = cfg(settings);
  return productionDate(Date.now(), tz, startHour);
};
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const parseJson = <T>(s: unknown, dflt: T): T => {
  try {
    const v = typeof s === "string" ? JSON.parse(s) : s;
    return (v ?? dflt) as T;
  } catch {
    return dflt;
  }
};
const byCode = (a: string, b: string) => String(a).localeCompare(String(b), undefined, { numeric: true });
const intSetting = (s: Record<string, string>, k: string, d: number) => {
  const n = Number(s[k]);
  return Number.isFinite(n) && n >= 0 ? n : d;
};

// ---- shapes ----
const assetOut = (r: Row) => ({
  id: r.id as string,
  asset_id: r.asset_id as string,
  name: r.name as string,
  type: r.type as string,
  location: (r.location ?? "") as string,
  make: (r.make ?? "") as string,
  model: (r.model ?? "") as string,
  serial: (r.serial ?? "") as string,
  install_date: (r.install_date ?? "") as string,
  criticality: (r.criticality ?? "medium") as string,
  status: (r.status ?? "running") as AssetStatus,
  running_hours: num(r.running_hours),
  hours_date: (r.hours_date ?? "") as string,
  notes: (r.notes ?? "") as string,
});
type Asset = ReturnType<typeof assetOut>;
const bdOut = (r: Row, nowMs = Date.now()) => ({
  id: r.id as string,
  bd_id: r.bd_id as string,
  date: r.date as string,
  asset_id: r.asset_id as string,
  asset_name: (r.asset_name ?? "") as string,
  start_at: r.start_at as string,
  end_at: (r.end_at || null) as string | null,
  /** Closed: the recorded minutes. Open: minutes so far. */
  minutes: r.end_at ? Number(r.minutes) || minutesBetween(r.start_at, r.end_at) : minutesBetween(r.start_at, new Date(nowMs).toISOString()),
  status: (r.status ?? "open") as "open" | "closed",
  cause: (r.cause ?? "") as string,
  description: (r.description ?? "") as string,
  action: (r.action ?? "") as string,
  spares: parseJson<{ item: string; qty: number; uom: string }[]>(r.spares, []),
  reported_by: (r.reported_by ?? "") as string,
  closed_by: (r.closed_by ?? "") as string,
});
const planOut = (r: Row): PlanLike & { title: string; checklist: string[] } => ({
  id: r.id as string,
  asset_id: r.asset_id as string,
  title: r.title as string,
  interval_kind: r.interval_kind as "days" | "hours",
  interval_value: Number(r.interval_value) || 1,
  checklist: parseJson<string[]>(r.checklist, []),
  start_date: (r.start_date ?? "") as string,
  start_hours: num(r.start_hours),
  last_done_date: (r.last_done_date || null) as string | null,
  last_done_hours: num(r.last_done_hours),
  active: Number(r.active) !== 0,
});
const woOut = (r: Row) => ({
  id: r.id as string,
  wo_id: r.wo_id as string,
  date: r.date as string,
  asset_id: r.asset_id as string,
  asset_name: (r.asset_name ?? "") as string,
  plan_id: (r.plan_id || null) as string | null,
  bd_id: (r.bd_id || null) as string | null,
  kind: r.kind as "preventive" | "corrective",
  title: r.title as string,
  due_date: (r.due_date || null) as string | null,
  due_hours: num(r.due_hours),
  checklist: parseJson<CheckItem[]>(r.checklist, []),
  status: r.status as "open" | "in_progress" | "done" | "cancelled",
  findings: (r.findings ?? "") as string,
  minutes_spent: num(r.minutes_spent),
  hours_at_done: num(r.hours_at_done),
  started_at: (r.started_at || null) as string | null,
  completed_at: (r.completed_at || null) as string | null,
  completed_by: (r.completed_by ?? "") as string,
  cancel_note: (r.cancel_note ?? "") as string,
  created_by: (r.created_by ?? "") as string,
});
const meterOut = (r: Row) => ({
  id: r.id as string,
  code: r.code as string,
  name: r.name as string,
  kind: r.kind as MeterKind,
  unit: r.unit as string,
  location: (r.location ?? "") as string,
  multiplier: Number(r.multiplier) || 1,
  active: Number(r.active) !== 0,
});
const readingOut = (r: Row) => ({ meter_code: r.meter_code as string, date: r.date as string, reading: Number(r.reading), reset: Number(r.reset) === 1, note: (r.note ?? "") as string, by: (r.by_name ?? "") as string });

// ---- lookups ----
async function one(db: Db, table: string, query: string) {
  return ((await db("GET", table, query)) as Row[])[0] ?? null;
}
async function mustAsset(db: Db, id: unknown) {
  const r = await one(db, "assets", `?asset_id=eq.${q(codeKey(text(id, 20)))}`);
  if (!r) throw fail(404, `Asset ${text(id, 20)} isn't in the register.`);
  return r;
}
async function must(db: Db, table: string, field: string, value: unknown, what: string) {
  const r = await one(db, table, `?${field}=eq.${q(value)}`);
  if (!r) throw fail(404, `${what} ${text(value, 40)} doesn't exist.`);
  return r;
}
function cleanRange(fromIn: unknown, toIn: unknown, today: string, maxDays = LIMITS.rangeDays) {
  const to = toIn ? cleanDate(toIn, "To") : today;
  const from = fromIn ? cleanDate(fromIn, "From") : to;
  if (from > to) throw fail(400, "From must be on or before To.");
  if (daysBetween(from, to) >= maxDays) throw fail(400, `Pick at most ${maxDays} days.`);
  return { from, to };
}
/** Insert under the next yearly ID (BD-/WO-YYYY-####), retrying when someone else took the same number. */
async function insertWithId(db: Db, table: string, field: string, prefix: string, date: string, row: Row): Promise<string> {
  const y = date.slice(0, 4);
  for (let tries = 0; ; tries++) {
    const last = (await db("GET", table, `?date=gte.${y}-01-01&date=lte.${y}-12-31&order=${field}.desc&limit=20`)) as Row[];
    const id = nextYearId(prefix, date, last.map((r) => String(r[field])));
    try {
      await db("POST", table, "", { ...row, [field]: id, date });
      return id;
    } catch (e) {
      if (tries >= 3) throw e;
    }
  }
}
const causesOf = (s: Record<string, string>) => parseList(s.causes);
const locationsOf = (s: Record<string, string>) => parseList(s.locations);

/** Set an asset's status (audited by the caller). */
async function setStatus(db: Db, asset: Row, status: AssetStatus, by: string) {
  if (asset.status === status) return;
  await db("PATCH", "assets", `?id=eq.${q(asset.id)}`, { status, updated_at: now(), updated_by: by });
}
/** After a work order or breakdown ends: back to running unless something else still holds the asset. */
async function settleAsset(db: Db, assetId: string, by: string) {
  const a = await one(db, "assets", `?asset_id=eq.${q(assetId)}`);
  if (!a || a.status === "retired") return;
  const [openBd, wip] = await Promise.all([one(db, "breakdowns", `?asset_id=eq.${q(assetId)}&status=eq.open&limit=1`), one(db, "work_orders", `?asset_id=eq.${q(assetId)}&status=eq.in_progress&limit=1`)]);
  await setStatus(db, a, openBd ? "down" : wip ? "maintenance" : "running", by);
}

// ---- preventive work orders ----
/** Make the work orders that are due now. Safe to run any number of times (one open work order per plan). */
async function generateDue(db: Db, settings: Record<string, string>, by: string, asOf?: string) {
  // asOf: historic entry only (checked by the caller): make the work orders that were due on that date, dated that date.
  const today = asOf ?? todayOf(settings);
  const [plans, assets, open] = await Promise.all([all(db, "pm_plans", "?active=eq.1"), all(db, "assets"), all(db, "work_orders", "?status=neq.done&status=neq.cancelled")]);
  const hours = new Map<string, number>();
  const retired = new Set<string>();
  const names = new Map<string, string>();
  for (const a of assets) {
    if (a.running_hours !== null && a.running_hours !== undefined && a.running_hours !== "") hours.set(codeKey(a.asset_id), Number(a.running_hours));
    if (a.status === "retired") retired.add(codeKey(a.asset_id));
    names.set(codeKey(a.asset_id), a.name);
  }
  const openPlans = new Set(open.map((w) => String(w.plan_id ?? "")).filter(Boolean));
  const list = plans.map(planOut);
  const due = dueWork(list, hours, openPlans, today, intSetting(settings, "pm_lead_days", 3), intSetting(settings, "pm_lead_hours", 24), retired);
  const made: string[] = [];
  for (const d of due) {
    const p = list.find((x) => x.id === d.plan_id)!;
    const wo_id = await insertWithId(db, "work_orders", "wo_id", "WO", today, {
      asset_id: p.asset_id,
      asset_name: names.get(codeKey(p.asset_id)) ?? "",
      plan_id: p.id,
      kind: "preventive",
      title: p.title,
      due_date: d.due_date,
      due_hours: d.due_hours,
      checklist: JSON.stringify(p.checklist.map((item) => ({ item, done: false, note: "" }))),
      status: "open",
      created_by: by,
      created_at: now(),
      updated_at: now(),
    });
    // Two runs at the same moment: keep the first work order for the plan and drop the other.
    const twins = (await all(db, "work_orders", `?plan_id=eq.${q(p.id)}&status=neq.done&status=neq.cancelled`)).sort((a, b) => byCode(a.wo_id, b.wo_id));
    if (twins.length > 1 && twins[0].wo_id !== wo_id) {
      await db("DELETE", "work_orders", `?wo_id=eq.${q(wo_id)}`);
      continue;
    }
    made.push(wo_id);
  }
  return { made, date: today };
}

/** generateDue from a person's request, with the work orders it made written to the audit log. */
async function generateAudited(c: Ctx, by: string, asOfIn?: unknown) {
  const today = todayOf(c.settings);
  const h = historicDate(asOfIn, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Work order date" });
  const r = await generateDue(c.db, c.settings, by, h.backdated ? h.date : undefined);
  if (r.made.length) await c.audit("wo.generate", r.made.join(","), { by, date: r.date, ...(h.backdated ? { backdated: true, entered_on: today } : {}) });
  return r;
}

/** Moulds and heats per production date from Moulding and Melting. null = not connected. */
async function production(dates: string[]) {
  const from = dates[0];
  const to = dates[dates.length - 1];
  let moulds: Map<string, number> | null = null;
  let mouldsError: string | null = null;
  try {
    const rows = await readModule<{ date: string; part_no: string; moulds: number }[]>("MOULDING", "moulds_by_day_part", { from, to });
    if (rows !== null) moulds = mouldsPerDay(Array.isArray(rows) ? rows : []);
  } catch (e: any) {
    mouldsError = String(e?.message ?? e).slice(0, 200);
  }
  let heats: Map<string, number> | null = null;
  let heatsError: string | null = null;
  if (process.env.HEAT_URL && process.env.HEAT_READ_KEY) {
    heats = new Map();
    const res = await Promise.all(
      dates.map(async (d) => {
        try {
          const l = await readModule<unknown[]>("HEAT", "heats", { date: d });
          return [d, Array.isArray(l) ? l.length : null] as const;
        } catch (e: any) {
          heatsError = String(e?.message ?? e).slice(0, 200);
          return [d, null] as const;
        }
      }),
    );
    for (const [d, n] of res) if (n !== null) heats.set(d, n);
  }
  return {
    moulds,
    heats,
    state: {
      moulding: { connected: moulds !== null || mouldsError !== null, error: mouldsError },
      melting: { connected: heats !== null, error: heatsError },
    },
  };
}

async function breakdownsBetween(db: Db, from: string, to: string) {
  return (await all(db, "breakdowns", `?date=gte.${q(from)}&date=lte.${q(to)}`)).map((r) => bdOut(r)).sort((a, b) => a.start_at.localeCompare(b.start_at));
}
/** Breakdowns that touch a time window: started before its end and not ended before its start. */
async function breakdownsTouching(db: Db, startIso: string, endIso: string, fromDate: string) {
  const [inRange, open] = await Promise.all([all(db, "breakdowns", `?date=gte.${q(addDays(fromDate, -31))}`), all(db, "breakdowns", "?status=eq.open")]);
  const seen = new Set<string>();
  return [...inRange, ...open]
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .filter((r) => r.start_at < endIso && (!r.end_at || r.end_at > startIso));
}
async function minutesToday(db: Db, settings: Record<string, string>) {
  const { tz, startHour } = cfg(settings);
  const date = todayOf(settings);
  const win = productionDayBounds(date, tz, startHour);
  const rows = await breakdownsTouching(db, win.start, win.end, date);
  return rows.reduce((s, r) => s + minutesInWindow(r.start_at, r.end_at || null, win.start, win.end, Date.now()), 0);
}

const actions: Record<string, (c: Ctx, b: Row) => Promise<unknown>> = {
  /** Today: assets down, open breakdowns, downtime today, work orders due and overdue, meter readings to take. */
  async overview(c) {
    c.need("maint.view");
    await generateAudited(c, "Scheduler").catch(() => null);
    const today = todayOf(c.settings);
    const [assets, openBd, wos, meters, readings, mins] = await Promise.all([
      all(c.db, "assets"),
      all(c.db, "breakdowns", "?status=eq.open"),
      all(c.db, "work_orders", "?status=neq.done&status=neq.cancelled"),
      all(c.db, "meters", "?active=eq.1"),
      all(c.db, "meter_readings", `?date=eq.${q(today)}`),
      minutesToday(c.db, c.settings),
    ]);
    const list = assets.map(assetOut);
    const hours = new Map(list.map((a) => [codeKey(a.asset_id), a.running_hours ?? undefined]));
    const wo = wos.map(woOut).map((w) => ({ ...w, overdue: isOverdue(w, today, hours.get(codeKey(w.asset_id)) ?? undefined) }));
    const readSet = new Set(readings.map((r) => codeKey(r.meter_code)));
    return {
      today,
      down: list.filter((a) => a.status === "down" || a.status === "maintenance").sort((a, b) => byCode(a.asset_id, b.asset_id)),
      breakdowns: openBd.map((r) => bdOut(r)).sort((a, b) => a.start_at.localeCompare(b.start_at)),
      work_orders: wo.sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.due_date ?? "9").localeCompare(String(b.due_date ?? "9")) || byCode(a.wo_id, b.wo_id)),
      meters_unread: meters.map(meterOut).filter((m) => !readSet.has(codeKey(m.code))),
      stats: {
        assets: list.filter((a) => a.status !== "retired").length,
        down: list.filter((a) => a.status === "down").length,
        maintenance: list.filter((a) => a.status === "maintenance").length,
        open_breakdowns: openBd.length,
        breakdown_minutes_today: mins,
        wo_open: wo.length,
        wo_overdue: wo.filter((w) => w.overdue).length,
        meters: meters.length,
        meters_read: meters.filter((m) => readSet.has(codeKey(m.code))).length,
      },
    };
  },

  async options(c) {
    c.need("maint.view");
    const [assets, meters] = await Promise.all([all(c.db, "assets"), all(c.db, "meters")]);
    return {
      today: todayOf(c.settings),
      assets: assets.map(assetOut).sort((a, b) => byCode(a.asset_id, b.asset_id)),
      meters: meters.map(meterOut).sort((a, b) => byCode(a.code, b.code)),
      causes: causesOf(c.settings),
      locations: locationsOf(c.settings),
    };
  },

  // ---- asset register ----
  async "assets.list"(c) {
    c.need("maint.view");
    const [assets, plans, wos] = await Promise.all([all(c.db, "assets"), all(c.db, "pm_plans", "?active=eq.1"), all(c.db, "work_orders", "?status=neq.done&status=neq.cancelled")]);
    const today = todayOf(c.settings);
    return {
      rows: assets
        .map(assetOut)
        .map((a) => {
          const mine = wos.map(woOut).filter((w) => w.asset_id === a.asset_id);
          return { ...a, plans: plans.filter((p) => p.asset_id === a.asset_id).length, wo_open: mine.length, wo_overdue: mine.filter((w) => isOverdue(w, today, a.running_hours ?? undefined)).length };
        })
        .sort((a, b) => byCode(a.asset_id, b.asset_id)),
    };
  },
  async "assets.get"(c, b) {
    c.need("maint.view");
    const r = await mustAsset(c.db, b.asset_id);
    const a = assetOut(r);
    const today = todayOf(c.settings);
    const { tz, startHour } = cfg(c.settings);
    const [bds, plans, wos, hrs] = await Promise.all([
      all(c.db, "breakdowns", `?asset_id=eq.${q(a.asset_id)}&order=start_at.desc&limit=200`),
      all(c.db, "pm_plans", `?asset_id=eq.${q(a.asset_id)}`),
      all(c.db, "work_orders", `?asset_id=eq.${q(a.asset_id)}&order=created_at.desc&limit=200`),
      all(c.db, "asset_hours", `?asset_id=eq.${q(a.asset_id)}&order=at.desc&limit=50`),
    ]);
    const from = addDays(today, -89);
    const win = { start: productionDayBounds(from, tz, startHour).start, end: productionDayBounds(today, tz, startHour).end };
    const bdList = bds.map((x) => bdOut(x));
    return {
      asset: a,
      breakdowns: bdList,
      plans: plans.map(planOut).map((p) => ({ ...p, ...nextDue(p) })),
      work_orders: wos.map(woOut).map((w) => ({ ...w, overdue: isOverdue(w, today, a.running_hours ?? undefined) })),
      hours: hrs.map((h) => ({ date: h.date as string, hours: Number(h.hours), note: (h.note ?? "") as string, by: (h.by_name ?? "") as string, at: h.at as string })),
      reliability: { from, to: today, ...reliability([a.asset_id], bdList, win.start, win.end, Date.now())[0] },
    };
  },
  async "assets.save"(c, b) {
    c.need("maint.approve");
    const a = cleanAsset(b, locationsOf(c.settings));
    if (b.asset_id) {
      const ex = await mustAsset(c.db, b.asset_id);
      await c.db("PATCH", "assets", `?id=eq.${q(ex.id)}`, { ...a, updated_at: now(), updated_by: c.me.name });
      await c.audit("assets.update", ex.asset_id, a);
      return { asset_id: ex.asset_id };
    }
    for (let tries = 0; ; tries++) {
      const ids = (await all(c.db, "assets")).map((x) => String(x.asset_id));
      const asset_id = nextAssetId(ids);
      try {
        await c.db("POST", "assets", "", { ...a, asset_id, status: "running", created_at: now(), updated_at: now(), updated_by: c.me.name });
        await c.audit("assets.create", asset_id, a);
        return { asset_id };
      } catch (e) {
        if (tries >= 3) throw e;
      }
    }
  },
  /** Running / under maintenance / retired by hand. "Down" comes only from a breakdown. */
  async "assets.status"(c, b) {
    c.need("maint.approve");
    const r = await mustAsset(c.db, b.asset_id);
    const to = text(b.status, 20) as AssetStatus;
    if (!ASSET_STATUSES.includes(to) || to === "down") throw fail(400, "Set running, maintenance or retired. An asset goes down by reporting a breakdown.");
    const openBd = await one(c.db, "breakdowns", `?asset_id=eq.${q(r.asset_id)}&status=eq.open&limit=1`);
    if (openBd && to !== "retired") throw fail(400, `${openBd.bd_id} is still open on this asset. Close the breakdown first.`);
    const note = required(b.note, "A reason", 300);
    await setStatus(c.db, r, to, c.me.name);
    await c.audit("assets.status", r.asset_id, { from: r.status, to, note });
    return { ok: true };
  },
  /** A running-hours reading for the asset (drives hours-based maintenance plans). */
  async "assets.hours"(c, b) {
    c.need("maint.edit");
    const r = await mustAsset(c.db, b.asset_id);
    const hours = cleanNum(b.hours, "Running hours", LIMITS.hours, { dp: 1 }) as number;
    const note = text(b.note, 300);
    const prev = num(r.running_hours);
    if (prev !== null && hours < prev && !note) throw fail(400, `The last reading was ${prev} h. A lower reading needs a note (e.g. hour meter replaced).`);
    const date = todayOf(c.settings);
    await c.db("POST", "asset_hours", "", { asset_id: r.asset_id, date, hours, note, at: now(), by_name: c.me.name });
    await c.db("PATCH", "assets", `?id=eq.${q(r.id)}`, { running_hours: hours, hours_date: date, updated_at: now(), updated_by: c.me.name });
    await c.audit("assets.hours", r.asset_id, { hours, was: prev, note });
    const made = await generateAudited(c, c.me.name).catch(() => ({ made: [] as string[] }));
    return { ok: true, made: made.made };
  },

  // ---- breakdowns ----
  async "bd.list"(c, b) {
    c.need("maint.view");
    const { from, to } = cleanRange(b.from, b.to, todayOf(c.settings));
    const asset = codeKey(text(b.asset, 20));
    const cause = text(b.cause, 60);
    const status = text(b.status, 10);
    const rows = (await breakdownsBetween(c.db, from, to)).filter((r) => (!asset || codeKey(r.asset_id) === asset) && (!cause || r.cause === cause) && (!status || r.status === status));
    return { from, to, rows, causes: causesOf(c.settings) };
  },
  /** Report a breakdown. Open (no end) puts the asset down; with an end it is recorded as already over. */
  async "bd.open"(c, b) {
    c.need("maint.edit");
    const { tz, startHour } = cfg(c.settings);
    const r = await mustAsset(c.db, b.asset_id);
    if (r.status === "retired") throw fail(400, `${r.asset_id} is retired.`);
    const t = cleanTimes(b.start, b.end, tz, Date.now());
    const causes = causesOf(c.settings);
    const cause = required(b.cause, "Cause", 60);
    if (causes.length && !causes.includes(cause)) throw fail(400, `Cause must be one of: ${causes.join(", ")}.`);
    const description = required(b.description, "What happened", 1000);
    if (!t.end) {
      const dup = await one(c.db, "breakdowns", `?asset_id=eq.${q(r.asset_id)}&status=eq.open&limit=1`);
      if (dup) throw fail(400, `${dup.bd_id} is already open on ${r.asset_id}. Close it or add to it.`);
    }
    const spares = cleanSpares(b.spares);
    const action = text(b.action_taken, 1000);
    const date = productionDate(Date.parse(t.start), tz, startHour);
    const row = {
      asset_id: r.asset_id,
      asset_name: r.name,
      start_at: t.start,
      end_at: t.end,
      minutes: t.end ? minutesBetween(t.start, t.end) : null,
      status: t.end ? "closed" : "open",
      cause,
      description,
      action,
      spares: JSON.stringify(spares),
      reported_by: c.me.name,
      closed_by: t.end ? c.me.name : null,
      created_at: now(),
      updated_at: now(),
      updated_by: c.me.name,
    };
    const bd_id = await insertWithId(c.db, "breakdowns", "bd_id", "BD", date, row);
    if (!t.end) await setStatus(c.db, r, statusOnOpen(r.status as AssetStatus), c.me.name);
    await c.audit("bd.open", bd_id, { asset: r.asset_id, start: t.start, end: t.end, cause, description });
    return { bd_id };
  },
  /** Close a breakdown: end time, action taken, spares used. The asset goes back to running. */
  async "bd.close"(c, b) {
    c.need("maint.edit");
    const { tz } = cfg(c.settings);
    const r = await must(c.db, "breakdowns", "bd_id", text(b.bd_id, 20), "Breakdown");
    if (r.status !== "open") throw fail(400, `${r.bd_id} is already closed.`);
    const end = cleanTimes(isoToLocal(r.start_at, tz), b.end, tz, Date.now(), true).end!;
    const action = required(b.action_taken, "Action taken", 1000);
    const causes = causesOf(c.settings);
    const cause = text(b.cause, 60) || r.cause;
    if (cause !== r.cause && causes.length && !causes.includes(cause)) throw fail(400, `Cause must be one of: ${causes.join(", ")}.`);
    const spares = cleanSpares(b.spares);
    const minutes = minutesBetween(r.start_at, end);
    await c.db("PATCH", "breakdowns", `?id=eq.${q(r.id)}`, { end_at: end, minutes, status: "closed", action, cause, spares: JSON.stringify(spares), closed_by: c.me.name, updated_at: now(), updated_by: c.me.name });
    await settleAsset(c.db, r.asset_id, c.me.name);
    await c.audit("bd.close", r.bd_id, { end, minutes, action, cause, spares });
    return { ok: true, minutes };
  },
  /** Correct a breakdown. Open ones: anyone who records breakdowns; closed ones: a manager. */
  async "bd.update"(c, b) {
    const r = await must(c.db, "breakdowns", "bd_id", text(b.bd_id, 20), "Breakdown");
    c.need(r.status === "closed" ? "maint.approve" : "maint.edit");
    const { tz, startHour } = cfg(c.settings);
    const t = cleanTimes(b.start, r.status === "closed" ? b.end : "", tz, Date.now(), r.status === "closed");
    const causes = causesOf(c.settings);
    const cause = required(b.cause, "Cause", 60);
    if (cause !== r.cause && causes.length && !causes.includes(cause)) throw fail(400, `Cause must be one of: ${causes.join(", ")}.`);
    const patch: Row = {
      start_at: t.start,
      date: productionDate(Date.parse(t.start), tz, startHour),
      cause,
      description: required(b.description, "What happened", 1000),
      action: text(b.action_taken, 1000),
      spares: JSON.stringify(cleanSpares(b.spares)),
      updated_at: now(),
      updated_by: c.me.name,
    };
    if (r.status === "closed") Object.assign(patch, { end_at: t.end, minutes: minutesBetween(t.start, t.end!) });
    await c.db("PATCH", "breakdowns", `?id=eq.${q(r.id)}`, patch);
    await c.audit("bd.update", r.bd_id, { ...patch, was: { start: r.start_at, end: r.end_at, cause: r.cause } });
    return { ok: true };
  },
  /** MTBF, MTTR and availability per asset over a range of production days (calendar time). */
  async reliability(c, b) {
    c.need("maint.view");
    const today = todayOf(c.settings);
    const { from, to } = cleanRange(b.from || addDays(today, -29), b.to, today);
    const { tz, startHour } = cfg(c.settings);
    const win = { start: productionDayBounds(from, tz, startHour).start, end: productionDayBounds(to, tz, startHour).end };
    const [assets, bds] = await Promise.all([all(c.db, "assets"), breakdownsTouching(c.db, win.start, win.end, from)]);
    const list = assets.map(assetOut).filter((a) => a.status !== "retired" || bds.some((x) => x.asset_id === a.asset_id));
    const rel = reliability(list.map((a) => a.asset_id), bds.map((x) => ({ asset_id: x.asset_id, start_at: x.start_at, end_at: x.end_at || null })), win.start, win.end, Date.now());
    return { from, to, rows: rel.map((r) => ({ ...r, ...list.find((a) => a.asset_id === r.asset_id)! })).sort((a, b) => b.downtime_min - a.downtime_min || byCode(a.asset_id, b.asset_id)) };
  },

  // ---- preventive maintenance ----
  async "plans.list"(c) {
    c.need("maint.view");
    const [plans, assets, wos] = await Promise.all([all(c.db, "pm_plans"), all(c.db, "assets"), all(c.db, "work_orders", "?status=neq.done&status=neq.cancelled")]);
    const am = new Map(assets.map((a) => [a.asset_id, assetOut(a)]));
    return {
      rows: plans
        .map(planOut)
        .map((p) => ({ ...p, ...nextDue(p), asset_name: am.get(p.asset_id)?.name ?? "", running_hours: am.get(p.asset_id)?.running_hours ?? null, open_wo: wos.find((w) => w.plan_id === p.id)?.wo_id ?? null }))
        .sort((a, b) => byCode(a.asset_id, b.asset_id) || a.title.localeCompare(b.title)),
    };
  },
  async "plans.save"(c, b) {
    c.need("maint.approve");
    const p = cleanPlan(b);
    const active = b.active === false || b.active === "0" ? 0 : 1;
    const fields = { ...p, checklist: JSON.stringify(p.checklist), active, updated_at: now(), updated_by: c.me.name };
    if (b.id) {
      const ex = await must(c.db, "pm_plans", "id", b.id, "Plan");
      await c.db("PATCH", "pm_plans", `?id=eq.${q(ex.id)}`, fields);
      await c.audit("plans.update", `${ex.asset_id} ${p.title}`, { ...p, active });
    } else {
      const a = await mustAsset(c.db, b.asset_id);
      await c.db("POST", "pm_plans", "", { ...fields, asset_id: a.asset_id, created_at: now() });
      await c.audit("plans.create", `${a.asset_id} ${p.title}`, p);
    }
    const made = await generateAudited(c, c.me.name, b.as_of);
    return { ok: true, made: made.made };
  },

  // ---- work orders ----
  async "wo.list"(c, b) {
    c.need("maint.view");
    await generateAudited(c, "Scheduler").catch(() => null);
    const today = todayOf(c.settings);
    const status = text(b.status, 20);
    let rows: Row[];
    if (status === "done" || status === "cancelled") {
      const { from, to } = cleanRange(b.from || addDays(today, -89), b.to, today);
      rows = await all(c.db, "work_orders", `?status=eq.${q(status)}&date=gte.${q(from)}&date=lte.${q(to)}`);
    } else rows = await all(c.db, "work_orders", status ? `?status=eq.${q(status)}` : "?status=neq.done&status=neq.cancelled");
    const assets = await all(c.db, "assets");
    const hours = new Map(assets.map((a) => [a.asset_id as string, num(a.running_hours) ?? undefined]));
    return {
      today,
      rows: rows
        .map(woOut)
        .map((w) => ({ ...w, overdue: isOverdue(w, today, hours.get(w.asset_id)), running_hours: hours.get(w.asset_id) ?? null }))
        .sort((a, b) => Number(b.overdue) - Number(a.overdue) || String(a.due_date ?? "9").localeCompare(String(b.due_date ?? "9")) || byCode(a.wo_id, b.wo_id)),
    };
  },
  async "wo.get"(c, b) {
    c.need("maint.view");
    const r = await must(c.db, "work_orders", "wo_id", text(b.wo_id, 20), "Work order");
    const a = await one(c.db, "assets", `?asset_id=eq.${q(r.asset_id)}`);
    const w = woOut(r);
    return { wo: { ...w, overdue: isOverdue(w, todayOf(c.settings), num(a?.running_hours) ?? undefined) }, asset: a ? assetOut(a) : null };
  },
  /** A corrective (or one-off) work order, optionally for a breakdown. */
  async "wo.create"(c, b) {
    c.need("maint.edit");
    const a = await mustAsset(c.db, b.asset_id);
    const title = required(b.title, "What needs doing", 120);
    const checklist = cleanChecklistItems(b.checklist);
    const due_date = b.due_date ? cleanDate(b.due_date, "Due date") : null;
    let bd_id: string | null = null;
    let bdDate: string | null = null;
    if (text(b.bd_id, 20)) {
      const bd = await must(c.db, "breakdowns", "bd_id", text(b.bd_id, 20), "Breakdown");
      if (bd.asset_id !== a.asset_id) throw fail(400, `${bd.bd_id} is on ${bd.asset_id}, not ${a.asset_id}.`);
      bd_id = bd.bd_id;
      bdDate = bd.date ? String(bd.date) : null;
    }
    // Historic entry (go-live migration): an Admin may date the work order earlier, never before its breakdown.
    const today = todayOf(c.settings);
    const { date: woDate, backdated } = historicDate(b.date, { today, allowed: backdateOn(c.settings), isAdmin: c.isAdmin, label: "Work order date", notBefore: bdDate, notBeforeLabel: "the breakdown" });
    const wo_id = await insertWithId(c.db, "work_orders", "wo_id", "WO", woDate, {
      asset_id: a.asset_id,
      asset_name: a.name,
      bd_id,
      kind: "corrective",
      title,
      due_date,
      due_hours: null,
      checklist: JSON.stringify(checklist.map((item) => ({ item, done: false, note: "" }))),
      status: "open",
      created_by: c.me.name,
      created_at: now(),
      updated_at: now(),
    });
    await c.audit("wo.create", wo_id, { asset: a.asset_id, title, due_date, bd_id, ...(backdated ? { date: woDate, backdated: true, entered_on: today } : {}) });
    return { wo_id };
  },
  /** Start work: the asset is under maintenance (unless it is down with a breakdown). */
  async "wo.start"(c, b) {
    c.need("maint.edit");
    const r = await must(c.db, "work_orders", "wo_id", text(b.wo_id, 20), "Work order");
    if (r.status !== "open") throw fail(400, `${r.wo_id} is ${r.status.replace("_", " ")}.`);
    await c.db("PATCH", "work_orders", `?id=eq.${q(r.id)}`, { status: "in_progress", started_at: now(), updated_at: now() });
    const a = await one(c.db, "assets", `?asset_id=eq.${q(r.asset_id)}`);
    if (a && a.status === "running") await setStatus(c.db, a, "maintenance", c.me.name);
    await c.audit("wo.start", r.wo_id, { asset: r.asset_id });
    return { ok: true };
  },
  /** Complete with the checklist. A preventive work order moves its plan on to the next due date or hours. */
  async "wo.complete"(c, b) {
    c.need("maint.edit");
    const r = await must(c.db, "work_orders", "wo_id", text(b.wo_id, 20), "Work order");
    if (r.status !== "open" && r.status !== "in_progress") throw fail(400, `${r.wo_id} is ${r.status}.`);
    const w = woOut(r);
    const checklist = cleanCompletion(w.checklist, b.checklist);
    const findings = text(b.findings, 2000);
    const minutes_spent = cleanInt(b.minutes_spent, "Time spent (minutes)", 0, 100_000, true);
    const today = todayOf(c.settings);
    const done_date = b.done_date ? cleanDate(b.done_date, "Done on") : today;
    if (done_date > today) throw fail(400, "Done on can't be in the future.");
    if (backdateOn(c.settings) && r.date && done_date < String(r.date)) throw fail(400, `Done on can't be before the work order (${r.date}).`);
    const a = await one(c.db, "assets", `?asset_id=eq.${q(r.asset_id)}`);
    const hours_at_done = cleanNum(b.hours_at_done, "Running hours when done", LIMITS.hours, { optional: true, dp: 1 }) ?? num(a?.running_hours);
    const plan = w.plan_id ? await one(c.db, "pm_plans", `?id=eq.${q(w.plan_id)}`) : null;
    if (plan && plan.interval_kind === "hours" && hours_at_done === null) throw fail(400, "Enter the running hours when the work was done (the plan counts running hours).");
    await c.db("PATCH", "work_orders", `?id=eq.${q(r.id)}`, { status: "done", checklist: JSON.stringify(checklist), findings, minutes_spent, hours_at_done, completed_at: now(), completed_by: c.me.name, updated_at: now() });
    if (plan) await c.db("PATCH", "pm_plans", `?id=eq.${q(plan.id)}`, { last_done_date: done_date, last_done_hours: hours_at_done, updated_at: now(), updated_by: c.me.name });
    if (a && hours_at_done !== null && (num(a.running_hours) ?? -1) < hours_at_done) await c.db("PATCH", "assets", `?id=eq.${q(a.id)}`, { running_hours: hours_at_done, hours_date: today, updated_at: now() });
    await settleAsset(c.db, r.asset_id, c.me.name);
    await c.audit("wo.complete", r.wo_id, { done_date, findings, minutes_spent, hours_at_done, not_done: checklist.filter((x) => !x.done).map((x) => x.item) });
    return { ok: true };
  },
  async "wo.cancel"(c, b) {
    c.need("maint.approve");
    const r = await must(c.db, "work_orders", "wo_id", text(b.wo_id, 20), "Work order");
    if (r.status !== "open" && r.status !== "in_progress") throw fail(400, `${r.wo_id} is ${r.status}.`);
    const note = required(b.note, "A reason", 300);
    await c.db("PATCH", "work_orders", `?id=eq.${q(r.id)}`, { status: "cancelled", cancel_note: note, completed_by: c.me.name, completed_at: now(), updated_at: now() });
    // A cancelled preventive order counts the plan from today, so it doesn't come straight back.
    if (r.plan_id) await c.db("PATCH", "pm_plans", `?id=eq.${q(r.plan_id)}`, { last_done_date: todayOf(c.settings), updated_at: now(), updated_by: c.me.name });
    await settleAsset(c.db, r.asset_id, c.me.name);
    await c.audit("wo.cancel", r.wo_id, { note });
    return { ok: true };
  },
  async "wo.generate"(c, b) {
    c.need("maint.edit");
    return generateAudited(c, c.me.name, b.as_of);
  },

  // ---- utilities ----
  async "meters.save"(c, b) {
    c.need("maint.approve");
    const code = cleanCode(b.code, "Meter code");
    const name = required(b.name, "Meter name", 80);
    const kind = text(b.kind, 10) as MeterKind;
    if (!METER_KINDS.includes(kind)) throw fail(400, "Kind must be power, water, air or gas.");
    const unit = text(b.unit, 12) || KIND_UNIT[kind];
    const multiplier = cleanNum(b.multiplier, "Multiplier", LIMITS.multiplier, { optional: true, dp: 4, positive: true }) ?? 1;
    const active = b.active === false || b.active === "0" ? 0 : 1;
    const fields = { code, code_key: codeKey(code), name, kind, unit, location: text(b.location, 60), multiplier, active, updated_at: now(), updated_by: c.me.name };
    const clash = await one(c.db, "meters", `?code_key=eq.${q(codeKey(code))}`);
    if (b.id) {
      const ex = await must(c.db, "meters", "id", b.id, "Meter");
      if (clash && clash.id !== ex.id) throw fail(400, `Meter ${code} already exists.`);
      if (ex.code_key !== codeKey(code) && (await one(c.db, "meter_readings", `?meter_code=eq.${q(ex.code)}&limit=1`))) throw fail(400, "This meter has readings, so its code can't change.");
      await c.db("PATCH", "meters", `?id=eq.${q(ex.id)}`, fields);
      await c.audit("meters.update", code, fields);
      return { ok: true };
    }
    if (clash) throw fail(400, `Meter ${code} already exists.`);
    await c.db("POST", "meters", "", { ...fields, created_at: now() });
    await c.audit("meters.create", code, fields);
    return { ok: true };
  },
  /** The reading sheet for one production date: each meter's previous reading and the day's reading. */
  async "readings.day"(c, b) {
    c.need("maint.view");
    const today = todayOf(c.settings);
    const date = b.date ? cleanDate(b.date) : today;
    const [meters, rs] = await Promise.all([all(c.db, "meters"), all(c.db, "meter_readings", `?date=gte.${q(addDays(date, -60))}&date=lte.${q(addDays(date, 1))}`)]);
    const list = rs.map(readingOut);
    return {
      date,
      today,
      rows: meters
        .map(meterOut)
        .filter((m) => m.active || list.some((r) => r.meter_code === m.code && r.date === date))
        .sort((a, b) => a.kind.localeCompare(b.kind) || byCode(a.code, b.code))
        .map((m) => {
          const mine = list.filter((r) => codeKey(r.meter_code) === codeKey(m.code)).sort((a, b) => a.date.localeCompare(b.date));
          const prev = [...mine].reverse().find((r) => r.date < date) ?? null;
          const cur = mine.find((r) => r.date === date) ?? null;
          const value = cur && prev && !cur.reset && cur.reading >= prev.reading ? round((cur.reading - prev.reading) * m.multiplier, 2) : null;
          return { meter: m, prev, reading: cur, consumption: value, days: prev ? daysBetween(prev.date, date) : null };
        }),
    };
  },
  /** Save the day's readings (cumulative). A lower reading than the day before needs "meter reset". */
  async "readings.save"(c, b) {
    c.need("maint.edit");
    const today = todayOf(c.settings);
    const date = cleanDate(b.date);
    if (date > today) throw fail(400, "Readings can't be for a future date.");
    const meters = new Map((await all(c.db, "meters")).map((m) => [m.code_key as string, meterOut(m)]));
    const rs = (await all(c.db, "meter_readings", `?date=gte.${q(addDays(date, -60))}&date=lte.${q(addDays(date, 60))}`)).map((r) => ({ ...readingOut(r), id: r.id as string }));
    let saved = 0;
    for (const x of (Array.isArray(b.readings) ? b.readings : []).slice(0, 200)) {
      if (!x || x.reading === undefined || x.reading === null || String(x.reading).trim() === "") continue;
      const m = meters.get(codeKey(text(x.meter_code, 40)));
      if (!m) throw fail(400, `Meter ${text(x.meter_code, 40)} doesn't exist.`);
      const reading = cleanNum(x.reading, `Reading of ${m.code}`, LIMITS.reading, { dp: 3 }) as number;
      const reset = x.reset === true || x.reset === "1" || x.reset === 1;
      const note = text(x.note, 300);
      if (reset && !note) throw fail(400, `Say why ${m.code} was reset (meter replaced, rolled over…).`);
      const mine = rs.filter((r) => codeKey(r.meter_code) === codeKey(m.code)).sort((a, b) => a.date.localeCompare(b.date));
      const prev = [...mine].reverse().find((r) => r.date < date);
      const next = mine.find((r) => r.date > date);
      if (!reset && prev && reading < prev.reading) throw fail(400, `${m.code}: ${reading} is lower than ${prev.reading} on ${prev.date}. Tick "meter reset" if the meter was replaced.`);
      if (next && !next.reset && reading > next.reading) throw fail(400, `${m.code}: ${reading} is higher than ${next.reading} on ${next.date}.`);
      const ex = mine.find((r) => r.date === date);
      const row = { reading, reset: reset ? 1 : 0, note, at: now(), by_name: c.me.name };
      if (ex) {
        if (ex.reading === reading && ex.reset === reset && ex.note === note) continue;
        await c.db("PATCH", "meter_readings", `?id=eq.${q(ex.id)}`, row);
        await c.audit("readings.update", `${m.code} ${date}`, { ...row, was: ex.reading });
      } else {
        await c.db("POST", "meter_readings", "", { ...row, reading_key: `${codeKey(m.code)}|${date}`, meter_code: m.code, date });
        await c.audit("readings.create", `${m.code} ${date}`, row);
      }
      saved++;
    }
    return { ok: true, saved };
  },
  /**
   * Consumption per day and kind, with production from Moulding and Melting when connected:
   * kWh per mould and kWh per heat (complete power days only). At most 31 days (Melting is read day by day).
   */
  async "utilities.report"(c, b) {
    c.need("maint.view");
    const today = todayOf(c.settings);
    const { from, to } = cleanRange(b.from || addDays(today, -6), b.to, today, 31);
    const dates = datesIn(from, to);
    const [meters, rs, prod] = await Promise.all([all(c.db, "meters"), all(c.db, "meter_readings", `?date=gte.${q(addDays(from, -1))}&date=lte.${q(to)}`), production(dates)]);
    const ms = meters.map(meterOut);
    const days = utilityDays(
      ms.map((m) => ({ code: m.code, kind: m.kind, multiplier: m.multiplier, active: m.active })),
      rs.map(readingOut),
      dates,
    );
    const rows = dates.map((date) => {
      const k = (kind: MeterKind) => days.find((d) => d.date === date && d.kind === kind) ?? null;
      const power = k("power");
      const moulds = prod.moulds ? (prod.moulds.get(date) ?? 0) : null;
      const heats = prod.heats ? (prod.heats.has(date) ? prod.heats.get(date)! : null) : null;
      return {
        date,
        power: power ? { value: power.value, complete: power.complete, missing: power.missing } : null,
        water: k("water") ? { value: k("water")!.value, complete: k("water")!.complete, missing: k("water")!.missing } : null,
        air: k("air") ? { value: k("air")!.value, complete: k("air")!.complete, missing: k("air")!.missing } : null,
        gas: k("gas") ? { value: k("gas")!.value, complete: k("gas")!.complete, missing: k("gas")!.missing } : null,
        moulds,
        heats,
        kwh_per_mould: power?.complete ? perUnit(power.value, moulds) : null,
        kwh_per_heat: power?.complete ? perUnit(power.value, heats) : null,
      };
    });
    const units = Object.fromEntries(METER_KINDS.map((k) => [k, [...new Set(ms.filter((m) => m.kind === k).map((m) => m.unit))].join(" / ") || KIND_UNIT[k]]));
    return { from, to, rows, units, production: prod.state, meters: ms };
  },
};

// ---- read API v1 (CONTRACTS.md, 18 MAINT) ----
const read: Record<string, (c: SysCtx, p: URLSearchParams) => Promise<unknown>> = {
  /** Every asset in the register: [{asset_id, name, type, location, status}]. */
  async assets(c) {
    return (await all(c.db, "assets")).map(assetOut).sort((a, b) => byCode(a.asset_id, b.asset_id)).map((a) => ({ asset_id: a.asset_id, name: a.name, type: a.type, location: a.location, status: a.status }));
  },
  /**
   * Breakdowns whose start falls on a production date from `from` to `to` (at most 92 days; default today):
   * [{bd_id, asset_id, asset_name, start, end, minutes, cause}]. An open breakdown has end null and minutes so far.
   */
  async breakdowns(c, p) {
    const { from, to } = cleanRange(p.get("from"), p.get("to"), todayOf(c.settings), LIMITS.readRangeDays);
    return (await breakdownsBetween(c.db, from, to)).map((b) => ({ bd_id: b.bd_id, asset_id: b.asset_id, asset_name: b.asset_name, start: b.start_at, end: b.end_at, minutes: b.minutes, cause: b.cause }));
  },
};

async function ec2(c: SysCtx) {
  const date = todayOf(c.settings);
  const [assets, openBd, wos, mins] = await Promise.all([all(c.db, "assets"), all(c.db, "breakdowns", "?status=eq.open"), all(c.db, "work_orders", "?status=neq.done&status=neq.cancelled"), minutesToday(c.db, c.settings)]);
  const list = assets.map(assetOut);
  const down = list.filter((a) => a.status === "down");
  const hours = new Map(list.map((a) => [a.asset_id, a.running_hours ?? undefined]));
  const overdue = wos.map(woOut).filter((w) => isOverdue(w, date, hours.get(w.asset_id) ?? undefined));
  const alerts: { text: string; level: "info" | "warn" | "bad" }[] = [];
  for (const a of down.slice(0, 5)) {
    const bd = openBd.find((b) => b.asset_id === a.asset_id);
    alerts.push({ text: `${a.asset_id} ${a.name} is down${bd ? ` since ${bdOut(bd).minutes} min (${bd.cause})` : ""}`, level: a.criticality === "high" ? "bad" : "warn" });
  }
  if (down.length > 5) alerts.push({ text: `${down.length - 5} more asset(s) down`, level: "warn" });
  if (overdue.length) alerts.push({ text: `${overdue.length} maintenance work order(s) overdue`, level: "warn" });
  return {
    asOf: now(),
    kpis: [
      { label: "Assets down", value: down.length, tone: down.length ? ("bad" as const) : ("good" as const) },
      { label: "Breakdown minutes today", value: mins, unit: "min", tone: mins ? ("warn" as const) : ("good" as const) },
      { label: "Open breakdowns", value: openBd.length },
      { label: "Work orders open", value: wos.length },
      { label: "Work orders overdue", value: overdue.length, tone: overdue.length ? ("warn" as const) : ("good" as const) },
    ],
    alerts,
    facts: { date, assets_down: down.length, breakdown_minutes_today: mins },
  };
}

export default serve({
  id: "maintenance",
  perms: PERMS,
  roles: ROLES,
  settings: SETTINGS,
  tables: ["assets", "asset_hours", "breakdowns", "pm_plans", "work_orders", "meters", "meter_readings"],
  setting(key, value) {
    const v = String(value ?? "").trim();
    if (key === "day_start_hour") return String(cleanInt(v, "Day starts at (hour)", 0, 23));
    if (key === "tz") return String(cleanInt(v, "Time zone (minutes from UTC)", -720, 840));
    if (key === "pm_lead_days") return String(cleanInt(v, "Make work orders this many days early", 0, 60));
    if (key === "allow_backdate") return v === "1" ? "1" : "0";
    if (key === "pm_lead_hours") return String(cleanInt(v, "Make work orders this many running hours early", 0, 10_000));
    if (key === "causes" || key === "locations") {
      const l = parseList(v);
      if (!l.length) throw fail(400, `Keep at least one ${key === "causes" ? "cause" : "location"}.`);
      return l.join(", ");
    }
    return text(v, 500);
  },
  actions,
  read,
  ec2,
  /** Scheduled run: make the preventive work orders that are due. */
  async cron(c) {
    return generateDue(c.db, c.settings, "Scheduler");
  },
});

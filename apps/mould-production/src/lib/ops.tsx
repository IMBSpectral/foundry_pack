import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cloud } from "@/integrations/cloud/client";
import { toast } from "@/components/ui/sonner";
import { api } from "@/lib/api";
import { lunchSlots, settingNum, useSession } from "@/lib/session";
import { dueSlots, slotLabel, type DueSlot } from "../../functions/_shared/shifts";

export interface Entry {
  id: string;
  date: string;
  slot: number;
  moulds: number;
  stop_min: number;
  cause: string | null;
  reason: string | null;
  pattern: string | null;
  breakdown_cat?: string | null;
  breakdown_sub?: string | null;
  part_no?: string | null;
  part_name?: string | null;
  mould_no?: string | null;
  pc?: string | null;
  part_split?: string | null;
  entered_by: string | null;
  entered_at: string | null;
}
export interface AlertRow {
  id: string;
  date: string;
  slot: number;
  level: number;
  raised_at: string;
}

interface Ctx {
  entries: Entry[];
  loaded: boolean;
  now: number;
  /** Alerts this person may see, for hours that still have no entry. */
  openAlerts: AlertRow[];
  due: DueSlot[];
  /** The one alert level this person is notified about (admin: the admin alert only). 0 = none. */
  notifyLevel: number;
  /** Missed hours that have reached that level, with the timings set in Admin. */
  notifyDue: DueSlot[];
  /** Production dates marked as week-off (no alerts). */
  weekOffs: string[];
  reload: () => Promise<void>;
  /** Show a just-saved entry straight away, before the next server read. */
  upsert: (e: Entry) => void;
  unreadCount: number;
  isRead: (id: string) => boolean;
  markRead: (ids: string[]) => void;
}
const OpsCtx = createContext<Ctx | null>(null);

export const LEVEL_NAME = ["", "Operator reminder", "Manager alert", "Admin alert"];

/** Admins (and anyone with the level 3 alert) are notified only for the admin alert; a manager for the manager alert; an operator for the reminder. */
export function notifyLevelFor(can: (p: string) => boolean): number {
  if (can("alerts.l3")) return 3;
  if (can("alerts.l2")) return 2;
  if (can("alerts.l1")) return 1;
  return 0;
}

/** Poll every 2 minutes, and only while the tab is visible, to keep server load low. */
const POLL_MS = 120000;
/** Entries and alerts are re-read this often so other people's entries appear without a refresh. */
const LIVE_MS = 10000;
const READ_KEY = "alerts_read_v1";
function loadRead(): Set<string> {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(READ_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

export function OpsProvider({ children }: { children: ReactNode }) {
  const s = useSession();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [weekOffs, setWeekOffs] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(Date.now());
  const seen = useRef<Set<string> | null>(null);
  const [read, setRead] = useState<Set<string>>(loadRead);
  const markRead = useCallback((ids: string[]) => {
    setRead((cur) => {
      if (ids.every((i) => cur.has(i))) return cur;
      const n = new Set(cur);
      ids.forEach((i) => n.add(i));
      try {
        localStorage.setItem(READ_KEY, JSON.stringify([...n].slice(-500)));
      } catch {
        /* storage full or blocked */
      }
      return n;
    });
  }, []);
  const isRead = useCallback((id: string) => read.has(id), [read]);

  const reload = useCallback(async () => {
    const [e, a, wo] = await Promise.allSettled([
      cloud.from<Entry>("hourly_entries").list({ order: "date", desc: true, limit: 1500 }),
      cloud.from<AlertRow>("alerts").list({ order: "raised_at", desc: true, limit: 600 }),
      cloud.from<{ date: string }>("week_offs").list({ limit: 500 }),
    ]);
    if (e.status === "fulfilled") setEntries(e.value);
    if (a.status === "fulfilled") setAlerts(a.value);
    if (wo.status === "fulfilled") setWeekOffs(wo.value.map((r) => r.date));
    if (e.status === "rejected") throw e.reason;
    setLoaded(true);
    setNow(Date.now());
  }, []);

  // The clock moves locally every 30 seconds (no server call) so alert levels follow the minutes set in Admin.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") setNow(Date.now());
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const upsert = useCallback((n: Entry) => {
    setEntries((cur) => [n, ...cur.filter((x) => !(x.date === n.date && x.slot === n.slot))]);
    setNow(Date.now());
  }, []);

  // Fast, cheap refresh of entries and alerts while the tab is visible.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void reload().catch(() => undefined);
    }, LIVE_MS);
    return () => clearInterval(id);
  }, [reload]);

  const tick = useCallback(async () => {
    // Read the entries first and on their own: a failing escalation check must never stop them from showing.
    try {
      await reload();
    } catch {
      /* try again on the next tick */
    }
    try {
      await api("escalate");
    } catch {
      /* the alert check is retried on the next tick */
    }
  }, [reload]);

  useEffect(() => {
    void tick();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void tick();
    }, POLL_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") void tick();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [tick]);

  const openAlerts = useMemo(() => {
    const done = new Set(entries.map((e) => `${e.date}:${e.slot}`));
    return alerts.filter((a) => !weekOffs.includes(a.date) && !done.has(`${a.date}:${a.slot}`) && s.can(`alerts.l${a.level}`));
  }, [alerts, entries, s, weekOffs]);


  const due = useMemo(() => {
    const off = settingNum(s.settings, "tz", 330);
    return dueSlots({
      nowMs: now,
      off,
      goLiveMs: settingNum(s.settings, "go_live", 0),
      lunch: (d: string) => (weekOffs.includes(d) ? Array.from({ length: 24 }, (_, i) => i) : lunchSlots(s.settings, d)),
      entered: new Set(entries.map((e) => `${e.date}:${e.slot}`)),
      gaps: [settingNum(s.settings, "esc1", 10), settingNum(s.settings, "esc2", 10), settingNum(s.settings, "esc3", 10)],
    });
  }, [now, s.settings, entries, weekOffs]);

  const notifyLevel = notifyLevelFor(s.can);
  const notifyDue = useMemo(() => (notifyLevel ? due.filter((d) => d.level >= notifyLevel) : []), [due, notifyLevel]);

  // Toasts only for the person's own alert level, so an admin is not pinged for the operator or manager steps.
  useEffect(() => {
    if (!loaded) return;
    if (seen.current === null) {
      seen.current = new Set(notifyDue.map((d) => `${d.date}:${d.slot}`));
      if (notifyDue.length) toast.warning(`${notifyDue.length} ${LEVEL_NAME[notifyLevel].toLowerCase()}${notifyDue.length > 1 ? "s" : ""}: hourly data is missing`);
      return;
    }
    for (const d of notifyDue) {
      const k = `${d.date}:${d.slot}`;
      if (seen.current.has(k)) continue;
      seen.current.add(k);
      toast.error(`${LEVEL_NAME[notifyLevel]}: ${slotLabel(d.slot)} on ${d.date} has no entry`);
    }
  }, [notifyDue, notifyLevel, loaded]);

  const unreadCount = useMemo(() => openAlerts.filter((a) => !read.has(a.id)).length, [openAlerts, read]);
  const value = useMemo(() => ({ entries, loaded, now, openAlerts, due, notifyLevel, notifyDue, weekOffs, reload, upsert, unreadCount, isRead, markRead }), [entries, loaded, now, openAlerts, due, notifyLevel, notifyDue, reload, upsert, unreadCount, isRead, markRead]);
  return <OpsCtx.Provider value={value}>{children}</OpsCtx.Provider>;
}

export function useOps() {
  const c = useContext(OpsCtx);
  if (!c) throw new Error("useOps outside OpsProvider");
  return c;
}

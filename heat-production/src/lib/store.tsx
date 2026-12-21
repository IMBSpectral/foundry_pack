import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cloud } from "@/integrations/cloud/client";
import { toast } from "@/components/ui/sonner";
import { fetchMouldStock, feedError, isFeedLive, MASTER } from "./mouldFeed";
import { computeAlerts, furnaceStates, minuteKey, plantNow, runningFurnaces, type Alert, type Data, type Entry, type Furnace, type FurnaceState, type Maint } from "./furnace";

const KEY = "heat-production-v5";
const FURNACES = ["F1", "F2", "F3", "F4"];
type EntryRow = { id: string; ts: string; furnace: string; heat_code: string | null; part_no: string | null; heats: number | null; hours: number | null; moulds: number | null; stop_min: number | null; reason: string | null; note: string | null };
type MaintRow = { id: string; furnace: string; kind: string; start: string; end: string | null };
const toEntry = (r: EntryRow): Entry => ({ id: r.id, ts: r.ts, furnace: r.furnace as Furnace, heat_code: r.heat_code ?? "", part_no: r.part_no ?? "", heats: Number(r.heats ?? 0), hours: Number(r.hours ?? 1), moulds: r.moulds == null ? undefined : Number(r.moulds), stop_min: r.stop_min == null ? undefined : Number(r.stop_min), reason: r.reason ?? "", note: r.note ?? undefined });
const fromEntry = (e: Entry) => ({ id: e.id, ts: e.ts, furnace: e.furnace, heat_code: e.heat_code, part_no: e.part_no, heats: e.heats, hours: e.hours, moulds: e.moulds ?? null, stop_min: e.stop_min ?? null, reason: e.reason, note: e.note ?? null });
const toMaint = (r: MaintRow): Maint => ({ id: r.id, furnace: r.furnace as Furnace, kind: r.kind as Maint["kind"], start: r.start, end: r.end });
const byTs = (a: Entry, b: Entry) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0);

const emptyBase = () => Object.fromEntries(FURNACES.map(f=>[f,{lining:0,patch:0}])) as Data["base"];
function load(): Data { return {entries:[],maint:[],base:emptyBase(),stock:{}}; }

interface Store {
  data: Data;
  now: Date;
  states: FurnaceState[];
  running: Furnace[];
  alerts: Alert[];
  saveHour: (stamp: string, expectedIds: string[], rows: Omit<Entry, "id">[]) => Promise<Entry[]>;
  baselineReady: boolean;
  sharedReady: boolean;
  startMaint: (f: Furnace, kind: Maint["kind"]) => Promise<boolean>;
  endMaint: (id: string) => Promise<boolean>;
}

const Ctx = createContext<Store | null>(null);

const sameStock = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(load);
  const [baselineReady,setBaselineReady]=useState(false);
  const [sharedReady,setSharedReady]=useState(false);
  const [now, setNow] = useState(plantNow);
  // The clock only ticks while the app is on screen, so a phone in a pocket does no work.
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined;
    const start = () => { setNow(plantNow()); t = setInterval(() => setNow(plantNow()), 60000); };
    const stop = () => { if (t) clearInterval(t); t = undefined; };
    const onVis = () => { stop(); if (document.visibilityState === "visible") start(); };
    onVis();
    document.addEventListener("visibilitychange", onVis);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  // Moulds ready per part number follow the Mould Production app: refresh every 30 s while visible,
  // straight away when the app comes back to the front, and only re-render when something changed.
  useEffect(() => {
    let alive = true;
    let busy = false;
    let t: ReturnType<typeof setInterval> | undefined;
    const pull = () => {
      if (busy || document.visibilityState !== "visible" || !cloud.auth.user()) return;
      busy = true;
      const before = JSON.stringify([isFeedLive(), feedError(), MASTER]);
      fetchMouldStock()
        .then((s) => {
          const changed = before !== JSON.stringify([isFeedLive(), feedError(), MASTER]);
          if (alive) setData((d) => {
            const stock = s ?? {};
            return !changed && sameStock(d.stock, stock) ? d : { ...d, stock };
          });
        })
        .finally(() => { busy = false; });
    };
    const onVis = () => { if (t) clearInterval(t); t = undefined; if (document.visibilityState === "visible") { pull(); t = setInterval(pull, 30000); } };
    onVis();
    window.addEventListener("online", pull);
    const offAuth = cloud.auth.onChange(() => pull());
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; offAuth(); if (t) clearInterval(t); window.removeEventListener("online", pull); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  // Shared heat entries and lining/patching records: pulled every 5 s while the app is visible
  // (and on focus / reconnect / sign-in), so a heat logged on one device appears on the others without a refresh.
  const pullShared = useRef<() => void>(() => {});
  useEffect(() => {
    let alive = true;
    let busy = false;
    let t: ReturnType<typeof setInterval> | undefined;
    const pull = () => {
      if (busy || document.visibilityState !== "visible" || !cloud.auth.user()) return;
      busy = true;
      Promise.all([
        cloud.from<EntryRow>("heat_entries").list({ order: "ts", limit: 20000 }),
        cloud.from<MaintRow>("heat_maint").list({ order: "start", limit: 5000 }),
        fetch("/suite/heat-baseline").then(async r=>{if(!r.ok)throw Error("Opening counters unavailable");return r.json();}),
      ])
        .then(([er, mr, baseline]) => {
          if (!alive) return;
          const entries = er.map(toEntry).sort(byTs);
          const maint = mr.map(toMaint);
          setSharedReady(er.length < 20000 && mr.length < 5000);setBaselineReady(!!baseline.configured);
          setData((d) => ({...d,entries,maint,base:baseline.counters||emptyBase()}));
        })
        .catch(() => {if(alive){setSharedReady(false);setBaselineReady(false);}})
        .finally(() => { busy = false; });
    };
    pullShared.current = pull;
    const onVis = () => { if (t) clearInterval(t); t = undefined; if (document.visibilityState === "visible") { pull(); t = setInterval(pull, 5000); } };
    onVis();
    const off = cloud.auth.onChange(() => pull());
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; if (t) clearInterval(t); off(); window.removeEventListener("online", pull); document.removeEventListener("visibilitychange", onVis); };
  }, []);
  const fail = useCallback((what: string) => (err: unknown) => { toast.error(what + ": " + (err instanceof Error ? err.message : "failed")); pullShared.current(); }, []);
  const saveHour = useCallback(async (stamp: string, expectedIds: string[], rows: Omit<Entry, "id">[]) => {
    const result = await cloud.functions.invoke<{ entries: EntryRow[] }>("hour-entry", { stamp, expectedIds, entries: rows });
    const saved = result.entries.map(toEntry);
    setData((d) => ({ ...d, entries: [...d.entries.filter((e) => e.ts !== stamp), ...saved].sort(byTs) }));
    pullShared.current();
    return saved;
  }, []);
  const startMaint = useCallback(async (f: Furnace, kind: Maint["kind"]) => {
    const m: Maint = { id: crypto.randomUUID(), furnace: f, kind, start: minuteKey(plantNow()), end: null };
    try {
      await cloud.from("heat_maint").insert({ ...m });
      setData((d) => ({ ...d, maint: [...d.maint, m] }));
      return true;
    } catch (e) { fail("Could not start the record")(e); return false; }
  }, [fail]);
  const endMaint = useCallback(async (id: string) => {
    const end = minuteKey(plantNow());
    try {
      await cloud.from("heat_maint").update({ id }, { end });
      setData((d) => ({ ...d, maint: d.maint.map((m) => (m.id === id ? { ...m, end } : m)) }));
      return true;
    } catch (e) { fail("Could not complete the record")(e); return false; }
  }, [fail]);
  const value = useMemo<Store>(() => {
    const states = furnaceStates(data);
    const running = runningFurnaces(data);
    return { data, now, states, running, alerts: baselineReady && sharedReady ? computeAlerts(states, running) : [], saveHour, startMaint, endMaint, baselineReady, sharedReady };
  }, [data, now, saveHour, startMaint, endMaint, baselineReady,sharedReady]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore must be used inside StoreProvider");
  return v;
}

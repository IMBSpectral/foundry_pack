import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cloud } from "@/integrations/cloud/client";
import { toast } from "@/components/ui/sonner";
import { fetchMouldStock } from "./mouldFeed";
import { buildSeed, computeAlerts, furnaceStates, minuteKey, runningFurnaces, type Alert, type Data, type Entry, type Furnace, type FurnaceState, type Maint } from "./furnace";

const KEY = "heat-production-v5";
const FURNACES = ["F1", "F2", "F3", "F4"];
type EntryRow = { id: string; ts: string; furnace: string; heat_code: string | null; part_no: string | null; heats: number | null; hours: number | null; moulds: number | null; stop_min: number | null; reason: string | null; note: string | null };
type MaintRow = { id: string; furnace: string; kind: string; start: string; end: string | null };
const toEntry = (r: EntryRow): Entry => ({ id: r.id, ts: r.ts, furnace: r.furnace as Furnace, heat_code: r.heat_code ?? "", part_no: r.part_no ?? "", heats: Number(r.heats ?? 0), hours: Number(r.hours ?? 1), moulds: r.moulds == null ? undefined : Number(r.moulds), stop_min: r.stop_min == null ? undefined : Number(r.stop_min), reason: r.reason ?? "", note: r.note ?? undefined });
const fromEntry = (e: Entry) => ({ id: e.id, ts: e.ts, furnace: e.furnace, heat_code: e.heat_code, part_no: e.part_no, heats: e.heats, hours: e.hours, moulds: e.moulds ?? null, stop_min: e.stop_min ?? null, reason: e.reason, note: e.note ?? null });
const toMaint = (r: MaintRow): Maint => ({ id: r.id, furnace: r.furnace as Furnace, kind: r.kind as Maint["kind"], start: r.start, end: r.end });
const byTs = (a: Entry, b: Entry) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0);

function load(): Data {
  try {
    const s = localStorage.getItem(KEY);
    if (s) {
      const d = JSON.parse(s) as Data;
      if (d.entries && d.maint && d.base && d.stock) return d;
    }
  } catch {
    /* fall through to the seed */
  }
  const seed = buildSeed(new Date());
  return { ...seed, entries: [], maint: [] };
}

interface Store {
  data: Data;
  now: Date;
  states: FurnaceState[];
  running: Furnace[];
  alerts: Alert[];
  addEntry: (e: Omit<Entry, "id">) => void;
  deleteEntry: (id: string) => void;
  startMaint: (f: Furnace, kind: Maint["kind"]) => void;
  endMaint: (id: string) => void;
  resetDemo: () => void;
  demo: Furnace | null;
  setDemo: (f: Furnace | null) => void;
}

const Ctx = createContext<Store | null>(null);

const sameStock = (a: Record<string, number>, b: Record<string, number>) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Data>(load);
  const [demo, setDemo] = useState<Furnace | null>(null);
  const [now, setNow] = useState(new Date());
  // The clock only ticks while the app is on screen, so a phone in a pocket does no work.
  useEffect(() => {
    let t: ReturnType<typeof setInterval> | undefined;
    const start = () => { setNow(new Date()); t = setInterval(() => setNow(new Date()), 60000); };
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
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      fetchMouldStock()
        .then((s) => { if (alive && s) setData((d) => (sameStock(d.stock, s) ? d : { ...d, stock: s })); })
        .finally(() => { busy = false; });
    };
    const onVis = () => { if (t) clearInterval(t); t = undefined; if (document.visibilityState === "visible") { pull(); t = setInterval(pull, 30000); } };
    onVis();
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; if (t) clearInterval(t); window.removeEventListener("online", pull); document.removeEventListener("visibilitychange", onVis); };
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
      ])
        .then(([er, mr]) => {
          if (!alive) return;
          const entries = er.map(toEntry).sort(byTs);
          const maint = mr.map(toMaint);
          setData((d) => (JSON.stringify(d.entries) === JSON.stringify(entries) && JSON.stringify(d.maint) === JSON.stringify(maint) ? d : { ...d, entries, maint }));
        })
        .catch(() => {})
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
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* storage full or blocked: keep working in memory */
    }
  }, [data]);

  const addEntry = useCallback((e: Omit<Entry, "id">) => {
    const entry: Entry = { ...e, id: `e${Date.now()}${Math.floor(Math.random() * 1000)}` };
    setData((d) => ({ ...d, entries: [...d.entries, entry].sort(byTs) }));
    cloud.from("heat_entries").insert(fromEntry(entry)).catch(fail("Could not save the heat"));
  }, [fail]);
  const deleteEntry = useCallback((id: string) => {
    setData((d) => ({ ...d, entries: d.entries.filter((e) => e.id !== id) }));
    cloud.from("heat_entries").remove({ id }).catch(fail("Could not delete the entry"));
  }, [fail]);
  const startMaint = useCallback((f: Furnace, kind: Maint["kind"]) => {
    const m: Maint = { id: `m${Date.now()}${Math.floor(Math.random() * 1000)}`, furnace: f, kind, start: minuteKey(new Date()), end: null };
    setData((d) => ({ ...d, maint: [...d.maint, m] }));
    cloud.from("heat_maint").insert({ ...m }).catch(fail("Could not start the record"));
  }, [fail]);
  const endMaint = useCallback((id: string) => {
    const end = minuteKey(new Date());
    setData((d) => ({ ...d, maint: d.maint.map((m) => (m.id === id ? { ...m, end } : m)) }));
    cloud.from("heat_maint").update({ id }, { end }).catch(fail("Could not complete the record"));
  }, [fail]);
  const resetDemo = useCallback(() => {
    setDemo(null);
    const seed = buildSeed(new Date());
    setData((d) => ({ ...d, entries: seed.entries, maint: seed.maint, base: seed.base }));
    (async () => {
      for (const f of FURNACES) { await cloud.from("heat_entries").remove({ furnace: f }); await cloud.from("heat_maint").remove({ furnace: f }); }
      for (let i = 0; i < seed.entries.length; i += 200) await cloud.from("heat_entries").insert(seed.entries.slice(i, i + 200).map(fromEntry));
      if (seed.maint.length) await cloud.from("heat_maint").insert(seed.maint.map((m) => ({ ...m })));
    })().catch(fail("Could not reset the shared data"));
  }, [fail]);

  const value = useMemo<Store>(() => {
    const states = furnaceStates(data).map((x) => (demo && x.furnace === demo ? { ...x, lining: Math.max(x.lining, 52), patch: Math.min(x.patch, 5) } : x));
    const running = runningFurnaces(data);
    return { data, now, states, running, alerts: computeAlerts(states, running), addEntry, deleteEntry, startMaint, endMaint, resetDemo, demo, setDemo };
  }, [data, now, demo, addEntry, deleteEntry, startMaint, endMaint, resetDemo]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore must be used inside StoreProvider");
  return v;
}

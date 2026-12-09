import { useCallback, useEffect, useRef, useState } from "react";
import { cloud } from "@/integrations/cloud/client";
import { toast } from "@/components/ui/sonner";

/** Default lunch hour: 12:00 PM to 1:00 PM (slot 5 of the 7:00 AM production day). */
export const DEFAULT_LUNCH: number[] = [5];

type Row = { id: string; day: string; slots: string };
const parse = (s: string): number[] => {
  try {
    const a = JSON.parse(s) as unknown;
    return Array.isArray(a) ? a.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 24) : [];
  } catch {
    return [];
  }
};

/** Lunch hours per production day, shared by every device (checked every 5 s while the app is on screen). */
export function useLunch() {
  const [days, setDays] = useState<Record<string, number[]>>({});
  const [busy, setBusy] = useState(false);
  const pullRef = useRef<() => void>(() => {});

  useEffect(() => {
    let alive = true;
    let running = false;
    let t: ReturnType<typeof setInterval> | undefined;
    const pull = () => {
      if (running || document.visibilityState !== "visible" || !cloud.auth.user()) return;
      running = true;
      cloud.from<Row>("heat_lunch").list({ limit: 2000 })
        .then((rows) => {
          if (!alive) return;
          const m: Record<string, number[]> = {};
          for (const r of rows) m[r.day] = parse(r.slots);
          setDays((d) => (JSON.stringify(d) === JSON.stringify(m) ? d : m));
        })
        .catch(() => {})
        .finally(() => { running = false; });
    };
    pullRef.current = pull;
    const onVis = () => { if (t) clearInterval(t); t = undefined; if (document.visibilityState === "visible") { pull(); t = setInterval(pull, 5000); } };
    onVis();
    const off = cloud.auth.onChange(() => pull());
    window.addEventListener("online", pull);
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; if (t) clearInterval(t); off(); window.removeEventListener("online", pull); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  const lunchOf = useCallback((day: string) => (Array.isArray(days[day]) ? days[day] : DEFAULT_LUNCH), [days]);
  const isCustom = useCallback((day: string) => day in days, [days]);

  /** Save the lunch hours for one day; null goes back to the default. */
  const setLunch = useCallback(async (day: string, slots: number[] | null) => {
    setBusy(true);
    try {
      await cloud.from("heat_lunch").remove({ day });
      if (slots) await cloud.from("heat_lunch").insert({ id: `l${day}`, day, slots: JSON.stringify(slots) });
      setDays((d) => { const n = { ...d }; if (slots) n[day] = slots; else delete n[day]; return n; });
      toast.success(slots ? `Lunch hour updated for ${day}` : "Lunch reset to the default hour");
    } catch (err) {
      toast.error("Could not save lunch: " + (err instanceof Error ? err.message : "failed"));
      pullRef.current();
    } finally {
      setBusy(false);
    }
  }, []);

  return { lunchOf, isCustom, setLunch, busy };
}

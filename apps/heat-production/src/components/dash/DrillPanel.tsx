import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Home, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { applyFilter, filterLabel, reasonOf, totals, type Filter } from "@/lib/analytics";
import { counters, customerOf, partOf, LINING_EVERY, PATCH_EVERY, type Entry } from "@/lib/furnace";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { Kpi, fmt } from "./shared";

interface Ctx {
  open: (f: Filter) => void;
  close: () => void;
}
const DrillCtx = createContext<Ctx>({ open: () => {}, close: () => {} });
export const useDrill = () => useContext(DrillCtx);

export function DrillProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Filter[]>([]);
  const open = useCallback((f: Filter) => setStack([f]), []);
  const close = useCallback(() => setStack([]), []);
  const push = useCallback((f: Filter) => setStack((s) => (s.length ? [...s, { ...s[s.length - 1], ...f }] : [f])), []);
  const isOpen = stack.length > 0;
  useEffect(() => {
    if (!isOpen) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    // Lock the page behind the panel so only the panel scrolls.
    const html = document.documentElement;
    const prevOverflow = document.body.style.overflow;
    const prevPad = document.body.style.paddingRight;
    const sbw = window.innerWidth - html.clientWidth;
    document.body.style.overflow = "hidden";
    if (sbw > 0) document.body.style.paddingRight = `${sbw}px`;
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPad;
    };
  }, [isOpen, close]);
  return (
    <DrillCtx.Provider value={{ open, close }}>
      {children}
      {isOpen && <Panel stack={stack} push={push} goTo={(i) => setStack((s) => s.slice(0, i + 1))} back={() => setStack((s) => s.slice(0, -1))} close={close} />}
    </DrillCtx.Provider>
  );
}

function BarList({ title, rows, onPick }: { title: string; rows: { label: string; value: number; sub?: string }[]; onPick: (label: string) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length < 2) return null;
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</p>
      <div className="space-y-1">
        {rows.slice(0, 6).map((r) => (
          <button key={r.label} onClick={() => onPick(r.label)} className="group relative block w-full overflow-hidden rounded text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="absolute inset-y-0 left-0 bg-primary/15 transition group-hover:bg-primary/30" style={{ width: `${(r.value / max) * 100}%` }} />
            <span className="relative flex justify-between gap-2 px-2 py-1">
              <span className="truncate">{r.label}</span>
              <span className="tabular-nums font-medium">{fmt(r.value)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Panel({ stack, push, goTo, back, close }: { stack: Filter[]; push: (f: Filter) => void; goTo: (i: number) => void; back: () => void; close: () => void }) {
  const { data } = useStore();
  const cur = stack[stack.length - 1];
  const rows = useMemo(() => applyFilter(data.entries, cur), [data.entries, cur]);
  const t = totals(rows);
  const [limit, setLimit] = useState(40);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => {
    setLimit(40);
    setSel(null);
  }, [cur]);

  const crumbs = stack.map((f, i) => {
    const keys = Object.keys(f) as (keyof Filter)[];
    const prev = i ? Object.keys(stack[i - 1]) : [];
    const added = i ? keys.filter((k) => !prev.includes(k) || (stack[i - 1] as Record<string, unknown>)[k] !== (f as Record<string, unknown>)[k]) : keys;
    return added.map((k) => filterLabel(k, f[k])).join(" · ") || "All";
  });

  const sum = (key: (e: Entry) => string) => {
    const m = new Map<string, number>();
    rows.forEach((e) => m.set(key(e), (m.get(key(e)) ?? 0) + e.heats));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  };
  const reasons = (() => {
    const m = new Map<string, number>();
    rows.forEach((e) => reasonOf(e) && m.set(reasonOf(e), (m.get(reasonOf(e)) ?? 0) + 1));
    return Array.from(m.entries()).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
  })();
  const days = sum((e) => e.ts.slice(0, 10)).sort((a, b) => (a.label < b.label ? -1 : 1));

  return (
    <div className="fixed inset-0 z-50 flex justify-end overflow-hidden overscroll-contain bg-foreground/40 backdrop-blur-[2px]" onClick={close}>
      <aside role="dialog" aria-label="Entry details" className="flex h-full max-h-screen w-full max-w-2xl flex-col overflow-hidden bg-background shadow-2xl animate-in slide-in-from-right" onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 border-b bg-card p-4">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <button onClick={() => goTo(0)} className="flex items-center gap-1 text-muted-foreground hover:text-foreground" aria-label="Back to first selection">
                <Home className="h-3.5 w-3.5" />
              </button>
              {crumbs.map((c, i) => (
                <span key={i} className="flex items-center gap-1">
                  <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
                  <button onClick={() => goTo(i)} className={cn("rounded px-1.5 py-0.5 hover:bg-muted", i === crumbs.length - 1 ? "bg-accent font-semibold text-accent-foreground" : "text-muted-foreground")}>
                    {c}
                  </button>
                </span>
              ))}
            </div>
            <div className="flex gap-1">
              {stack.length > 1 && (
                <Button size="sm" variant="outline" onClick={back}>
                  Back
                </Button>
              )}
              <Button size="icon" variant="ghost" aria-label="Close details" onClick={close}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi label="Heats" value={fmt(t.heats)} sub={`${t.count} entries`} />
            <Kpi label="Target" value={fmt(t.target)} />
            <Kpi label="Achievement" value={`${t.ach.toFixed(0)}%`} tone={t.ach >= 95 ? "good" : t.ach < 85 ? "bad" : undefined} />
            <Kpi label="Shortfall" value={fmt(t.short)} sub={`${t.below} entries below`} tone={t.short ? "bad" : "good"} />
          </div>
          <p className="text-xs text-muted-foreground">Click any bar below to narrow the selection. Use the path at the top to go back.</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {!cur.furnace && <BarList title="Heats by furnace" rows={sum((e) => e.furnace)} onPick={(l) => push({ furnace: l as Filter["furnace"] })} />}
            {!cur.date && <BarList title="Heats by day" rows={days} onPick={(l) => push({ date: l })} />}
            {!cur.part && <BarList title="Heats by part number" rows={sum((e) => e.part_no).map((r) => ({ ...r, label: r.label }))} onPick={(l) => push({ part: l })} />}
            {!cur.customer && <BarList title="Heats by customer" rows={sum((e) => customerOf(e.part_no))} onPick={(l) => push({ customer: l })} />}
            {!cur.reason && <BarList title="Shortfall reasons (entries)" rows={reasons} onPick={(l) => push({ reason: l })} />}
          </div>
          <div>
            <h4 className="mb-2 text-sm font-semibold">Entries ({rows.length})</h4>
            {rows.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No entries for this selection.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border bg-card">
                <ul className="divide-y">
                  {[...rows].reverse().slice(0, limit).map((e) => (
                    <li key={e.id}>
                      <button onClick={() => setSel(sel === e.id ? null : e.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                        <span className="w-28 shrink-0 text-xs tabular-nums text-muted-foreground">{e.ts.slice(5, 10).split("-").reverse().join("/")} {e.ts.slice(11)}</span>
                        <Badge variant="secondary">{e.furnace}</Badge>
                        <span className="min-w-0 flex-1 truncate">
                          {e.heat_code} · {e.part_no} {partOf(e.part_no)?.part_name}
                        </span>
                        <span className={cn("text-xs tabular-nums", e.heats < e.hours ? "font-semibold text-destructive" : "text-muted-foreground")}>
                          {e.heats}/{e.hours}
                        </span>
                      </button>
                      {sel === e.id && <Trace e={e} push={push} />}
                    </li>
                  ))}
                </ul>
                {rows.length > limit && (
                  <button onClick={() => setLimit(limit + 60)} className="w-full border-t py-2 text-sm text-primary hover:bg-muted/60">
                    Show more ({rows.length - limit} left)
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}

function Trace({ e, push }: { e: Entry; push: (f: Filter) => void }) {
  const { data } = useStore();
  const c = counters(e.furnace, data.entries, data.maint, data.base, e.ts);
  const p = partOf(e.part_no);
  const chip = "rounded-md border bg-background px-2 py-1 text-xs hover:border-primary hover:text-primary";
  return (
    <div className="space-y-2 bg-muted/40 px-3 py-3 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <button className={chip} onClick={() => push({ heat: e.heat_code })}>Heat {e.heat_code}</button>
        <ChevronRight className="h-3 w-3 text-muted-foreground" />
        <button className={chip} onClick={() => push({ part: e.part_no })}>{e.part_no} {p?.part_name}</button>
        <ChevronRight className="h-3 w-3 text-muted-foreground" />
        <button className={chip} onClick={() => push({ customer: customerOf(e.part_no) })}>{customerOf(e.part_no)}</button>
        <span className="mx-1 text-muted-foreground">made on</span>
        <button className={chip} onClick={() => push({ furnace: e.furnace })}>{e.furnace}</button>
        <button className={chip} onClick={() => push({ date: e.ts.slice(0, 10) })}>{e.ts.slice(0, 10)}</button>
      </div>
      <p className="text-muted-foreground">
        Before this hour {e.furnace} had made <b className="text-foreground">{c.patch}</b> heats since patching (limit {PATCH_EVERY}) and <b className="text-foreground">{c.lining}</b> since lining (limit {LINING_EVERY}).
      </p>
      {e.heats < e.hours && (
        <p>
          Below target: <b>{e.reason || "no reason recorded"}</b>
          {e.note ? ` · ${e.note}` : ""}
        </p>
      )}
    </div>
  );
}

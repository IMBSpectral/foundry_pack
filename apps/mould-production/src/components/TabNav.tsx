import { useCallback, useEffect, useRef, useState, type ComponentType } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface NavTab {
  id: string;
  label: string;
  icon: ComponentType<{ className?: string }>;
  badge?: number;
}

/** Horizontally scrolling tab bar: hidden scrollbar, edge fades, arrow buttons and the active tab kept in view. */
export default function TabNav({ tabs, activeId, onPick, disabled }: { tabs: NavTab[]; activeId: string; onPick: (id: string) => void; disabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setEdge({ left: el.scrollLeft > 4, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    update();
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [update, tabs.length]);

  useEffect(() => {
    const el = ref.current;
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !active) return;
    const target = active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    el.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  }, [activeId]);

  const by = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * Math.max(160, ref.current.clientWidth * 0.6), behavior: "smooth" });

  return (
    <div className="relative mx-auto max-w-7xl">
      {edge.left && (
        <>
          <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-12 bg-gradient-to-r from-card to-transparent" />
          <button type="button" aria-label="Scroll tabs left" onClick={() => by(-1)} className="absolute left-1 top-1/2 z-20 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border bg-card shadow-sm hover:bg-muted">
            <ChevronLeft className="h-4 w-4" />
          </button>
        </>
      )}
      <nav
        ref={ref}
        onScroll={update}
        aria-label="Sections"
        className="flex snap-x gap-1 overflow-x-auto scroll-smooth px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => onPick(t.id)}
            disabled={disabled}
            aria-current={activeId === t.id ? "page" : undefined}
            className={cn(
              "flex shrink-0 snap-start items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition-colors",
              activeId === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="h-4 w-4" />
            {t.label}
            {!!t.badge && <span className="rounded-full bg-destructive px-1.5 text-xs font-semibold text-destructive-foreground">{t.badge}</span>}
          </button>
        ))}
      </nav>
      {edge.right && (
        <>
          <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-12 bg-gradient-to-l from-card to-transparent" />
          <button type="button" aria-label="Scroll tabs right" onClick={() => by(1)} className="absolute right-1 top-1/2 z-20 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full border bg-card shadow-sm hover:bg-muted">
            <ChevronRight className="h-4 w-4" />
          </button>
        </>
      )}
    </div>
  );
}

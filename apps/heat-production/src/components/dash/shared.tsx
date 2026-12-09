import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown, Maximize2, Minimize2 } from "lucide-react";
import { EXPLAIN } from "@/components/dash/explain";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Furnace } from "@/lib/furnace";

export const FCOLOR: Record<Furnace, string> = {
  F1: "hsl(var(--s1))",
  F2: "hsl(var(--s2))",
  F3: "hsl(var(--s3))",
  F4: "hsl(var(--s4))",
};
export const SERIES = ["hsl(var(--s1))", "hsl(var(--s2))", "hsl(var(--s3))", "hsl(var(--s4))", "hsl(var(--s5))", "hsl(var(--s6))", "hsl(var(--s7))", "hsl(var(--s8))", "hsl(var(--s9))", "hsl(var(--s10))", "hsl(var(--s11))", "hsl(var(--s12))"];

/** Legend behaviour: click a label to show only that series, click it again to show all. */
export function useSolo() {
  const [solo, setSolo] = useState<string | null>(null);
  const key = (e: { dataKey?: unknown; value?: unknown }) => String(e.dataKey ?? e.value);
  const hide = (k: string) => solo !== null && solo !== k;
  return {
    solo,
    hide,
    legend: {
      onClick: (e: { dataKey?: unknown; value?: unknown }) => setSolo((s) => (s === key(e) ? null : key(e))),
      formatter: (v: string, e: { dataKey?: unknown }) => <span style={{ opacity: solo !== null && solo !== key({ dataKey: e.dataKey, value: v }) ? 0.4 : 1, cursor: "pointer" }}>{v}</span>,
      wrapperStyle: { fontSize: 12, cursor: "pointer" },
    },
  };
}

export const tooltipStyle = {
  contentStyle: { background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: 8, fontSize: 12, color: "hsl(var(--foreground))" },
  labelStyle: { fontWeight: 600 },
  cursor: { fill: "hsl(var(--muted))", opacity: 0.6 },
};
export const axisProps = { stroke: "hsl(var(--muted-foreground))", fontSize: 11, tickLine: false, axisLine: false } as const;

function HowTo({ title }: { title: string }) {
  const [o, setO] = useState(false);
  const ex = EXPLAIN[title];
  if (!ex) return null;
  const rows: [string, string][] = [["What it shows", ex.what], ["How to read it", ex.read], ["Reference data", ex.source], ["Click to explore", ex.click]];
  return (
    <div className="mt-3 rounded-md border bg-muted/30">
      <button type="button" aria-expanded={o} onClick={() => setO(!o)} className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        About this graph
        <ChevronDown className={cn("h-4 w-4 transition-transform", o && "rotate-180")} />
      </button>
      {o && (
        <dl className="space-y-2 border-t px-3 py-2 text-xs">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt className="font-medium">{k}</dt>
              <dd className="text-muted-foreground">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function ChartCard({ title, hint, children, className }: { title: string; hint?: string; children: (height: number) => ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  return (
    <>
      <Card className={className}>
        <CardHeader className="flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <div>
            <CardTitle className="text-base">{title}</CardTitle>
            {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
          </div>
          <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" aria-label={`Expand ${title}`} onClick={() => setOpen(true)}>
            <Maximize2 className="h-4 w-4" />
          </Button>
        </CardHeader>
        <CardContent>{children(260)}<HowTo title={title} /></CardContent>
      </Card>
      {open && (
        <div className="fixed inset-0 z-[60] bg-background/85 p-3 backdrop-blur-sm sm:p-8" onClick={() => setOpen(false)}>
          <div className="mx-auto flex h-full max-w-6xl flex-col rounded-xl border bg-card p-4 shadow-xl sm:p-6" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">{title}</h3>
                {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
              </div>
              <Button size="sm" variant="outline" onClick={() => setOpen(false)}>
                <Minimize2 className="mr-1.5 h-4 w-4" />
                Close
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">{children(Math.max(360, Math.round((typeof window !== "undefined" ? window.innerHeight : 800) - 320)))}<HowTo title={title} /></div>
          </div>
        </div>
      )}
    </>
  );
}

export function Kpi({ label, value, sub, tone, onClick }: { label: string; value: ReactNode; sub?: string; tone?: "good" | "bad"; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      onClick={onClick}
      className={cn("glass-panel rounded-xl p-4 text-left shadow-sm", onClick && "transition hover:border-primary/60 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring")}
    >
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums tracking-tight", tone === "good" && "text-success", tone === "bad" && "text-destructive")}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>}
    </Tag>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="flex h-40 items-center justify-center rounded-lg border border-dashed text-sm text-muted-foreground">{text}</div>;
}

export const fmt = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 1 });

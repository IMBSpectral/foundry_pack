import type { ReactNode } from "react";
import { Inbox } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export const tooltipStyle = {
  contentStyle: {
    background: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 8,
    fontSize: 12,
  },
  labelStyle: { fontWeight: 600 },
};

const FALLBACK = ["hsl(var(--chart-1))", "hsl(var(--chart-2))", "hsl(var(--chart-3))", "hsl(var(--chart-4))", "hsl(var(--chart-5))"];

const BASE_COLOR: Record<string, string> = {
  Manpower: "hsl(var(--chart-1))",
  "Pattern change": "hsl(var(--chart-4))",
  "Box line": "hsl(var(--chart-3))",
  "Power cut": "hsl(var(--chart-5))",
  Breakdown: "hsl(346 77% 40%)",
  "Raw material shortage": "hsl(24 80% 45%)",
};

/** Colour for a cause; causes outside the list get a stable colour from their name. */
export const CAT_COLOR: Record<string, string> = new Proxy(BASE_COLOR, {
  get(t, k: string) {
    if (k in t) return t[k];
    let h = 0;
    for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) % FALLBACK.length;
    return FALLBACK[h];
  },
});

export function Kpi({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: "default" | "bad" | "good";
}) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
      <p
        className={cn(
          "mt-1 text-2xl font-semibold tracking-tight",
          tone === "bad" && "text-destructive",
          tone === "good" && "text-chart-2",
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-1 text-xs text-muted-foreground">{sub}</p>}
    </Card>
  );
}

export function Section({
  title,
  hint,
  children,
  className,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn("p-4 sm:p-5", className)}>
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      {hint && <p className="mb-3 mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      {!hint && <div className="mb-3" />}
      {children}
    </Card>
  );
}

export function EmptyData({ text = "No hourly entries in this period yet. Pages fill in as hours are entered." }: { text?: string }) {
  return (
    <Card className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
      <Inbox className="h-8 w-8" />
      <p>{text}</p>
    </Card>
  );
}

import type { ReactNode } from "react";
import { Badge } from "@/kit/ui";
import { PRIORITY_LABEL, type Priority } from "@/lib/model";

export type OrderRow = {
  order_id: string;
  customer: string;
  part_no: string;
  qty: number;
  due_date: string;
  priority: Priority;
  sort_order: number;
  pattern_code: string;
  cavities: number | null;
  moulds_needed: number | null;
  status: "open" | "done" | "cancelled";
  overdue: boolean;
  demand_id: string | null;
  note: string;
  updated_at: string | null;
  updated_by: string;
};
export type LinkState = { connected: boolean; syncedAt?: string | null; error: string | null; count?: number };

const PRIO_TONE: Record<Priority, "bad" | "warn" | "muted"> = { urgent: "bad", high: "warn", normal: "muted" };
export const priorityBadge = (p: Priority) => <Badge tone={PRIO_TONE[p] ?? "muted"}>{PRIORITY_LABEL[p] ?? p}</Badge>;
export const statusBadge = (s: string) => <Badge tone={s === "open" ? "info" : s === "done" ? "good" : "muted"}>{s === "open" ? "Open" : s === "done" ? "Done" : "Cancelled"}</Badge>;

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{value}</p>
    </div>
  );
}

/** One line saying whether a linked module is connected, failing, or working from an old copy. */
export function LinkNote({ name, state, what }: { name: string; state?: LinkState; what: string }) {
  if (!state) return null;
  if (!state.connected) return <p className="text-xs text-muted-foreground">{name} isn't connected, so {what}.</p>;
  if (state.error) return <p className="text-xs text-amber-700">{name} couldn't be reached ({state.error}).{state.syncedAt !== undefined ? ` Using the copy from ${state.syncedAt ? new Date(state.syncedAt).toLocaleString() : "never"}.` : ""}</p>;
  return null;
}

export const fmtDay = (d: string) => new Date(d + "T00:00:00Z").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const num = (n: number | null | undefined, digits = 0) => (n === null || n === undefined ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: digits }));

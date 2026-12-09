import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Button, Field, Input, useAction } from "@/kit/ui";
import { dayConfig, isoToLocal, TYPE_LABEL, type AssetType, type MeterKind } from "@/lib/model";

// ---- shapes returned by functions/api.ts ----
export type Asset = { id: string; asset_id: string; name: string; type: string; location: string; make: string; model: string; serial: string; install_date: string; criticality: string; status: "running" | "down" | "maintenance" | "retired"; running_hours: number | null; hours_date: string; notes: string };
export type Spare = { item: string; qty: number; uom: string };
export type Breakdown = { id: string; bd_id: string; date: string; asset_id: string; asset_name: string; start_at: string; end_at: string | null; minutes: number; status: "open" | "closed"; cause: string; description: string; action: string; spares: Spare[]; reported_by: string; closed_by: string };
export type CheckItem = { item: string; done: boolean; note: string };
export type WorkOrder = { id: string; wo_id: string; date: string; asset_id: string; asset_name: string; plan_id: string | null; bd_id: string | null; kind: "preventive" | "corrective"; title: string; due_date: string | null; due_hours: number | null; checklist: CheckItem[]; status: "open" | "in_progress" | "done" | "cancelled"; findings: string; minutes_spent: number | null; hours_at_done: number | null; started_at: string | null; completed_at: string | null; completed_by: string; cancel_note: string; created_by: string; overdue?: boolean; running_hours?: number | null };
export type Plan = { id: string; asset_id: string; title: string; interval_kind: "days" | "hours"; interval_value: number; checklist: string[]; start_date: string; start_hours: number | null; last_done_date: string | null; last_done_hours: number | null; active: boolean; due_date: string | null; due_hours: number | null; asset_name?: string; running_hours?: number | null; open_wo?: string | null };
export type Meter = { id: string; code: string; name: string; kind: MeterKind; unit: string; location: string; multiplier: number; active: boolean };
export type Rel = { asset_id: string; breakdowns: number; downtime_min: number; mttr_min: number | null; mtbf_hours: number | null; availability_pct: number };
export type Options = { today: string; assets: Asset[]; meters: Meter[]; causes: string[]; locations: string[] };

export function useOptions(open = true) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error: load.error, refresh };
}
/** The plant's time settings (time zone, day start). */
export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}
/** Plant local "YYYY-MM-DD HH:mm". */
export const fmtLocal = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).replace("T", " ") : "");
/** Plant local time now, for datetime-local inputs. */
export const nowLocal = (tz: number) => isoToLocal(new Date().toISOString(), tz);
export const fmtMin = (m: number | null | undefined) => {
  if (m === null || m === undefined) return "—";
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min` : `${m} min`;
};
export const typeLabel = (t: string) => TYPE_LABEL[t as AssetType] ?? t;

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

const ST = { running: "good", down: "bad", maintenance: "warn", retired: "muted" } as const;
const ST_LABEL = { running: "Running", down: "Down", maintenance: "Under maintenance", retired: "Retired" } as const;
export const assetBadge = (s: Asset["status"]) => <Badge tone={ST[s] ?? "muted"}>{ST_LABEL[s] ?? s}</Badge>;
const WO = { open: "info", in_progress: "warn", done: "good", cancelled: "muted" } as const;
const WO_LABEL = { open: "Open", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;
export const woBadge = (w: Pick<WorkOrder, "status" | "overdue">) => (
  <span className="inline-flex gap-1">
    <Badge tone={WO[w.status] ?? "muted"}>{WO_LABEL[w.status] ?? w.status}</Badge>
    {w.overdue && <Badge tone="bad">Overdue</Badge>}
  </span>
);
export const critBadge = (c: string) => <Badge tone={c === "high" ? "bad" : c === "low" ? "muted" : "info"}>{c}</Badge>;
export const dueText = (w: { due_date: string | null; due_hours: number | null }) => (w.due_date ? w.due_date : w.due_hours !== null ? `at ${w.due_hours.toLocaleString()} h` : "—");

export function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function RangeBar({ from, to, onChange, onShow, busy, children }: { from: string; to: string; onChange: (from: string, to: string) => void; onShow: () => void; busy?: boolean; children?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end gap-2">
      <Field label="From"><Input type="date" value={from} onChange={(e) => onChange(e.target.value, to)} className="w-40" /></Field>
      <Field label="To"><Input type="date" value={to} onChange={(e) => onChange(from, e.target.value)} className="w-40" /></Field>
      {children}
      <Button disabled={busy} onClick={onShow}>Show</Button>
    </div>
  );
}

/** Typed spares used: item, quantity, unit. */
export function SparesEditor({ value, onChange }: { value: { item: string; qty: string; uom: string }[]; onChange: (v: { item: string; qty: string; uom: string }[]) => void }) {
  const set = (i: number, k: "item" | "qty" | "uom", v: string) => onChange(value.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  return (
    <div className="space-y-1.5">
      {value.map((s, i) => (
        <div key={i} className="flex gap-1.5">
          <Input value={s.item} onChange={(e) => set(i, "item", e.target.value)} placeholder="Bearing 6205" />
          <Input inputMode="decimal" value={s.qty} onChange={(e) => set(i, "qty", e.target.value)} placeholder="Qty" className="w-20" />
          <Input value={s.uom} onChange={(e) => set(i, "uom", e.target.value)} placeholder="nos" className="w-20" />
          <Button size="sm" tone="ghost" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</Button>
        </div>
      ))}
      <Button size="sm" tone="outline" onClick={() => onChange([...value, { item: "", qty: "", uom: "nos" }])}>Add spare</Button>
    </div>
  );
}
export const sparesText = (s: Spare[]) => s.map((x) => `${x.item} ×${x.qty}${x.uom && x.uom !== "nos" ? ` ${x.uom}` : ""}`).join(" · ");

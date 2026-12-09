import { useCallback, useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { Badge } from "@/kit/ui";
import { CUSTOMER_STATUS_LABEL, PRIORITY_LABEL, type Contact, type CustomerStatus, type DueBucket, type OrderLine, type Priority, type ScheduleEntry } from "@/lib/model";

export type DispatchState = { connected: boolean; known: boolean; syncedAt: string | null; error: string | null };
export type Line = OrderLine & { dispatched: number | null; balance: number; schedule: ScheduleEntry[]; scheduled: number; bucket: DueBucket | null };
export type Order = {
  order_id: string;
  order_date: string;
  customer_id: string;
  customer_name: string;
  po_no: string;
  po_date: string | null;
  notes: string;
  lines: Line[];
  status: "draft" | "approved" | "closed" | "cancelled";
  rev: string;
  pending_rev: string;
  approved_at: string | null;
  close_note: string;
  closed_at: string | null;
  closed_by: string;
  value: number;
  pieces_ordered: number;
  pieces_balance: number;
  dispatch_known: boolean;
  open: boolean;
  complete: boolean;
  created_by: string;
  updated_at: string | null;
  updated_by: string;
};
export type OpenLine = Line & { order_id: string; customer_id: string; customer_name: string; po_no: string };
export type Customer = {
  customer_id: string;
  code: string;
  name: string;
  tax_id: string;
  billing_address: string;
  shipping_address: string;
  contacts: Contact[];
  payment_terms: string;
  status: CustomerStatus;
  notes: string;
  updated_at: string | null;
  updated_by: string;
};
export type Options = {
  customers: { customer_id: string; code: string; name: string; status: CustomerStatus }[];
  parts: { part_no: string; description: string; rev: string }[];
  partsState: { connected: boolean; syncedAt: string | null; error: string | null; count: number };
  requirePartLink: boolean;
  paymentTerms: string[];
};

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const orderBadge = (o: Pick<Order, "status" | "complete" | "pending_rev">) => (
  <span className="inline-flex gap-1">
    {o.status === "draft" && <Badge tone="warn">Draft</Badge>}
    {o.status === "approved" && (o.complete ? <Badge tone="good">Fully dispatched</Badge> : <Badge tone="info">Open</Badge>)}
    {o.status === "closed" && <Badge tone="muted">Closed</Badge>}
    {o.status === "cancelled" && <Badge tone="bad">Cancelled</Badge>}
    {o.pending_rev && o.status === "approved" && <Badge tone="warn">Amendment waiting</Badge>}
  </span>
);
export const customerBadge = (s: CustomerStatus) => <Badge tone={s === "active" ? "good" : s === "on_hold" ? "warn" : "muted"}>{CUSTOMER_STATUS_LABEL[s] ?? s}</Badge>;
export const priorityBadge = (p: Priority) => (p === "normal" ? <span className="text-xs text-muted-foreground">Normal</span> : <Badge tone={p === "urgent" ? "bad" : "warn"}>{PRIORITY_LABEL[p]}</Badge>);
export const bucketBadge = (b: DueBucket | null) => (b === "overdue" ? <Badge tone="bad">Overdue</Badge> : b === "due_soon" ? <Badge tone="warn">Due soon</Badge> : null);
/** Dispatched pieces, or "not connected" (never a made-up 0). */
export const dispatchedText = (d: number | null) => (d === null ? <span className="text-xs text-muted-foreground">not connected</span> : d.toLocaleString());

export function DispatchNote({ state }: { state?: DispatchState }) {
  if (!state) return null;
  if (!state.connected) return <p className="rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">Finished Goods & Dispatch isn't connected, so dispatched pieces aren't known. Balances are the full ordered pieces.</p>;
  if (state.error) return <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">Couldn't fetch dispatches just now ({state.error}). Showing the copy from {state.syncedAt ? new Date(state.syncedAt).toLocaleString() : "never"}.</p>;
  return null;
}

/** Customers, approved parts and payment terms for the forms. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    try {
      setOpts(await api<Options>("options"));
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error, refresh };
}

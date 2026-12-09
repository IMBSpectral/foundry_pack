import { useCallback, useEffect, useState } from "react";
import { api } from "@/kit/cloud";
import { Badge } from "@/kit/ui";

export type Lot = {
  fg_lot_id: string;
  date: string;
  part_no: string;
  inspection_id: string | null;
  casting_lot_id: string | null;
  from_quality: boolean;
  location: string;
  bin: string;
  notes: string;
  status: "ok" | "cancelled";
  received: number;
  adjusted: number;
  dispatched: number;
  reserved: number;
  on_hand: number;
  available: number;
  created_by: string;
  created_at: string | null;
};
export type PartTotal = { part_no: string; lots: number; on_hand: number; reserved: number; available: number };
export type Adjustment = {
  id: string;
  fg_lot_id: string;
  part_no: string;
  delta: number;
  reason: string;
  note: string;
  status: "pending" | "approved" | "rejected";
  requested_by_uid: string;
  requested_by: string;
  requested_at: string;
  decided_by: string;
  decided_at: string | null;
  decision_note: string;
};
export type DnLine = { line_no: number; order_id: string | null; order_line: number | null; from_order: boolean; part_no: string; pieces: number; notes: string; picks: { fg_lot_id: string; pieces: number }[] };
export type Dn = {
  dispatch_id: string;
  date: string;
  status: "draft" | "dispatched" | "cancelled";
  customer_id: string | null;
  customer_name: string;
  from_customer: boolean;
  ship_to: string;
  vehicle_no: string;
  lr_no: string;
  transporter: string;
  invoice_no: string;
  invoice_date: string | null;
  notes: string;
  dispatched_at: string | null;
  dispatched_by: string;
  cancel_note: string;
  cancelled_at: string | null;
  cancelled_by: string;
  lines: DnLine[];
  pieces: number;
  created_by: string;
  updated_at: string | null;
};
export type QualityRow = { inspection_id: string; lot_id: string; part_no: string; accepted: number; taken: number; own_received: number; receivable: number };
export type Options = {
  locations: string[];
  reasons: string[];
  transporters: string[];
  customers: { customer_id: string; code: string; name: string; status: string }[];
  customersState: { connected: boolean; syncedAt: string | null; error: string | null; count: number };
  qualityConnected: boolean;
  requireQualityLink: boolean;
  requireOrderLink: boolean;
  allowOverDispatch: boolean;
  requireInvoice: boolean;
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

export const dnBadge = (s: Dn["status"]) => (s === "dispatched" ? <Badge tone="good">Dispatched</Badge> : s === "draft" ? <Badge tone="warn">Draft</Badge> : <Badge tone="bad">Cancelled</Badge>);
export const adjBadge = (s: Adjustment["status"]) => (s === "approved" ? <Badge tone="good">Approved</Badge> : s === "pending" ? <Badge tone="warn">Waiting</Badge> : <Badge tone="bad">Rejected</Badge>);
export const placeText = (l: { location: string; bin: string }) => [l.location, l.bin].filter(Boolean).join(" / ") || "—";

/** Locations, reasons, customers and link settings for the forms. Loaded when a form opens. */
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

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/kit/cloud";
import { Badge, Button, Field, Input, useAction } from "@/kit/ui";
import { CATEGORY_LABEL, type Category, type PoLine } from "@/lib/model";

// ---- shapes returned by functions/api.ts ----
export type Material = { id: string; code: string; description: string; uom: string; category: string; reorder_level: number; grade_code: string; active: boolean };
export type Supplier = { id: string; code: string; name: string; approved: boolean; materials: string[]; contact: string; phone: string; email: string; address: string; notes: string; active: boolean };
export type PR = { id: string; pr_id: string; date: string; material_code: string; qty: number; needed_by: string; department: string; reason: string; status: "open" | "approved" | "rejected" | "ordered" | "closed"; po_id: string | null; raised_by: string; raised_by_name: string; decided_by: string; decided_at: string | null; decision_note: string };
export type PO = { id: string; po_id: string; date: string; supplier_code: string; supplier_name: string; expected_date: string; lines: PoLine[]; notes: string; status: "draft" | "approved" | "received" | "closed" | "cancelled"; raised_by: string; raised_by_name: string; approved_by_name: string; approved_at: string | null; status_note: string };
export type PoBal = PoLine & { received: number; remaining: number };
export type GRN = { id: string; grn_id: string; date: string; po_id: string; supplier_code: string; supplier_name: string; vehicle: string; challan_no: string; invoice_no: string; notes: string; received_by: string };
export type Batch = { id: string; batch_id: string; grn_id: string; date: string; po_id: string; supplier_code: string; supplier_lot: string; material_code: string; uom: string; received_qty: number; inspection: "pending" | "accepted" | "partial" | "rejected"; accepted_qty: number | null; rejected_qty: number | null; inspection_note: string; cert_ref: string; inspected_by: string; inspected_at: string | null; balance: number };
export type Issue = { id: string; issue_id: string; date: string; material_code: string; qty: number; uom: string; issued_to: string; ref: string; notes: string; draws: { batch_id: string; qty: number }[]; status: "issued" | "cancelled"; issued_by: string; cancel_note: string; cancelled_by: string };
export type Move = { id: string; at: string; date: string; kind: string; material_code: string; batch_id: string; qty: number; ref: string; note: string; by: string };
export type StockRow = { material_code: string; description: string; uom: string; category: string; on_hand: number; reorder_level: number; below_reorder: boolean; grade_code?: string; awaiting_inspection?: number; batches?: number };
export type MasterState = { connected: boolean; syncedAt: string | null; error: string | null; count: number };
export type Options = {
  today: string;
  materials: Material[];
  suppliers: Supplier[];
  grades: { code: string; description: string }[];
  gradesState: MasterState;
  departments: string[];
  uoms: string[];
  categories: Category[];
  fourEyes: boolean;
  tolerancePct: number;
};

/** Masters, departments and units for the forms. Loaded when a form opens. */
export function useOptions(open = true) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error: load.error, refresh };
}

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const qty = (n: number | null | undefined, uom?: string) => (n === null || n === undefined ? "—" : `${Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 })}${uom ? ` ${uom}` : ""}`);
export const catLabel = (c: string) => CATEGORY_LABEL[c as Category] ?? c;

const PR_TONE = { open: "warn", approved: "info", rejected: "bad", ordered: "good", closed: "muted" } as const;
const PO_TONE = { draft: "warn", approved: "info", received: "good", closed: "muted", cancelled: "bad" } as const;
const INSP_TONE = { pending: "warn", accepted: "good", partial: "info", rejected: "bad" } as const;
const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
export const prBadge = (s: PR["status"]) => <Badge tone={PR_TONE[s] ?? "muted"}>{cap(s)}</Badge>;
export const poBadge = (s: PO["status"]) => <Badge tone={PO_TONE[s] ?? "muted"}>{cap(s === "draft" ? "awaiting approval" : s)}</Badge>;
export const inspBadge = (s: Batch["inspection"]) => <Badge tone={INSP_TONE[s] ?? "muted"}>{s === "pending" ? "Awaiting inspection" : cap(s)}</Badge>;
export const KIND_LABEL: Record<string, string> = { receipt: "Receipt (accepted)", issue: "Issue", issue_cancel: "Issue cancelled", adjust: "Stock count" };

export function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** From / To inputs with a Show button. */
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

export const ConnState = ({ name, state }: { name: string; state?: MasterState }) =>
  !state ? null : !state.connected ? (
    <span className="text-[11px] text-muted-foreground">{name}: not connected (type it)</span>
  ) : state.error ? (
    <span className="text-[11px] text-amber-700">{name} couldn't be reached; using the copy from {state.syncedAt ? new Date(state.syncedAt).toLocaleString() : "never"}</span>
  ) : (
    <span className="text-[11px] text-muted-foreground">{name}: connected · {state.count} item(s)</span>
  );

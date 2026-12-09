import { Link } from "react-router-dom";
import { useSession } from "@/kit/session";
import { Badge, Table } from "@/kit/ui";
import { dayConfig, STATUS_LABEL, type Status } from "@/lib/model";
import type { Job } from "./types";

export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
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

export function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const TONE: Record<Status, "muted" | "info" | "warn" | "good"> = { open: "muted", sent: "info", received: "warn", done: "good" };
export const statusBadge = (s: Status, overdue?: boolean) => (
  <span className="inline-flex gap-1">
    <Badge tone={TONE[s]}>{STATUS_LABEL[s]}</Badge>
    {overdue && <Badge tone="bad">Overdue</Badge>}
  </span>
);
export const jobLink = (j: { job_id: string }) => `/jobs/${encodeURIComponent(j.job_id)}`;
export const where = (j: Job) => (j.mode === "outsourced" ? `${j.vendor}${j.challan_no ? ` · ${j.challan_no}` : ""}` : `${j.machine} · ${j.operation}${j.operator ? ` · ${j.operator}` : ""}`);
export const dash = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? v.toLocaleString() : v);

export function JobTable({ rows, onRow, empty }: { rows: Job[]; onRow?: (j: Job) => void; empty?: string }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty={empty ?? "No machining jobs."}
      cols={[
        { key: "job_id", label: "Job", render: (r) => <Link to={jobLink(r)} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.job_id}</Link> },
        { key: "date", label: "Date" },
        { key: "lot_id", label: "Lot", render: (r) => <span>{r.lot_id} {!r.from_lot && <Badge tone="warn">Typed</Badge>}</span> },
        { key: "part_no", label: "Part" },
        { key: "where", label: "In-house / vendor", render: (r) => <span className="text-xs">{r.mode === "outsourced" ? <Badge tone="info">Outsourced</Badge> : <Badge>In-house</Badge>} {where(r)}</span> },
        { key: "pieces_in", label: "Pieces in", className: "text-right" },
        { key: "pieces_received", label: "Back", className: "text-right", render: (r) => (r.mode === "outsourced" ? dash(r.pieces_received) : "") },
        { key: "machined_ok", label: "Machined OK", className: "text-right", render: (r) => dash(r.machined_ok) },
        { key: "rejected", label: "Rejected", className: "text-right", render: (r) => dash(r.rejected) },
        { key: "expected_date", label: "Due back", render: (r) => (r.mode === "outsourced" && r.status === "sent" ? r.expected_date ?? "—" : "") },
        { key: "status", label: "Status", render: (r) => statusBadge(r.status, r.overdue) },
      ]}
    />
  );
}

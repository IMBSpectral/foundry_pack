import { Link } from "react-router-dom";
import { useSession } from "@/kit/session";
import { Badge, Table } from "@/kit/ui";
import { dayConfig, isoToLocal, PROCESS_LABEL, type Need, type Process, type Status } from "@/lib/model";
import type { Batch, LinkState } from "./types";

/** The plant's time settings (time zone, day start). */
export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}
/** "DD HH:mm" style plant time for tables. */
export const fmtLocal = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).replace("T", " ") : "");
export const processLabel = (p: string) => PROCESS_LABEL[p as Process] ?? p;

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const statusBadge = (s: Status) => (s === "done" ? <Badge tone="good">Done</Badge> : s === "failed" ? <Badge tone="bad">Failed</Badge> : <Badge tone="info">In furnace</Badge>);
export const needBadge = (n?: Need) => (n === "required" ? <Badge tone="good">Needs treatment</Badge> : n === "not_required" ? <Badge tone="warn">Not required</Badge> : null);
export const batchLink = (b: { batch_id: string }) => `/batches/${encodeURIComponent(b.batch_id)}`;

/** "Not connected" / "couldn't be reached" for a link, never a 0. */
export function LinkNote({ name, s }: { name: string; s?: LinkState }) {
  if (!s) return null;
  if (!s.connected) return <span className="text-xs text-muted-foreground">{name}: not connected</span>;
  if (s.error) return <span className="text-xs text-amber-700">{name}: couldn't be reached ({s.error})</span>;
  return <span className="text-xs text-emerald-700">{name}: connected</span>;
}

export const lotsText = (b: Pick<Batch, "lots">) => b.lots.map((l) => `${l.lot_id} (${l.part_no || "—"}) ×${l.pieces}`).join(" · ");

export function BatchTable({ rows, onRow, tz, empty = "No batches." }: { rows: Batch[]; onRow?: (b: Batch) => void; tz: number; empty?: string }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty={empty}
      cols={[
        { key: "batch_id", label: "Batch", render: (r) => <Link className="font-medium hover:underline" to={batchLink(r)} onClick={(e) => e.stopPropagation()}>{r.batch_id}</Link> },
        { key: "date", label: "Loaded on" },
        { key: "furnace", label: "Furnace" },
        { key: "cycle", label: "Cycle", render: (r) => <span>{r.cycle}<span className="block text-xs text-muted-foreground">{processLabel(r.process)} · {r.set_temp_c ?? "—"} °C · {r.soak_min ?? "—"} min · {r.cooling}</span></span> },
        { key: "lots", label: "Lots (part × pieces)", render: (r) => <span className="text-xs">{lotsText(r)}{r.lots.some((l) => !l.from_link) && <> <Badge tone="warn">Typed</Badge></>}</span> },
        { key: "pieces", label: "Pieces", className: "text-right" },
        { key: "status", label: "Status", render: (r) => statusBadge(r.status) },
        { key: "actual", label: "Actual °C", render: (r) => (r.actual_temp_c === null ? "—" : <span>{r.actual_temp_c}{r.temp_deviation ? <span className={Math.abs(r.temp_deviation) > 20 ? " text-amber-700" : " text-muted-foreground"}> ({r.temp_deviation > 0 ? "+" : ""}{r.temp_deviation})</span> : null}</span>) },
        { key: "time", label: "Start – end", render: (r) => (r.start_at ? <span className="text-xs">{fmtLocal(r.start_at, tz)} – {fmtLocal(r.end_at, tz).slice(11)}</span> : "—") },
        { key: "operator", label: "Operator" },
      ]}
    />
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

import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Table, useAction, type Col } from "@/kit/ui";
import { dayConfig, isoToLocal, type Productivity, type Reject } from "@/lib/model";
import type { CastingLot, Options, Rec } from "./types";

/** The plant's time settings (time zone, day start). */
export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}
export const fmtTime = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).slice(11) : "");
export const fmtLocal = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).replace("T", " ") : "");
export const rejectsText = (r: Reject[]) => r.map((x) => `${x.reason} ${x.pieces}`).join(" · ");
export const recLink = (r: { record_id: string }) => `/records/${encodeURIComponent(r.record_id)}`;
export const lotLink = (l: { lot_id: string }) => `/lots/${encodeURIComponent(l.lot_id)}`;

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** Operations, machines and reasons from Settings. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !opts) void refresh();
  }, [open, opts, refresh]);
  return { opts, error: load.error };
}

export function RecTable({ rows, onRow, showDate, tz, empty = "No fettling recorded yet." }: { rows: Rec[]; onRow?: (r: Rec) => void; showDate?: boolean; tz: number; empty?: string }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty={empty}
      cols={[
        { key: "record_id", label: "Record", render: (r) => <Link to={recLink(r)} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.record_id}</Link> },
        ...(showDate ? [{ key: "date", label: "Date" } as Col<Rec>] : []),
        { key: "lot_id", label: "Casting lot", render: (r) => <span><Link to={lotLink(r)} className="hover:underline" onClick={(e) => e.stopPropagation()}>{r.lot_id}</Link> {r.typed && <Badge tone="warn">Typed</Badge>}</span> },
        { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
        { key: "operations", label: "Operations", render: (r) => <span className="text-xs">{r.operations.join(", ")}{r.shot_machine ? ` · ${r.shot_machine}${r.shot_cycle ? ` (${r.shot_cycle})` : ""}` : ""}</span> },
        { key: "pieces_in", label: "Pieces in", className: "text-right" },
        { key: "cleaned_pieces", label: "Cleaned", className: "text-right", render: (r) => <span className="font-medium text-emerald-700">{r.cleaned_pieces.toLocaleString()}</span> },
        { key: "rejected_pieces", label: "Rejected", className: "text-right", render: (r) => <span title={rejectsText(r.rejects)}>{r.rejected_pieces.toLocaleString()}</span> },
        { key: "in_work", label: "Still in work", className: "text-right", render: (r) => (r.in_work ? <span className="text-amber-700">{r.in_work}</span> : "0") },
        { key: "operator", label: "Operator" },
        { key: "time", label: "Time", render: (r) => <span className="text-xs">{r.start_at || r.end_at ? `${fmtTime(r.start_at, tz) || "?"}–${fmtTime(r.end_at, tz) || "?"}` : "—"}</span> },
      ]}
    />
  );
}

export function QueueTable({ rows, onPick }: { rows: CastingLot[]; onPick?: (l: CastingLot) => void }) {
  return (
    <Table
      rows={rows}
      rowKey="lot_id"
      empty="No casting lots waiting for fettling."
      cols={[
        { key: "lot_id", label: "Casting lot", render: (r) => <Link to={lotLink(r)} className="font-medium hover:underline">{r.lot_id}</Link> },
        { key: "date", label: "Shaken out" },
        { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
        { key: "heat_no", label: "Heat · pour", render: (r) => <span className="text-xs">{r.heat_no} · {r.pour_id}</span> },
        { key: "recovered_pieces", label: "Recovered", className: "text-right" },
        { key: "taken", label: "Taken by fettling", className: "text-right" },
        { key: "available", label: "Waiting", className: "text-right", render: (r) => <span className="font-semibold">{r.available.toLocaleString()}</span> },
        ...(onPick ? [{ key: "x", label: "", render: (r: CastingLot) => <button className="rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:opacity-90" onClick={() => onPick(r)}>Fettle</button> }] : []),
      ]}
    />
  );
}

export function ProdTable({ rows, label }: { rows: Productivity[]; label: string }) {
  return (
    <Table
      rows={rows}
      rowKey="key"
      empty="Nothing in this range."
      cols={[
        { key: "key", label, render: (r) => <span className="font-medium">{r.key}</span> },
        { key: "records", label: "Records", className: "text-right" },
        { key: "pieces_in", label: "Pieces in", className: "text-right", render: (r) => r.pieces_in.toLocaleString() },
        { key: "cleaned", label: "Cleaned", className: "text-right", render: (r) => r.cleaned.toLocaleString() },
        { key: "rejected", label: "Rejected", className: "text-right", render: (r) => r.rejected.toLocaleString() },
        { key: "minutes", label: "Hours recorded", className: "text-right", render: (r) => (r.minutes ? (Math.round(r.minutes / 6) / 10).toLocaleString() : "—") },
        { key: "per_hour", label: "Cleaned / hour", className: "text-right", render: (r) => (r.per_hour === null ? "—" : r.per_hour) },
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

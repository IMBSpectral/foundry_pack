import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, Table, useAction, type Col } from "@/kit/ui";
import { dayConfig, isoToLocal, type ReconRow, type Reject } from "@/lib/model";
import type { Lot, Options } from "./types";

/** The plant's time settings (time zone, day start). */
export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}
/** "HH:mm" in plant time. */
export const fmtTime = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).slice(11) : "");
export const fmtLocal = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).replace("T", " ") : "");
export const pctText = (p: number | null) => (p === null ? "—" : `${p}%`);
export const rejectsText = (r: Reject[]) => r.map((x) => `${x.reason} ${x.pieces}`).join(" · ");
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

/** Reject reasons and whether lots must come from Pouring. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open && !opts) void refresh();
  }, [open, opts, refresh]);
  return { opts, error: load.error };
}

export const statusBadge = (l: Pick<Lot, "status">) => (l.status === "closed" ? <Badge tone="good">Closed</Badge> : <Badge tone="info">Open</Badge>);

export function LotTable({ rows, onRow, showDate, empty = "No casting lots yet." }: { rows: Lot[]; onRow?: (l: Lot) => void; showDate?: boolean; empty?: string }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty={empty}
      cols={[
        { key: "lot_id", label: "Casting lot", render: (r) => <Link to={lotLink(r)} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.lot_id}</Link> },
        ...(showDate ? [{ key: "date", label: "Date" } as Col<Lot>] : []),
        { key: "part_no", label: "Part", render: (r) => <span className="font-medium">{r.part_no}</span> },
        {
          key: "pour_id",
          label: "Pour · heat · pattern",
          render: (r) => (
            <span className="text-xs">
              {r.pour_id} · {r.heat_no} · {r.pattern_code} {r.pair_group_id && <Badge tone="info">Pair</Badge>} {r.typed && <Badge tone="warn">Typed</Badge>}
            </span>
          ),
        },
        { key: "estimated_pieces", label: "Estimated (estimate)", className: "text-right", render: (r) => r.estimated_pieces.toLocaleString() },
        { key: "recovered_pieces", label: "Recovered", className: "text-right", render: (r) => <span className="font-medium">{r.recovered_pieces.toLocaleString()}</span> },
        { key: "rejected_pieces", label: "Rejected", className: "text-right", render: (r) => <span title={rejectsText(r.rejects)}>{r.rejected_pieces.toLocaleString()}</span> },
        { key: "recovery_pct", label: "Recovery", className: "text-right", render: (r) => <span className={r.low ? "font-medium text-amber-700" : ""}>{pctText(r.recovery_pct)}</span> },
        { key: "sand_kg", label: "Sand kg", className: "text-right", render: (r) => (r.sand_kg === null ? "—" : r.sand_kg.toLocaleString()) },
        { key: "status", label: "", render: (r) => <span className="flex gap-1">{statusBadge(r)}{r.override_reason && <Badge tone="bad">Over limit</Badge>}</span> },
      ]}
    />
  );
}

/** Estimated against actual totals (by part, by day or by lot). */
export function ReconTable({ rows, label, link }: { rows: ReconRow[]; label: string; link?: boolean }) {
  return (
    <Table
      rows={rows}
      rowKey="key"
      empty="No casting lots in this range."
      cols={[
        { key: "key", label, render: (r) => (link ? <Link className="font-medium hover:underline" to={lotLink({ lot_id: r.key })}>{r.key}</Link> : <span className="font-medium">{r.key}</span>) },
        ...(link ? [] : [{ key: "lots", label: "Lots", className: "text-right" } as Col<ReconRow>]),
        { key: "estimated", label: "Estimated (estimate)", className: "text-right", render: (r) => r.estimated.toLocaleString() },
        { key: "recovered", label: "Recovered", className: "text-right", render: (r) => r.recovered.toLocaleString() },
        { key: "rejected", label: "Rejected", className: "text-right", render: (r) => r.rejected.toLocaleString() },
        { key: "unaccounted", label: "Not found", className: "text-right", render: (r) => r.unaccounted.toLocaleString() },
        { key: "pct", label: "Recovery", className: "text-right", render: (r) => <span className={r.low ? "font-medium text-amber-700" : ""}>{pctText(r.pct)}{r.low ? " ⚠" : ""}</span> },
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

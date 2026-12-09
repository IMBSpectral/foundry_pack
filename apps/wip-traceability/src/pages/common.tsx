import { Link } from "react-router-dom";
import { toast } from "sonner";
import { api } from "@/kit/cloud";
import { Badge, Button, fmtDate, Table, useAction } from "@/kit/ui";
import { STAGE_LABEL, type Stage } from "@/lib/model";
import type { Lot, SourceState } from "./types";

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

export const stageName = (s: Stage | null | undefined) => (s ? STAGE_LABEL[s] : "—");
export const lotLink = (id: string) => `/lots/${encodeURIComponent(id)}`;
export const dash = (v: number | string | null | undefined) => (v === null || v === undefined || v === "" ? "—" : typeof v === "number" ? v.toLocaleString() : v);

/** "Last synced" with a Refresh button. */
export function SyncBar({ lastSynced, onDone }: { lastSynced: string | null; onDone: () => void }) {
  const sync = useAction();
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground">
      Last synced {lastSynced ? fmtDate(lastSynced) : "never"}
      <Button size="sm" tone="outline" disabled={sync.busy} onClick={() => void sync.run(async () => { await api("sync.run"); toast.success("Data refreshed"); onDone(); })}>
        {sync.busy ? "Refreshing…" : "Refresh"}
      </Button>
      {sync.error && <span className="text-red-700">{sync.error}</span>}
    </span>
  );
}

export function SourcesTable({ rows }: { rows: SourceState[] }) {
  return (
    <Table
      rows={rows}
      rowKey="source"
      cols={[
        { key: "label", label: "Source", render: (r) => <span className="font-medium">{r.label}</span> },
        { key: "state", label: "State", render: (r) => (!r.connected ? <Badge>Not connected</Badge> : r.error ? <Badge tone="bad">Error</Badge> : r.synced_at ? <Badge tone="good">OK</Badge> : <Badge tone="warn">Not read yet</Badge>) },
        { key: "count", label: "Records", className: "text-right", render: (r) => (r.connected && r.synced_at ? r.count.toLocaleString() : "—") },
        { key: "synced_at", label: "Last good read", render: (r) => (r.synced_at ? fmtDate(r.synced_at) : "—") },
        { key: "range", label: "Dates", render: (r) => (r.from_date ? `${r.from_date} to ${r.to_date}` : r.connected && r.synced_at ? "current stock" : "—") },
        { key: "error", label: "Last error", render: (r) => <span className="text-xs text-red-700">{r.error ?? ""}</span> },
      ]}
    />
  );
}

export function LotTable({ rows, onRow, empty }: { rows: Lot[]; onRow?: (l: Lot) => void; empty?: string }) {
  return (
    <Table
      rows={rows}
      rowKey="lot_id"
      onRow={onRow}
      empty={empty ?? "No lots."}
      cols={[
        { key: "lot_id", label: "Lot", render: (r) => <Link to={lotLink(r.lot_id)} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{r.lot_id}</Link> },
        { key: "date", label: "Date" },
        { key: "part_no", label: "Part" },
        { key: "heat_no", label: "Heat", render: (r) => dash(r.heat_no) },
        { key: "pour_id", label: "Pour", render: (r) => dash(r.pour_id) },
        { key: "recovered", label: "Recovered", className: "text-right", render: (r) => dash(r.recovered) },
        { key: "stage", label: "Furthest stage", render: (r) => stageName(r.stage) },
        { key: "wip", label: "In WIP", className: "text-right", render: (r) => (r.wip ? <span title={stageName(r.wip_stage)}>{r.wip.toLocaleString()}</span> : "0") },
        { key: "fg_available", label: "FG stock", className: "text-right" },
        { key: "dispatched", label: "Dispatched", className: "text-right" },
        {
          key: "flags",
          label: "",
          render: (r) => (
            <span className="inline-flex flex-wrap gap-1">
              {!r.found && <Badge tone="warn">Not in Recovery</Badge>}
              {r.flags.length > 0 && <Badge tone="bad">{r.flags.length} problem(s)</Badge>}
              {r.watched && <Badge tone="info">On watch</Badge>}
              {r.matched && <span className="text-[11px] text-muted-foreground">{r.matched}</span>}
            </span>
          ),
        },
      ]}
    />
  );
}

import { Link } from "react-router-dom";
import { Badge, Table } from "@/kit/ui";
import { DISPOSITION_LABEL, SOURCE_LABEL, STAGE_LABEL, type Disposition, type Source, type StageOutputs } from "@/lib/model";
import type { Inspection, LinkState } from "./types";

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: string }) {
  return (
    <div className="rounded-lg border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-2xl font-semibold ${tone ?? ""}`}>{typeof value === "number" ? value.toLocaleString() : value}</p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

export const inspLink = (i: { inspection_id: string }) => `/inspections/${encodeURIComponent(i.inspection_id)}`;
const DTONE: Record<Disposition, "good" | "bad" | "warn" | "info"> = { accepted: "good", rejected: "bad", partial: "info", hold: "warn" };
export const dispBadge = (d: Disposition) => <Badge tone={DTONE[d]}>{DISPOSITION_LABEL[d]}</Badge>;
export const statusBadge = (s: "open" | "released") => (s === "released" ? <Badge tone="good">Released</Badge> : <Badge tone="warn">Waiting for release</Badge>);
export const NAMES: Record<string, string> = { recovery: "Shakeout & Recovery", fettling: "Fettling", treatment: "Heat Treatment", machining: "Machining" };

/** "Not connected" / "couldn't be reached" for a link, never a 0. */
export function LinkNote({ name, s }: { name: string; s?: LinkState }) {
  if (!s) return null;
  if (!s.connected) return <span className="text-xs text-muted-foreground">{name}: not connected</span>;
  if (s.error) return <span className="text-xs text-amber-700">{name}: couldn't be reached</span>;
  return <span className="text-xs text-emerald-700">{name}: connected</span>;
}

/** Each stage's pieces out, "not connected" when the app isn't linked. */
export function StageLine({ o }: { o: StageOutputs }) {
  const v = (n: number | null) => (n === null ? <span className="text-muted-foreground">not connected</span> : n.toLocaleString());
  return (
    <span className="text-xs">
      Recovered {v(o.recovered)} · cleaned {v(o.cleaned)} · heat-treated {v(o.treated)} · machined {v(o.machined)}
    </span>
  );
}
export const sourceText = (n: number | null, from: Source | null) => (n === null ? "not known" : `${n.toLocaleString()} ${from ? SOURCE_LABEL[from] : ""}`);
export const pendingText = (p: Source[]) => (p.length ? `Route still needs: ${p.map((s) => NAMES[s]).join(", ")}` : "");

export function InspTable({ rows, onRow, empty = "No inspection lots." }: { rows: Inspection[]; onRow?: (i: Inspection) => void; empty?: string }) {
  return (
    <Table
      rows={rows}
      onRow={onRow}
      empty={empty}
      cols={[
        { key: "inspection_id", label: "Inspection lot", render: (r) => <Link className="font-medium hover:underline" to={inspLink(r)} onClick={(e) => e.stopPropagation()}>{r.inspection_id}</Link> },
        { key: "date", label: "Date" },
        { key: "lot_id", label: "Casting lot", render: (r) => <span>{r.lot_id} {!r.from_link && <Badge tone="warn">Typed</Badge>}</span> },
        { key: "part_no", label: "Part" },
        { key: "stage", label: "Stage", render: (r) => STAGE_LABEL[r.stage] },
        { key: "pieces_inspected", label: "Inspected", className: "text-right" },
        { key: "accepted", label: "Accepted", className: "text-right text-emerald-700" },
        { key: "rejected", label: "Rejected", className: "text-right text-red-700" },
        { key: "rework", label: "Rework", className: "text-right text-amber-700" },
        { key: "defects", label: "Defects", render: (r) => <span className="text-xs">{r.defects.map((d) => `${d.code} ${d.count}`).join(" · ") || "—"}</span> },
        { key: "ndt", label: "NDT", render: (r) => <span className="text-xs">{r.ndt.map((n) => `${n.method} ${n.result}`).join(" · ") || "—"}</span> },
        { key: "disposition", label: "Disposition", render: (r) => dispBadge(r.disposition) },
        { key: "status", label: "Release", render: (r) => statusBadge(r.status) },
        { key: "inspector", label: "Inspector" },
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

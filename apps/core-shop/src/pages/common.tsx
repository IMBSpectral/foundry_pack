import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, useAction } from "@/kit/ui";
import { dayConfig, type BoxPart, type RejectLine } from "@/lib/model";

export type Life = { shots: number; left: number | null; used_pct: number | null; state: "untracked" | "ok" | "near" | "worn" };
export type Box = {
  id: string;
  code: string;
  description: string;
  rev: string;
  parts: BoxPart[];
  cores_per_box: number;
  core_weight_kg: number | null;
  process: string;
  box_life: number | null;
  shots_before: number;
  status: "active" | "retired";
  notes: string;
  cores_made: number;
  life: Life;
  updated_at: string | null;
  updated_by: string;
};
export type Batch = {
  id: string;
  batch_id: string;
  date: string;
  shift: string;
  core_box: string;
  part_no: string;
  made: number;
  ok: number;
  rejected: number;
  awaiting: number;
  rejects: RejectLine[];
  sand_ref: string;
  operator: string;
  machine: string;
  curing_min: number | null;
  notes: string;
  by: string;
  created_at: string | null;
  updated_at: string | null;
};
export type Move = { id: string; date: string; kind: "issue" | "scrap"; core_box: string; part_no: string; qty: number; mould_ref: string; pattern_code: string; note: string; by: string; at: string };
export type StockRow = { part_no: string; core_box: string; ok: number; issued: number; scrapped: number; available: number };
export type MasterState = { connected: boolean; syncedAt: string | null; error: string | null; count: number };
export type Options = {
  boxes: Box[];
  parts: { part_no: string; description: string }[];
  partsState: MasterState;
  shifts: string[];
  reasons: string[];
  machines: string[];
  processes: string[];
  requirePartLink: boolean;
  today: string;
};

/** The plant's time settings (time zone, day start). */
export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}

/** Core boxes, parts, shifts, reasons and machines. Loaded when a form opens. */
export function useOptions(open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options"))), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);
  return { opts, error: load.error, refresh };
}

export function Stat({ label, value, tone, hint }: { label: string; value: number | string; tone?: string; hint?: ReactNode }) {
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

export const partsText = (parts: BoxPart[]) => parts.map((p) => `${p.part_no} (${p.cores_per_piece}/casting)`).join(" · ") || "—";
export const rejectsText = (r: RejectLine[]) => r.map((x) => `${x.reason} ${x.qty}`).join(", ");
export const batchLink = (id: string) => `/batches/${encodeURIComponent(id)}`;
export const boxLink = (code: string) => `/boxes/${encodeURIComponent(code)}`;

export function LifeBadge({ life }: { life: Life }) {
  if (life.state === "untracked") return <Badge>Life not tracked</Badge>;
  if (life.state === "worn") return <Badge tone="bad">Life reached</Badge>;
  if (life.state === "near") return <Badge tone="warn">{life.used_pct}% used</Badge>;
  return <Badge tone="good">{life.used_pct}% used</Badge>;
}

export function LinkState({ name, state }: { name: string; state?: { connected: boolean; error: string | null; syncedAt?: string | null } }) {
  if (!state) return null;
  if (!state.connected) return <span className="text-xs text-muted-foreground">{name} isn't connected.</span>;
  if (state.error) return <span className="text-xs text-amber-700">{name} couldn't be reached just now ({state.error}).</span>;
  return <span className="text-xs text-muted-foreground">From {name}.</span>;
}

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api } from "@/kit/cloud";
import { useSession } from "@/kit/session";
import { Badge, cx, useAction } from "@/kit/ui";
import { dayConfig, isoToLocal, type CheckRow, type CheckState, type Chemistry, type MechSpec, type Spec, type Status } from "@/lib/model";

export type MasterState = { connected: boolean; syncedAt: string | null; error: string | null; count: number };
export type LinkSt = { connected: boolean; error: string | null };
export type MeltHeat = { heat_no: string; date: string; furnace: string; grade: string | null; status: string; tapped_at: string | null; weight_kg: number | null };
export type Equipment = { id: string; code: string; name: string; kind: string; last_cal: string; cal_due: string; status: string; notes: string; updated_by: string };
export type Options = {
  date: string;
  heats: MeltHeat[];
  heatsState: LinkSt;
  grades: { code: string; family: string; description: string }[];
  materialsState: MasterState;
  elements: string[];
  sampleTypes: string[];
  holdReasons: string[];
  additions: string[];
  equipment: Equipment[];
  ceFormula: "iron" | "steel";
  fourEyes: boolean;
  today: string;
};
export type Correction = { id: string; test_id: string; material: string; qty_kg: number; note: string; by: string; at: string };
export type Sample = {
  id: string;
  test_id: string;
  heat_no: string;
  date: string;
  sample_type: string;
  chemistry: Chemistry;
  ce: number | null;
  temp_c: number | null;
  nodularity_pct: number | null;
  microstructure: string;
  equipment: string;
  cal_overdue: boolean;
  tested_at: string | null;
  tested_local: string;
  operator: string;
  notes: string;
  by: string;
};
export type MechRow = { key: string; label: string; value: number | null; min: number | null; max: number | null; state: CheckState };
export type Mech = { id: string; heat_no: string; date: string; test_ref: string; tensile_mpa: number | null; yield_mpa: number | null; elongation_pct: number | null; hardness: number | null; hardness_unit: string; notes: string; by: string; at: string; check: { rows: MechRow[]; out: number } };
export type HeatBase = { heat_no: string; date: string; heat_key: string; furnace: string; grade: string; from_melting: boolean; status: Status; reason: string; decided_by: string; decided_at: string | null; held_by: string };
export type HeatFull = HeatBase & {
  grade_info: { code: string; family: string; description: string; spec: Spec; mech: MechSpec } | null;
  samples: (Sample & { check: { rows: CheckRow[]; out: number; missing: number; hasSpec: boolean }; corrections: Correction[] })[];
  latest: { test_id: string; sample_type: string; tested_at: string | null; ce: number | null; temp_c: number | null; nodularity_pct: number | null; out: number; missing: number } | null;
  mech: Mech[];
  decisions: { id: string; from_status: Status; to_status: Status; reason: string; out_of_spec: number; by: string; at: string }[];
};

export function usePlant() {
  const { settings } = useSession();
  return dayConfig(settings);
}
/** "HH:mm" in plant time. */
export const fmtTime = (iso: string | null | undefined, tz: number) => (iso ? isoToLocal(iso, tz).slice(11) : "");

/** Melting's heats for the day, grades, elements and equipment. Loaded when a form opens. */
export function useOptions(date: string, open: boolean) {
  const [opts, setOpts] = useState<Options>();
  const load = useAction();
  const refresh = useCallback(() => load.run(async () => setOpts(await api<Options>("options", { date }))), [date]); // eslint-disable-line react-hooks/exhaustive-deps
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

export const heatLink = (h: { heat_no: string; date: string }) => `/heats/${encodeURIComponent(h.heat_no)}?date=${h.date}`;

const STATUS: Record<Status, { tone: "good" | "warn" | "bad" | "muted"; label: string }> = {
  pending: { tone: "muted", label: "Waiting for decision" },
  approved: { tone: "good", label: "Approved" },
  held: { tone: "warn", label: "Held" },
  rejected: { tone: "bad", label: "Rejected" },
};
export const StatusBadge = ({ status }: { status: Status }) => <Badge tone={STATUS[status]?.tone ?? "muted"}>{STATUS[status]?.label ?? status}</Badge>;
export const sampleLabel = (t: string) => ({ bath: "Bath", final: "Final", ladle: "Ladle" })[t] ?? t;

export function LinkState({ name, state }: { name: string; state?: { connected: boolean; error: string | null } }) {
  if (!state) return null;
  if (!state.connected) return <span className="text-xs text-muted-foreground">{name} isn't connected.</span>;
  if (state.error) return <span className="text-xs text-amber-700">{name} couldn't be reached just now ({state.error}).</span>;
  return <span className="text-xs text-muted-foreground">From {name}.</span>;
}

export const limitText = (min: number | null, max: number | null) => (min === null && max === null ? "" : min !== null && max !== null ? `${min}–${max}` : min !== null ? `≥ ${min}` : `≤ ${max}`);

/** A value coloured by its check: red when out of the grade's range, amber when the grade needs it but it's missing. */
export function CheckCell({ value, state, min, max }: { value: number | null; state: CheckState; min?: number | null; max?: number | null }) {
  const lim = limitText(min ?? null, max ?? null);
  return (
    <span title={lim ? `Grade: ${lim}` : undefined} className={cx("tabular-nums", (state === "low" || state === "high") && "rounded bg-red-100 px-1 font-semibold text-red-800", state === "missing" && "text-amber-700")}>
      {value === null ? (state === "missing" ? "missing" : "—") : value}
      {state === "low" && " ↓"}
      {state === "high" && " ↑"}
    </span>
  );
}

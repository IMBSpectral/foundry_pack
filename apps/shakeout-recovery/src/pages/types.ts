import type { ReconRow, Reject } from "@/lib/model";

export type Lot = {
  id: string;
  lot_id: string;
  date: string;
  pour_id: string;
  pour_date: string | null;
  heat_no: string;
  pattern_code: string;
  pair_group_id: string | null;
  part_no: string;
  cavities: number | null;
  mould_count: number | null;
  estimated_pieces: number;
  cap: number | null;
  recovered_pieces: number;
  rejected_pieces: number;
  rejects: Reject[];
  unaccounted: number;
  recovery_pct: number | null;
  low: boolean;
  sand_kg: number | null;
  typed: boolean;
  status: "open" | "closed";
  override_reason: string;
  override_by: string;
  shakeout_at: string | null;
  operator: string;
  notes: string;
  closed_at: string | null;
  closed_by: string;
  by: string;
};

export type PourLine = { part_no: string; cavities: number; estimated_pieces: number; lot_id: string | null };
export type Pour = {
  pour_id: string;
  date: string;
  heat_no: string;
  furnace: string;
  pattern_code: string;
  pair_group_id: string | null;
  moulds_poured: number;
  moulds_scrapped: number;
  lines: PourLine[];
};
export type SchedPour = Pour & { due_at: string; state: "cooling" | "due" | "partly" };
export type Schedule = { connected: boolean; error: string | null; from: string; to: string; cooling_hours: number; pours: SchedPour[] };
export type Options = { reasons: string[]; requirePourLink: boolean; pouringConnected: boolean; today: string };

export type Recon = {
  from: string;
  to: string;
  alertPct: number;
  lots: Lot[];
  by_lot: ReconRow[];
  by_part: ReconRow[];
  by_day: ReconRow[];
  loss: Reject[];
  totals: { lots: number; estimated: number; recovered: number; rejected: number; unaccounted: number; pct: number | null; typed: number };
};

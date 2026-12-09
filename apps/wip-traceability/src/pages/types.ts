import type { Genealogy, LotSummary, Stage, WipRow } from "@/lib/model";

export type SourceState = { source: string; label: string; connected: boolean; count: number; synced_at: string | null; tried_at: string | null; error: string | null; from_date: string | null; to_date: string | null };
export type Watch = { id: string; lot_id: string; note: string; active: boolean; by: string; at: string; cleared_at: string | null; cleared_by: string; clear_note: string };
export type Note = { id: string; lot_id: string; note: string; by: string; at: string };
export type Lot = LotSummary & { watched?: boolean };
export type Overview = {
  today: string;
  wip: { rows: WipRow[]; total: number; lots: number };
  ageWarnDays: number;
  old: number;
  flagged: LotSummary[];
  watches: Watch[];
  sources: SourceState[];
  lastSynced: string | null;
  lastTried: string | null;
  stale: boolean;
  lotsConnected: boolean;
  days: number;
};
export type LotDetail = {
  known: boolean;
  genealogy: Genealogy;
  watch: Watch | null;
  watchHistory: Watch[];
  notes: Note[];
  partDispatches: { dispatch_id: string; date: string; part_no: string; pieces: number; customer_id?: string; invoice_no?: string }[];
  sources: SourceState[];
  lastSynced: string | null;
};
export type { Stage };

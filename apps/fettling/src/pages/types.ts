import type { Productivity, Reject } from "@/lib/model";

export type Rec = {
  id: string;
  record_id: string;
  date: string;
  lot_id: string;
  part_no: string;
  heat_no: string;
  typed: boolean;
  pieces_in: number;
  cleaned_pieces: number;
  rejected_pieces: number;
  in_work: number;
  rejects: Reject[];
  operations: string[];
  shot_machine: string;
  shot_cycle: string;
  operator: string;
  workstation: string;
  start_at: string | null;
  end_at: string | null;
  minutes: number | null;
  notes: string;
  by: string;
};

export type CastingLot = {
  lot_id: string;
  date: string;
  pour_id: string;
  heat_no: string;
  pattern_code: string;
  part_no: string;
  estimated_pieces: number;
  recovered_pieces: number;
  rejected_pieces: number;
  status: string;
  taken: number;
  available: number;
};
export type Queue = { connected: boolean; error: string | null; from: string; to: string; lots: CastingLot[] | null };
export type LotInfo = { connected: boolean; error: string | null; lot: CastingLot | null; taken: number; records: Rec[]; cleaned_pieces: number; rejected_pieces: number; in_work: number };
export type Options = { operations: string[]; machines: string[]; reasons: string[]; requireLotLink: boolean; recoveryConnected: boolean; today: string };
export type { Productivity };

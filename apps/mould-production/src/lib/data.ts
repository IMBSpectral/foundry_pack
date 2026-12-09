// Types and constants for the dashboard. All figures now come from the saved hourly entries (see liveDays.ts);
// there is no built-in sample data.

export type Category =
  | "Manpower"
  | "Pattern change"
  | "Box line"
  | "Power cut"
  | "Breakdown"
  | "Raw material shortage";

export const CATEGORIES: Category[] = [
  "Manpower",
  "Pattern change",
  "Box line",
  "Power cut",
  "Breakdown",
  "Raw material shortage",
];

export interface Ev {
  /** The cause chosen on the hourly entry (a Category, or any other text that was saved). */
  cat: string;
  min: number;
  reason: string;
  /** Slot (0 = 07:00) of the hourly entry this stoppage came from. */
  slot?: number;
}

export interface DayRec {
  date: string; // YYYY-MM-DD
  label: string; // "15 Oct"
  sheet: string;
  boxes: number;
  /** Running hours: entered hours minus stoppage minutes. */
  workHrs: number;
  reportedBph: number;
  patterns: string[];
  events: Ev[];
  hourly: number[]; // 24 slots, slot 0 = 07:00
  rawHourly: number[];
  note?: string;
  /** Hours that should have an entry in the selected window (lunch excluded). Defaults to 21. */
  sched?: number;
  /** Hours that do have an entry. */
  entered?: number;
  /** Slots that have an entry. */
  slots?: number[];
  /** Lunch slots that were not worked (not expected). */
  skipped?: number[];
  /** Hours with moulds made but a full-hour stoppage logged (contradictory entries). */
  conflicts?: number;
  /** Per-slot entry details (stoppage, cause, reason, pattern change). */
  slotInfo?: Record<number, { stop_min: number; cause: string; reason: string; pattern: string }>;
}

export const HOUR_LABELS = Array.from({ length: 24 }, (_, i) => {
  const h = (7 + i) % 24;
  return `${String(h).padStart(2, "0")}:00`;
});

/** Kept for the analytics helpers' default argument; the app always passes the days it wants. */
export const DAYS: DayRec[] = [];

// Historic entry (go-live data migration). While the setting allow_backdate is "1", an Admin may give an explicit
// earlier date where the app otherwise always uses today. Off by default, so normal behaviour is unchanged.

const failWith = (status: number, message: string) => Object.assign(new Error(message), { status });
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const BACKDATE_SETTING = "allow_backdate";
export const backdateOn = (settings: Record<string, string>) => settings[BACKDATE_SETTING] === "1";

export type HistoricOpts = {
  /** Today's production date. */
  today: string;
  /** settings.allow_backdate === "1" */
  allowed: boolean;
  /** The caller is an Admin. */
  isAdmin: boolean;
  /** What the date is, for messages ("Release date"). */
  label: string;
  /** The earliest date allowed: the date of the record this one depends on. */
  notBefore?: string | null;
  /** What notBefore is, for messages ("the inspection"). */
  notBeforeLabel?: string;
};

/**
 * The date to use for a record that normally takes today's date.
 * - No date given (or today's date): today, not back-dated.
 * - An earlier date: only while back-dating is on, only for an Admin, never before notBefore.
 * - A future or malformed date: refused.
 */
export function historicDate(input: unknown, o: HistoricOpts): { date: string; backdated: boolean } {
  if (input === undefined || input === null || String(input).trim() === "") return { date: o.today, backdated: false };
  const s = String(input).trim();
  const ok = DATE_RE.test(s) && !Number.isNaN(Date.parse(s + "T00:00:00Z")) && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
  if (!ok) throw failWith(400, `${o.label} must be a date written as YYYY-MM-DD.`);
  if (s > o.today) throw failWith(400, `${o.label} can't be in the future.`);
  if (s === o.today) return { date: s, backdated: false };
  if (!o.allowed) throw failWith(403, `${o.label} can only be today. Back-dating (historic entry) is off in Settings.`);
  if (!o.isAdmin) throw failWith(403, `Only an Admin can back-date the ${o.label.toLowerCase()}.`);
  if (o.notBefore && s < o.notBefore) throw failWith(400, `${o.label} can't be before ${o.notBeforeLabel ?? "the record it depends on"} (${o.notBefore}).`);
  return { date: s, backdated: true };
}

/** May this caller go past a normal back-date limit (e.g. "at most 31 days back")? */
export const canBackdate = (settings: Record<string, string>, isAdmin: boolean) => backdateOn(settings) && isAdmin;

-- Mould Production tables, written from functions/api.ts for new installs and local tests.
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS hourly_entries (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, slot INTEGER NOT NULL, moulds INTEGER NOT NULL DEFAULT 0, stop_min INTEGER NOT NULL DEFAULT 0,
  cause TEXT, reason TEXT, pattern TEXT, part_no TEXT, part_name TEXT, mould_no TEXT, pc TEXT, part_split TEXT,
  breakdown_cat TEXT, breakdown_sub TEXT, entered_by TEXT, entered_at TEXT
);
CREATE INDEX IF NOT EXISTS hourly_entries_date ON hourly_entries (date, slot);
CREATE TABLE IF NOT EXISTS alerts (id TEXT PRIMARY KEY, user_id TEXT, date TEXT NOT NULL, slot INTEGER NOT NULL, level INTEGER NOT NULL, raised_at TEXT);
CREATE TABLE IF NOT EXISTS parts (id TEXT PRIMARY KEY, user_id TEXT, customer TEXT, part_no TEXT, part_name TEXT, mould_no TEXT);
CREATE TABLE IF NOT EXISTS part_moulds (id TEXT PRIMARY KEY, user_id TEXT, part_no TEXT NOT NULL, part_name TEXT, total_moulds INTEGER NOT NULL DEFAULT 0, hours_run INTEGER NOT NULL DEFAULT 0, first_date TEXT, last_date TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS week_offs (id TEXT PRIMARY KEY, user_id TEXT, date TEXT NOT NULL, note TEXT, created_by TEXT);
-- Part pairing: pieces per mould (cavity) and pair code per part number, for parts on no approved layout in
-- Pattern & Tooling (whose layouts win when linked). One row per part number; see functions/_shared/pairing.ts.
CREATE TABLE IF NOT EXISTS part_pairs (id TEXT PRIMARY KEY, user_id TEXT, part_no TEXT NOT NULL, cavity INTEGER NOT NULL DEFAULT 1, pair_code TEXT, updated_by TEXT, updated_at TEXT);
-- Access: this app works under the signed-in user's own session, and every role, profile, setting and account row
-- is HMAC-signed (a row edited directly is ignored). So signed-in users can read and write every table; the server
-- function checks each action against the user's role.
-- policy: accounts read=authenticated write=authenticated
-- policy: profiles read=authenticated write=authenticated
-- policy: roles read=authenticated write=authenticated
-- policy: settings read=authenticated write=authenticated
-- policy: hourly_entries read=authenticated write=authenticated
-- policy: alerts read=authenticated write=authenticated
-- policy: parts read=authenticated write=authenticated
-- policy: part_moulds read=authenticated write=authenticated
-- policy: week_offs read=authenticated write=authenticated
-- policy: part_pairs read=authenticated write=authenticated

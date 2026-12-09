-- WIP & Traceability: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- This app owns no master records: it keeps a copy of what it reads from the other apps, plus people's notes.
-- One row per source (pours, lots, fettling, batches, inspections, jobs, fg, dispatches): the last good read
-- as JSON, when it was read, and the last error.
CREATE TABLE IF NOT EXISTS source_cache (
  id TEXT PRIMARY KEY, user_id TEXT,
  source TEXT NOT NULL, connected INTEGER NOT NULL DEFAULT 0,
  data TEXT, count INTEGER NOT NULL DEFAULT 0, from_date TEXT, to_date TEXT,
  synced_at TEXT, tried_at TEXT, error TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS source_cache_source ON source_cache (source);
-- Lots "on watch": local only, never blocks another app.
CREATE TABLE IF NOT EXISTS watches (
  id TEXT PRIMARY KEY, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, note TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL,
  cleared_at TEXT, cleared_by TEXT, clear_note TEXT
);
CREATE INDEX IF NOT EXISTS watches_lot ON watches (lot_key);
CREATE INDEX IF NOT EXISTS watches_active ON watches (active);
-- Notes people write on a lot.
CREATE TABLE IF NOT EXISTS lot_notes (
  id TEXT PRIMARY KEY, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, note TEXT NOT NULL,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS lot_notes_lot ON lot_notes (lot_key);

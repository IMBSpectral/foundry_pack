-- Pattern & Tooling Management: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
CREATE TABLE IF NOT EXISTS patterns (
  id TEXT PRIMARY KEY, user_id TEXT,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL,
  description TEXT, pattern_type TEXT, material TEXT, flask_size TEXT, layout TEXT, gating TEXT,
  life_limit INTEGER, warn_pct INTEGER DEFAULT 80,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '', approved_at TEXT,
  condition TEXT NOT NULL DEFAULT 'available', location TEXT, owner TEXT DEFAULT 'own', owner_customer TEXT,
  cycles INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS patterns_key ON patterns (pattern_key);
CREATE TABLE IF NOT EXISTS pattern_revisions (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
CREATE INDEX IF NOT EXISTS pattern_revisions_ekey ON pattern_revisions (ekey, status);
CREATE TABLE IF NOT EXISTS pattern_events (
  id TEXT PRIMARY KEY, user_id TEXT,
  pattern_key TEXT NOT NULL, pattern_code TEXT NOT NULL,
  kind TEXT NOT NULL, note TEXT, cycles INTEGER, location TEXT, condition TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pattern_events_key ON pattern_events (pattern_key, at);
-- Local copy of approved parts from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);

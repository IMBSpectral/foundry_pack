-- Pouring & Heat Allocation: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- A heat is identified by its number on its production date (heat_key = "YYYY-MM-DD|HEATNO").
CREATE TABLE IF NOT EXISTS heats (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  furnace TEXT, grade TEXT, tapped_kg INTEGER, from_melting INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', close_note TEXT, closed_at TEXT, closed_by TEXT, recon TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS heats_key ON heats (heat_key);
CREATE INDEX IF NOT EXISTS heats_date ON heats (date);
-- Pouring schedule: moulds planned for pouring on a production date, per pattern.
CREATE TABLE IF NOT EXISTS pour_schedule (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds_planned INTEGER NOT NULL, note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS pour_schedule_date ON pour_schedule (date);
-- Heat and mould allocation: moulds of a pattern assigned to a heat.
CREATE TABLE IF NOT EXISTS allocations (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds INTEGER NOT NULL, note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT
);
CREATE INDEX IF NOT EXISTS allocations_heat ON allocations (heat_key);
CREATE INDEX IF NOT EXISTS allocations_date ON allocations (date);
-- Pour records: one line per heat and pattern pour. layout is the snapshot of parts × cavities when saved.
CREATE TABLE IF NOT EXISTS pours (
  id TEXT PRIMARY KEY, user_id TEXT,
  pour_id TEXT NOT NULL, heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, furnace TEXT,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT NOT NULL, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds_poured INTEGER NOT NULL, moulds_scrapped INTEGER NOT NULL DEFAULT 0,
  temp_c INTEGER, ladle TEXT, operator TEXT, start_at TEXT, end_at TEXT, metal_kg INTEGER, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS pours_pour_id ON pours (pour_id);
CREATE INDEX IF NOT EXISTS pours_heat ON pours (heat_key);
CREATE INDEX IF NOT EXISTS pours_date ON pours (date);
-- Pouring exceptions: spillage, interrupted or short pours…, with the moulds affected.
CREATE TABLE IF NOT EXISTS pour_exceptions (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, pour_id TEXT,
  reason TEXT NOT NULL, note TEXT, moulds_affected INTEGER NOT NULL DEFAULT 0,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS pour_exceptions_heat ON pour_exceptions (heat_key);
CREATE INDEX IF NOT EXISTS pour_exceptions_date ON pour_exceptions (date);
-- Local copy of approved layouts from Pattern & Tooling (kit masters.ts).
CREATE TABLE IF NOT EXISTS pattern_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS pattern_refs_key ON pattern_refs (ref_key);

-- Metallurgy & Lab: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- A heat is identified by its number on its production date (heat_key = "YYYY-MM-DD|HEATNO").
-- status: pending | approved | held | rejected.
CREATE TABLE IF NOT EXISTS heats (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  furnace TEXT, grade TEXT, from_melting INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending', reason TEXT, decided_by TEXT, decided_by_uid TEXT, decided_at TEXT,
  held_by TEXT, held_by_uid TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS heats_key ON heats (heat_key);
CREATE INDEX IF NOT EXISTS heats_date ON heats (date);
-- Samples (LT-YYYYMMDD-###): spectro chemistry in % per element, temperature, carbon equivalent, nodularity.
CREATE TABLE IF NOT EXISTS tests (
  id TEXT PRIMARY KEY, user_id TEXT,
  test_id TEXT NOT NULL, heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  sample_type TEXT NOT NULL, chemistry TEXT NOT NULL, ce REAL, temp_c INTEGER, nodularity_pct REAL, microstructure TEXT,
  equipment TEXT, cal_overdue INTEGER NOT NULL DEFAULT 0, tested_at TEXT, operator TEXT, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS tests_test_id ON tests (test_id);
CREATE INDEX IF NOT EXISTS tests_heat ON tests (heat_key);
CREATE INDEX IF NOT EXISTS tests_date ON tests (date);
-- Chemistry corrections: alloy additions made after a sample, logged against that sample.
CREATE TABLE IF NOT EXISTS corrections (
  id TEXT PRIMARY KEY, user_id TEXT,
  test_id TEXT NOT NULL, heat_key TEXT NOT NULL, date TEXT NOT NULL,
  material TEXT NOT NULL, qty_kg REAL NOT NULL, note TEXT, by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS corrections_heat ON corrections (heat_key);
-- Mechanical tests per heat (test bar): tensile, yield, elongation, hardness.
CREATE TABLE IF NOT EXISTS mech_tests (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, test_ref TEXT,
  tensile_mpa REAL, yield_mpa REAL, elongation_pct REAL, hardness REAL, hardness_unit TEXT, notes TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS mech_tests_heat ON mech_tests (heat_key);
CREATE INDEX IF NOT EXISTS mech_tests_date ON mech_tests (date);
-- Every decision on a heat (approve, hold, reject, release, change), with the reason.
CREATE TABLE IF NOT EXISTS decisions (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  from_status TEXT NOT NULL, to_status TEXT NOT NULL, reason TEXT, out_of_spec INTEGER NOT NULL DEFAULT 0,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS decisions_heat ON decisions (heat_key);
-- Test equipment (spectrometers, thermocouples, hardness testers…) and its calibration.
CREATE TABLE IF NOT EXISTS equipment (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT, kind TEXT, last_cal TEXT, cal_due TEXT,
  status TEXT NOT NULL DEFAULT 'in_use', notes TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS equipment_key ON equipment (code_key);
-- Local copy of material grades from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS material_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS material_refs_key ON material_refs (ref_key);

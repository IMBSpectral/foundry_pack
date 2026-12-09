-- Quality & NDT: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Inspection lots: one casting lot inspected at one stage. defects and ndt are JSON lists.
-- status: open (recorded) → released (disposition approved). Only released lots count toward accepted pieces.
-- source_pieces / source_from: the pieces the lot had for this stage when recorded (null for a typed lot).
CREATE TABLE IF NOT EXISTS inspections (
  id TEXT PRIMARY KEY, user_id TEXT,
  inspection_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT, part_key TEXT, stage TEXT NOT NULL,
  pieces_inspected INTEGER NOT NULL, accepted INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0, rework INTEGER NOT NULL DEFAULT 0,
  disposition TEXT NOT NULL, inspector TEXT, defects TEXT, ndt TEXT, notes TEXT,
  from_link INTEGER NOT NULL DEFAULT 0, source_pieces INTEGER, source_from TEXT,
  status TEXT NOT NULL DEFAULT 'open', released_by TEXT, released_by_uid TEXT, released_at TEXT, released_date TEXT, release_note TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT, updated_by_uid TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS inspections_inspection_id ON inspections (inspection_id);
CREATE INDEX IF NOT EXISTS inspections_date ON inspections (date);
CREATE INDEX IF NOT EXISTS inspections_lot ON inspections (lot_key);
CREATE INDEX IF NOT EXISTS inspections_status ON inspections (status);
CREATE INDEX IF NOT EXISTS inspections_released_date ON inspections (released_date);
-- Local copy of approved parts (with their routes) from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);

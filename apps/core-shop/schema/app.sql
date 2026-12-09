-- Core Shop: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Core box master: the parts a box makes cores for (with cores per casting), cores per shot, weight, process and life.
CREATE TABLE IF NOT EXISTS core_boxes (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, description TEXT, rev TEXT,
  parts TEXT NOT NULL, cores_per_box INTEGER NOT NULL, core_weight_kg REAL, process TEXT NOT NULL,
  box_life INTEGER, shots_before INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS core_boxes_key ON core_boxes (code_key);
-- Core batches (CB-YYYYMMDD-###): cores made, passed and rejected (with reasons) on a production date.
CREATE TABLE IF NOT EXISTS core_batches (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL, shift TEXT,
  core_box TEXT NOT NULL, box_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  made INTEGER NOT NULL, ok INTEGER NOT NULL, rejected INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  sand_ref TEXT, operator TEXT, machine TEXT, curing_min INTEGER, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS core_batches_batch_id ON core_batches (batch_id);
CREATE INDEX IF NOT EXISTS core_batches_date ON core_batches (date);
CREATE INDEX IF NOT EXISTS core_batches_box ON core_batches (box_key);
-- Stock movements: ok cores issued to moulding (with the mould / pattern reference) or scrapped from stock.
CREATE TABLE IF NOT EXISTS core_moves (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'issue',
  core_box TEXT NOT NULL, box_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, mould_ref TEXT, pattern_code TEXT, note TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS core_moves_date ON core_moves (date);
-- Typed plan lines for core readiness, used when Production Planning isn't connected.
CREATE TABLE IF NOT EXISTS typed_plan (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, pattern_code TEXT,
  moulds INTEGER NOT NULL, pieces_per_mould INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_at TEXT, created_by TEXT
);
CREATE INDEX IF NOT EXISTS typed_plan_date ON typed_plan (date);
-- Local copies of parts (Product & Engineering) and layouts (Pattern & Tooling), kit masters.ts.
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);
CREATE TABLE IF NOT EXISTS pattern_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS pattern_refs_key ON pattern_refs (ref_key);

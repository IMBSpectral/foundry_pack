-- Heat Treatment: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Treatment batches: one furnace load on one cycle. The cycle's set values are copied onto the batch when it
-- is loaded, so later recipe changes don't rewrite history. status: loaded → done | failed.
CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL, furnace TEXT NOT NULL,
  cycle TEXT NOT NULL, process TEXT NOT NULL, set_temp_c INTEGER, soak_min INTEGER, cooling TEXT,
  status TEXT NOT NULL DEFAULT 'loaded',
  actual_temp_c INTEGER, actual_soak_min INTEGER, cooling_actual TEXT, start_at TEXT, end_at TEXT, operator TEXT,
  notes TEXT, result_note TEXT, done_date TEXT, completed_at TEXT, completed_by TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS batches_batch_id ON batches (batch_id);
CREATE INDEX IF NOT EXISTS batches_date ON batches (date);
CREATE INDEX IF NOT EXISTS batches_status ON batches (status);
CREATE INDEX IF NOT EXISTS batches_done_date ON batches (done_date);
-- The casting lots loaded into a batch. lot_key / part_key are the upper-cased IDs. source_pieces is what the
-- lot had for treatment when it was loaded (cleaned or recovered pieces); from_link = 0 for a typed lot.
CREATE TABLE IF NOT EXISTS batch_lots (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT, part_key TEXT,
  pieces INTEGER NOT NULL, weight_kg INTEGER,
  from_link INTEGER NOT NULL DEFAULT 0, source_pieces INTEGER, source_stage TEXT
);
CREATE INDEX IF NOT EXISTS batch_lots_batch ON batch_lots (batch_id);
CREATE INDEX IF NOT EXISTS batch_lots_lot ON batch_lots (lot_key);
-- Local copy of approved parts (with their routes) from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);

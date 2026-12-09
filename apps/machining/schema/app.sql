-- Machining & Outsourcing: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- A machining job works on pieces of one casting lot, in-house or at an outside vendor.
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY, user_id TEXT,
  job_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, heat_no TEXT,
  from_lot INTEGER NOT NULL DEFAULT 0, basis TEXT, checked INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL, machine TEXT, operation TEXT, operator TEXT,
  vendor TEXT, challan_no TEXT, sent_date TEXT, expected_date TEXT, received_date TEXT,
  pieces_in INTEGER NOT NULL, pieces_received INTEGER, machined_ok INTEGER, rejected INTEGER, reject_reason TEXT,
  rate REAL, done_date TEXT, status TEXT NOT NULL DEFAULT 'open', notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS jobs_job_id ON jobs (job_id);
CREATE INDEX IF NOT EXISTS jobs_date ON jobs (date);
CREATE INDEX IF NOT EXISTS jobs_lot ON jobs (lot_key);
CREATE INDEX IF NOT EXISTS jobs_status ON jobs (status);
CREATE INDEX IF NOT EXISTS jobs_done_date ON jobs (done_date);
-- Local copy of approved parts and their routes from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);

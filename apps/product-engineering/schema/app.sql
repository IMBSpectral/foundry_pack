-- Product & Engineering Master: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Every table has user_id (owned by the module's system account, policy "owner").
CREATE TABLE IF NOT EXISTS parts (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  description TEXT, category TEXT, material_code TEXT,
  net_wt REAL, gross_wt REAL, target_wt REAL,
  route TEXT, quality TEXT, spec_notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft', prev_status TEXT, rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '',
  approved_at TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS parts_key ON parts (part_key);
CREATE TABLE IF NOT EXISTS part_revisions (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL, rev TEXT NOT NULL,
  status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT,
  decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT
);
CREATE INDEX IF NOT EXISTS part_revisions_key ON part_revisions (part_key, status);
CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, family TEXT NOT NULL, standard TEXT, description TEXT,
  chemistry TEXT, mechanical TEXT, active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT, updated_by TEXT
);
CREATE TABLE IF NOT EXISTS drawings (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL,
  drawing_no TEXT NOT NULL, rev TEXT NOT NULL, title TEXT, url TEXT,
  status TEXT NOT NULL DEFAULT 'current', added_by TEXT, added_at TEXT
);
CREATE INDEX IF NOT EXISTS drawings_key ON drawings (part_key);
CREATE TABLE IF NOT EXISTS customer_parts (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL,
  customer_code TEXT NOT NULL, customer_name TEXT, customer_part_no TEXT NOT NULL,
  customer_drawing_no TEXT, notes TEXT
);
CREATE INDEX IF NOT EXISTS customer_parts_key ON customer_parts (part_key);

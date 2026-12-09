-- Production Planning: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Customer demand and pending requirements (manual entry or CSV import).
CREATE TABLE IF NOT EXISTS demand (
  id TEXT PRIMARY KEY, user_id TEXT,
  customer TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, due_date TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'open', order_id TEXT, source TEXT DEFAULT 'manual',
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
CREATE INDEX IF NOT EXISTS demand_status ON demand (status, due_date);
-- Production orders (Production Order ID PO-YYYY-####).
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  order_id TEXT NOT NULL, order_key TEXT NOT NULL, year INTEGER, seq INTEGER,
  customer TEXT, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, due_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal', sort_order INTEGER NOT NULL DEFAULT 0,
  pattern_code TEXT, cavities INTEGER,
  demand_id TEXT, status TEXT NOT NULL DEFAULT 'open', note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, closed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_key ON orders (order_key);
CREATE INDEX IF NOT EXISTS orders_status ON orders (status, due_date);
-- Weekly plans (Plan ID PL-<Monday>), under change control (kit revisions.ts).
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY, user_id TEXT,
  plan_id TEXT NOT NULL, plan_key TEXT NOT NULL, week_start TEXT NOT NULL,
  lines TEXT, remarks TEXT,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '', approved_at TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS plans_key ON plans (plan_key);
CREATE INDEX IF NOT EXISTS plans_week ON plans (week_start);
CREATE TABLE IF NOT EXISTS plan_revisions (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
CREATE INDEX IF NOT EXISTS plan_revisions_ekey ON plan_revisions (ekey, status);
-- Local copies of approved parts (Product & Engineering) and approved layouts (Pattern & Tooling) (kit masters.ts).
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);
CREATE TABLE IF NOT EXISTS pattern_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS pattern_refs_key ON pattern_refs (ref_key);

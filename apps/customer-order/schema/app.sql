-- Customer & Order: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Customer master. customer_id is CU-####; code is the short code people type (unique).
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY, user_id TEXT,
  customer_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, tax_id TEXT,
  billing_address TEXT, shipping_address TEXT, contacts TEXT, payment_terms TEXT,
  status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS customers_customer_id ON customers (customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS customers_code ON customers (code);
-- Sales orders (SO-YYYY-####). Lines are JSON. The fields are the approved values once approved; an
-- amendment waits as a draft revision in order_revisions (kit change control) until approved.
-- status: draft | approved | closed | cancelled.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  order_id TEXT NOT NULL, order_key TEXT NOT NULL, order_date TEXT NOT NULL,
  customer_id TEXT NOT NULL, customer_name TEXT, po_no TEXT, po_date TEXT, notes TEXT, lines TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT, pending_rev TEXT, approved_at TEXT,
  close_note TEXT, closed_at TEXT, closed_by TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS orders_order_id ON orders (order_id);
CREATE INDEX IF NOT EXISTS orders_order_key ON orders (order_key);
CREATE INDEX IF NOT EXISTS orders_customer ON orders (customer_id);
CREATE INDEX IF NOT EXISTS orders_status ON orders (status);
-- Amendment history (kit revisions.ts REV_TABLE_SQL).
CREATE TABLE IF NOT EXISTS order_revisions (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
CREATE INDEX IF NOT EXISTS order_revisions_ekey ON order_revisions (ekey, status);
-- Delivery schedule of an order line: entries = [{date, qty}], total ≤ the line's pieces.
CREATE TABLE IF NOT EXISTS order_schedules (
  id TEXT PRIMARY KEY, user_id TEXT,
  order_key TEXT NOT NULL, order_id TEXT NOT NULL, line INTEGER NOT NULL, entries TEXT NOT NULL,
  updated_at TEXT, updated_by TEXT
);
CREATE INDEX IF NOT EXISTS order_schedules_order ON order_schedules (order_key);
-- Pieces dispatched per order and part, copied from Finished Goods & Dispatch (read "dispatches").
-- ref_key = "ORDER|PART"; the "__meta__" row keeps when it was last fetched and any error.
CREATE TABLE IF NOT EXISTS order_dispatched (
  id TEXT PRIMARY KEY, user_id TEXT,
  ref_key TEXT NOT NULL, order_id TEXT, part_no TEXT, pieces INTEGER NOT NULL DEFAULT 0, data TEXT, synced_at TEXT
);
CREATE INDEX IF NOT EXISTS order_dispatched_key ON order_dispatched (ref_key);
-- Local copy of approved parts from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS part_refs_key ON part_refs (ref_key);

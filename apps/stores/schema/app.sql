-- Raw Material & Stores: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Every row belongs to the module's system account; all access goes through functions/api.ts.

-- Supplier master. materials = JSON list of material codes the supplier supplies.
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0, materials TEXT,
  contact TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS suppliers_code ON suppliers (code_key);

-- Material master. grade_code optionally links a grade from Product & Engineering ("materials").
CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, description TEXT NOT NULL, uom TEXT NOT NULL, category TEXT NOT NULL,
  reorder_level REAL NOT NULL DEFAULT 0, grade_code TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS materials_code ON materials (code_key);

-- Purchase requests (PRQ-YYYY-####): internal material requirements.
CREATE TABLE IF NOT EXISTS purchase_requests (
  id TEXT PRIMARY KEY, user_id TEXT,
  pr_id TEXT NOT NULL, date TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL, qty REAL NOT NULL,
  needed_by TEXT, department TEXT, reason TEXT, status TEXT NOT NULL DEFAULT 'open', po_id TEXT,
  raised_by TEXT, raised_by_name TEXT, decided_by TEXT, decided_at TEXT, decision_note TEXT,
  created_at TEXT, updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_requests_id ON purchase_requests (pr_id);
CREATE INDEX IF NOT EXISTS purchase_requests_status ON purchase_requests (status);

-- Purchase orders (PUR-YYYY-####). lines = JSON [{line, material_code, qty, rate, pr_id}].
CREATE TABLE IF NOT EXISTS purchase_orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  po_id TEXT NOT NULL, date TEXT NOT NULL, supplier_code TEXT NOT NULL, supplier_key TEXT NOT NULL, supplier_name TEXT,
  expected_date TEXT, lines TEXT NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'draft',
  raised_by TEXT, raised_by_name TEXT, approved_by TEXT, approved_by_name TEXT, approved_at TEXT, status_note TEXT,
  created_at TEXT, updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS purchase_orders_id ON purchase_orders (po_id);
CREATE INDEX IF NOT EXISTS purchase_orders_status ON purchase_orders (status);

-- Goods receipts (GRN-YYYY-####) against a purchase order.
CREATE TABLE IF NOT EXISTS grns (
  id TEXT PRIMARY KEY, user_id TEXT,
  grn_id TEXT NOT NULL, date TEXT NOT NULL, po_id TEXT NOT NULL, supplier_code TEXT NOT NULL, supplier_name TEXT,
  vehicle TEXT, challan_no TEXT, invoice_no TEXT, notes TEXT,
  received_by TEXT, received_by_name TEXT, created_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS grns_id ON grns (grn_id);
CREATE INDEX IF NOT EXISTS grns_date ON grns (date);
CREATE INDEX IF NOT EXISTS grns_po ON grns (po_id);

-- Material batches: one per receipt line (<GRN>-<line>), with the supplier lot and the incoming inspection.
CREATE TABLE IF NOT EXISTS batches (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, grn_id TEXT NOT NULL, date TEXT NOT NULL, po_id TEXT, supplier_code TEXT, supplier_lot TEXT,
  material_code TEXT NOT NULL, material_key TEXT NOT NULL, uom TEXT, received_qty REAL NOT NULL,
  inspection TEXT NOT NULL DEFAULT 'pending', accepted_qty REAL, rejected_qty REAL, inspection_note TEXT, cert_ref TEXT,
  inspected_by TEXT, inspected_at TEXT, created_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS batches_id ON batches (batch_id);
CREATE INDEX IF NOT EXISTS batches_material ON batches (material_key);
CREATE INDEX IF NOT EXISTS batches_grn ON batches (grn_id);
CREATE INDEX IF NOT EXISTS batches_inspection ON batches (inspection);

-- Material issues (IS-YYYY-####) to departments. draws = JSON [{batch_id, qty}].
CREATE TABLE IF NOT EXISTS issues (
  id TEXT PRIMARY KEY, user_id TEXT,
  issue_id TEXT NOT NULL, date TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL, qty REAL NOT NULL, uom TEXT,
  issued_to TEXT NOT NULL, ref TEXT, notes TEXT, draws TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'issued',
  issued_by TEXT, issued_by_name TEXT, cancelled_by TEXT, cancelled_at TEXT, cancel_note TEXT, created_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS issues_id ON issues (issue_id);
CREATE INDEX IF NOT EXISTS issues_date ON issues (date);
CREATE INDEX IF NOT EXISTS issues_material ON issues (material_key);

-- The stock ledger: every movement in or out of a batch. On hand = sum of qty. Never edited, only added to.
-- kind: receipt (accepted after inspection) | issue | issue_cancel | adjust (physical count).
CREATE TABLE IF NOT EXISTS stock_moves (
  id TEXT PRIMARY KEY, user_id TEXT,
  at TEXT NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL,
  batch_id TEXT NOT NULL, qty REAL NOT NULL, ref TEXT, note TEXT, by_uid TEXT, by_name TEXT
);
CREATE INDEX IF NOT EXISTS stock_moves_material ON stock_moves (material_key);
CREATE INDEX IF NOT EXISTS stock_moves_batch ON stock_moves (batch_id);
CREATE INDEX IF NOT EXISTS stock_moves_date ON stock_moves (date);

-- Local copy of grades from Product & Engineering (kit masters.ts).
CREATE TABLE IF NOT EXISTS grade_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS grade_refs_key ON grade_refs (ref_key);

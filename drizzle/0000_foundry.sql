CREATE TABLE m01_customers (
  id TEXT PRIMARY KEY, user_id TEXT,
  customer_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, tax_id TEXT,
  billing_address TEXT, shipping_address TEXT, contacts TEXT, payment_terms TEXT,
  status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m01_orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  order_id TEXT NOT NULL, order_key TEXT NOT NULL, order_date TEXT NOT NULL,
  customer_id TEXT NOT NULL, customer_name TEXT, po_no TEXT, po_date TEXT, notes TEXT, lines TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT, pending_rev TEXT, approved_at TEXT,
  close_note TEXT, closed_at TEXT, closed_by TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m01_order_revisions (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
--> statement-breakpoint
CREATE TABLE m01_order_schedules (
  id TEXT PRIMARY KEY, user_id TEXT,
  order_key TEXT NOT NULL, order_id TEXT NOT NULL, line INTEGER NOT NULL, entries TEXT NOT NULL,
  updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m01_order_dispatched (
  id TEXT PRIMARY KEY, user_id TEXT,
  ref_key TEXT NOT NULL, order_id TEXT, part_no TEXT, pieces INTEGER NOT NULL DEFAULT 0, data TEXT, synced_at TEXT
);
--> statement-breakpoint
CREATE TABLE m01_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m01_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m01_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m01_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m01_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m01_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m01_customers_customer_id ON m01_customers (customer_id);
--> statement-breakpoint
CREATE UNIQUE INDEX m01_customers_code ON m01_customers (code);
--> statement-breakpoint
CREATE UNIQUE INDEX m01_orders_order_id ON m01_orders (order_id);
--> statement-breakpoint
CREATE INDEX m01_orders_order_key ON m01_orders (order_key);
--> statement-breakpoint
CREATE INDEX m01_orders_customer ON m01_orders (customer_id);
--> statement-breakpoint
CREATE INDEX m01_orders_status ON m01_orders (status);
--> statement-breakpoint
CREATE INDEX m01_order_revisions_ekey ON m01_order_revisions (ekey, status);
--> statement-breakpoint
CREATE INDEX m01_order_schedules_order ON m01_order_schedules (order_key);
--> statement-breakpoint
CREATE INDEX m01_order_dispatched_key ON m01_order_dispatched (ref_key);
--> statement-breakpoint
CREATE INDEX m01_part_refs_key ON m01_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m01_accounts_ek ON m01_accounts (ek);
--> statement-breakpoint
CREATE INDEX m01_audit_log_at ON m01_audit_log (at);
--> statement-breakpoint
CREATE TABLE m02_parts (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  description TEXT, category TEXT, material_code TEXT,
  net_wt REAL, gross_wt REAL, target_wt REAL,
  route TEXT, quality TEXT, spec_notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft', prev_status TEXT, rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '',
  approved_at TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m02_part_revisions (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL, rev TEXT NOT NULL,
  status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT,
  decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT
);
--> statement-breakpoint
CREATE TABLE m02_materials (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, family TEXT NOT NULL, standard TEXT, description TEXT,
  chemistry TEXT, mechanical TEXT, active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m02_drawings (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL,
  drawing_no TEXT NOT NULL, rev TEXT NOT NULL, title TEXT, url TEXT,
  status TEXT NOT NULL DEFAULT 'current', added_by TEXT, added_at TEXT
);
--> statement-breakpoint
CREATE TABLE m02_customer_parts (
  id TEXT PRIMARY KEY, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL,
  customer_code TEXT NOT NULL, customer_name TEXT, customer_part_no TEXT NOT NULL,
  customer_drawing_no TEXT, notes TEXT
);
--> statement-breakpoint
CREATE TABLE m02_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m02_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m02_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m02_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m02_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m02_parts_key ON m02_parts (part_key);
--> statement-breakpoint
CREATE INDEX m02_part_revisions_key ON m02_part_revisions (part_key, status);
--> statement-breakpoint
CREATE INDEX m02_drawings_key ON m02_drawings (part_key);
--> statement-breakpoint
CREATE INDEX m02_customer_parts_key ON m02_customer_parts (part_key);
--> statement-breakpoint
CREATE INDEX m02_accounts_ek ON m02_accounts (ek);
--> statement-breakpoint
CREATE INDEX m02_audit_log_at ON m02_audit_log (at);
--> statement-breakpoint
CREATE TABLE m03_patterns (
  id TEXT PRIMARY KEY, user_id TEXT,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL,
  description TEXT, pattern_type TEXT, material TEXT, flask_size TEXT, layout TEXT, gating TEXT,
  life_limit INTEGER, warn_pct INTEGER DEFAULT 80,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '', approved_at TEXT,
  condition TEXT NOT NULL DEFAULT 'available', location TEXT, owner TEXT DEFAULT 'own', owner_customer TEXT,
  cycles INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m03_pattern_revisions (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
--> statement-breakpoint
CREATE TABLE m03_pattern_events (
  id TEXT PRIMARY KEY, user_id TEXT,
  pattern_key TEXT NOT NULL, pattern_code TEXT NOT NULL,
  kind TEXT NOT NULL, note TEXT, cycles INTEGER, location TEXT, condition TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m03_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m03_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m03_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m03_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m03_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m03_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m03_patterns_key ON m03_patterns (pattern_key);
--> statement-breakpoint
CREATE INDEX m03_pattern_revisions_ekey ON m03_pattern_revisions (ekey, status);
--> statement-breakpoint
CREATE INDEX m03_pattern_events_key ON m03_pattern_events (pattern_key, at);
--> statement-breakpoint
CREATE INDEX m03_part_refs_key ON m03_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m03_accounts_ek ON m03_accounts (ek);
--> statement-breakpoint
CREATE INDEX m03_audit_log_at ON m03_audit_log (at);
--> statement-breakpoint
CREATE TABLE m04_demand (
  id TEXT PRIMARY KEY, user_id TEXT,
  customer TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, due_date TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'open', order_id TEXT, source TEXT DEFAULT 'manual',
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m04_orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  order_id TEXT NOT NULL, order_key TEXT NOT NULL, year INTEGER, seq INTEGER,
  customer TEXT, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, due_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal', sort_order INTEGER NOT NULL DEFAULT 0,
  pattern_code TEXT, cavities INTEGER,
  demand_id TEXT, status TEXT NOT NULL DEFAULT 'open', note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, closed_at TEXT
);
--> statement-breakpoint
CREATE TABLE m04_plans (
  id TEXT PRIMARY KEY, user_id TEXT,
  plan_id TEXT NOT NULL, plan_key TEXT NOT NULL, week_start TEXT NOT NULL,
  lines TEXT, remarks TEXT,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '', approved_at TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m04_plan_revisions (id TEXT PRIMARY KEY, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT);
--> statement-breakpoint
CREATE TABLE m04_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m04_pattern_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m04_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m04_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m04_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m04_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m04_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX m04_demand_status ON m04_demand (status, due_date);
--> statement-breakpoint
CREATE UNIQUE INDEX m04_orders_key ON m04_orders (order_key);
--> statement-breakpoint
CREATE INDEX m04_orders_status ON m04_orders (status, due_date);
--> statement-breakpoint
CREATE UNIQUE INDEX m04_plans_key ON m04_plans (plan_key);
--> statement-breakpoint
CREATE INDEX m04_plans_week ON m04_plans (week_start);
--> statement-breakpoint
CREATE INDEX m04_plan_revisions_ekey ON m04_plan_revisions (ekey, status);
--> statement-breakpoint
CREATE INDEX m04_part_refs_key ON m04_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m04_pattern_refs_key ON m04_pattern_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m04_accounts_ek ON m04_accounts (ek);
--> statement-breakpoint
CREATE INDEX m04_audit_log_at ON m04_audit_log (at);
--> statement-breakpoint
CREATE TABLE m05_suppliers (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0, materials TEXT,
  contact TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m05_materials (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, description TEXT NOT NULL, uom TEXT NOT NULL, category TEXT NOT NULL,
  reorder_level REAL NOT NULL DEFAULT 0, grade_code TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m05_purchase_requests (
  id TEXT PRIMARY KEY, user_id TEXT,
  pr_id TEXT NOT NULL, date TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL, qty REAL NOT NULL,
  needed_by TEXT, department TEXT, reason TEXT, status TEXT NOT NULL DEFAULT 'open', po_id TEXT,
  raised_by TEXT, raised_by_name TEXT, decided_by TEXT, decided_at TEXT, decision_note TEXT,
  created_at TEXT, updated_at TEXT
);
--> statement-breakpoint
CREATE TABLE m05_purchase_orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  po_id TEXT NOT NULL, date TEXT NOT NULL, supplier_code TEXT NOT NULL, supplier_key TEXT NOT NULL, supplier_name TEXT,
  expected_date TEXT, lines TEXT NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'draft',
  raised_by TEXT, raised_by_name TEXT, approved_by TEXT, approved_by_name TEXT, approved_at TEXT, status_note TEXT,
  created_at TEXT, updated_at TEXT
);
--> statement-breakpoint
CREATE TABLE m05_grns (
  id TEXT PRIMARY KEY, user_id TEXT,
  grn_id TEXT NOT NULL, date TEXT NOT NULL, po_id TEXT NOT NULL, supplier_code TEXT NOT NULL, supplier_name TEXT,
  vehicle TEXT, challan_no TEXT, invoice_no TEXT, notes TEXT,
  received_by TEXT, received_by_name TEXT, created_at TEXT
);
--> statement-breakpoint
CREATE TABLE m05_batches (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, grn_id TEXT NOT NULL, date TEXT NOT NULL, po_id TEXT, supplier_code TEXT, supplier_lot TEXT,
  material_code TEXT NOT NULL, material_key TEXT NOT NULL, uom TEXT, received_qty REAL NOT NULL,
  inspection TEXT NOT NULL DEFAULT 'pending', accepted_qty REAL, rejected_qty REAL, inspection_note TEXT, cert_ref TEXT,
  inspected_by TEXT, inspected_at TEXT, created_at TEXT
);
--> statement-breakpoint
CREATE TABLE m05_issues (
  id TEXT PRIMARY KEY, user_id TEXT,
  issue_id TEXT NOT NULL, date TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL, qty REAL NOT NULL, uom TEXT,
  issued_to TEXT NOT NULL, ref TEXT, notes TEXT, draws TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'issued',
  issued_by TEXT, issued_by_name TEXT, cancelled_by TEXT, cancelled_at TEXT, cancel_note TEXT, created_at TEXT
);
--> statement-breakpoint
CREATE TABLE m05_stock_moves (
  id TEXT PRIMARY KEY, user_id TEXT,
  at TEXT NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL,
  batch_id TEXT NOT NULL, qty REAL NOT NULL, ref TEXT, note TEXT, by_uid TEXT, by_name TEXT
);
--> statement-breakpoint
CREATE TABLE m05_grade_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m05_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m05_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m05_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m05_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m05_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_suppliers_code ON m05_suppliers (code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_materials_code ON m05_materials (code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_purchase_requests_id ON m05_purchase_requests (pr_id);
--> statement-breakpoint
CREATE INDEX m05_purchase_requests_status ON m05_purchase_requests (status);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_purchase_orders_id ON m05_purchase_orders (po_id);
--> statement-breakpoint
CREATE INDEX m05_purchase_orders_status ON m05_purchase_orders (status);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_grns_id ON m05_grns (grn_id);
--> statement-breakpoint
CREATE INDEX m05_grns_date ON m05_grns (date);
--> statement-breakpoint
CREATE INDEX m05_grns_po ON m05_grns (po_id);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_batches_id ON m05_batches (batch_id);
--> statement-breakpoint
CREATE INDEX m05_batches_material ON m05_batches (material_key);
--> statement-breakpoint
CREATE INDEX m05_batches_grn ON m05_batches (grn_id);
--> statement-breakpoint
CREATE INDEX m05_batches_inspection ON m05_batches (inspection);
--> statement-breakpoint
CREATE UNIQUE INDEX m05_issues_id ON m05_issues (issue_id);
--> statement-breakpoint
CREATE INDEX m05_issues_date ON m05_issues (date);
--> statement-breakpoint
CREATE INDEX m05_issues_material ON m05_issues (material_key);
--> statement-breakpoint
CREATE INDEX m05_stock_moves_material ON m05_stock_moves (material_key);
--> statement-breakpoint
CREATE INDEX m05_stock_moves_batch ON m05_stock_moves (batch_id);
--> statement-breakpoint
CREATE INDEX m05_stock_moves_date ON m05_stock_moves (date);
--> statement-breakpoint
CREATE INDEX m05_grade_refs_key ON m05_grade_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m05_accounts_ek ON m05_accounts (ek);
--> statement-breakpoint
CREATE INDEX m05_audit_log_at ON m05_audit_log (at);
--> statement-breakpoint
CREATE TABLE m06_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m06_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m06_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m06_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m06_hourly_entries (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, slot INTEGER NOT NULL, moulds INTEGER NOT NULL DEFAULT 0, stop_min INTEGER NOT NULL DEFAULT 0,
  cause TEXT, reason TEXT, pattern TEXT, part_no TEXT, part_name TEXT, mould_no TEXT, pc TEXT, part_split TEXT,
  breakdown_cat TEXT, breakdown_sub TEXT, entered_by TEXT, entered_at TEXT
);
--> statement-breakpoint
CREATE TABLE m06_alerts (id TEXT PRIMARY KEY, user_id TEXT, date TEXT NOT NULL, slot INTEGER NOT NULL, level INTEGER NOT NULL, raised_at TEXT);
--> statement-breakpoint
CREATE TABLE m06_parts (id TEXT PRIMARY KEY, user_id TEXT, customer TEXT, part_no TEXT, part_name TEXT, mould_no TEXT);
--> statement-breakpoint
CREATE TABLE m06_part_moulds (id TEXT PRIMARY KEY, user_id TEXT, part_no TEXT NOT NULL, part_name TEXT, total_moulds INTEGER NOT NULL DEFAULT 0, hours_run INTEGER NOT NULL DEFAULT 0, first_date TEXT, last_date TEXT, updated_at TEXT);
--> statement-breakpoint
CREATE TABLE m06_week_offs (id TEXT PRIMARY KEY, user_id TEXT, date TEXT NOT NULL, note TEXT, created_by TEXT);
--> statement-breakpoint
CREATE TABLE m06_part_pairs (id TEXT PRIMARY KEY, user_id TEXT, part_no TEXT NOT NULL, cavity INTEGER NOT NULL DEFAULT 1, pair_code TEXT, updated_by TEXT, updated_at TEXT);
--> statement-breakpoint
CREATE INDEX m06_hourly_entries_date ON m06_hourly_entries (date, slot);
--> statement-breakpoint
CREATE TABLE m07_core_boxes (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, description TEXT, rev TEXT,
  parts TEXT NOT NULL, cores_per_box INTEGER NOT NULL, core_weight_kg REAL, process TEXT NOT NULL,
  box_life INTEGER, shots_before INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m07_core_batches (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL, shift TEXT,
  core_box TEXT NOT NULL, box_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  made INTEGER NOT NULL, ok INTEGER NOT NULL, rejected INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  sand_ref TEXT, operator TEXT, machine TEXT, curing_min INTEGER, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m07_core_moves (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'issue',
  core_box TEXT NOT NULL, box_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, mould_ref TEXT, pattern_code TEXT, note TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m07_typed_plan (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, pattern_code TEXT,
  moulds INTEGER NOT NULL, pieces_per_mould INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_at TEXT, created_by TEXT
);
--> statement-breakpoint
CREATE TABLE m07_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m07_pattern_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m07_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m07_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m07_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m07_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m07_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m07_core_boxes_key ON m07_core_boxes (code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX m07_core_batches_batch_id ON m07_core_batches (batch_id);
--> statement-breakpoint
CREATE INDEX m07_core_batches_date ON m07_core_batches (date);
--> statement-breakpoint
CREATE INDEX m07_core_batches_box ON m07_core_batches (box_key);
--> statement-breakpoint
CREATE INDEX m07_core_moves_date ON m07_core_moves (date);
--> statement-breakpoint
CREATE INDEX m07_typed_plan_date ON m07_typed_plan (date);
--> statement-breakpoint
CREATE INDEX m07_part_refs_key ON m07_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m07_pattern_refs_key ON m07_pattern_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m07_accounts_ek ON m07_accounts (ek);
--> statement-breakpoint
CREATE INDEX m07_audit_log_at ON m07_audit_log (at);
--> statement-breakpoint
CREATE TABLE m08_heat_entries (
  id TEXT PRIMARY KEY, user_id TEXT,
  ts TEXT NOT NULL, furnace TEXT NOT NULL, heat_code TEXT, part_no TEXT,
  heats INTEGER, hours INTEGER, moulds INTEGER, stop_min INTEGER, reason TEXT, note TEXT
);
--> statement-breakpoint
CREATE TABLE m08_heat_maint (id TEXT PRIMARY KEY, user_id TEXT, furnace TEXT NOT NULL, kind TEXT NOT NULL, "start" TEXT NOT NULL, "end" TEXT);
--> statement-breakpoint
CREATE TABLE m08_heat_lunch (id TEXT PRIMARY KEY, user_id TEXT, day TEXT NOT NULL, slots TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m08_user_roles (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, role TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m08_role_permissions (
  id TEXT PRIMARY KEY, user_id TEXT, role TEXT NOT NULL, page TEXT NOT NULL,
  can_create INTEGER NOT NULL DEFAULT 0, can_read INTEGER NOT NULL DEFAULT 0, can_update INTEGER NOT NULL DEFAULT 0, can_delete INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE m08_user_shifts (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, shift TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m08_app_users (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, name TEXT, pw_mac TEXT NOT NULL, plat_email TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX m08_heat_entries_ts ON m08_heat_entries (ts, furnace);
--> statement-breakpoint
CREATE TABLE m09_heats (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  furnace TEXT, grade TEXT, from_melting INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending', reason TEXT, decided_by TEXT, decided_by_uid TEXT, decided_at TEXT,
  held_by TEXT, held_by_uid TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m09_tests (
  id TEXT PRIMARY KEY, user_id TEXT,
  test_id TEXT NOT NULL, heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  sample_type TEXT NOT NULL, chemistry TEXT NOT NULL, ce REAL, temp_c INTEGER, nodularity_pct REAL, microstructure TEXT,
  equipment TEXT, cal_overdue INTEGER NOT NULL DEFAULT 0, tested_at TEXT, operator TEXT, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m09_corrections (
  id TEXT PRIMARY KEY, user_id TEXT,
  test_id TEXT NOT NULL, heat_key TEXT NOT NULL, date TEXT NOT NULL,
  material TEXT NOT NULL, qty_kg REAL NOT NULL, note TEXT, by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m09_mech_tests (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, test_ref TEXT,
  tensile_mpa REAL, yield_mpa REAL, elongation_pct REAL, hardness REAL, hardness_unit TEXT, notes TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m09_decisions (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  from_status TEXT NOT NULL, to_status TEXT NOT NULL, reason TEXT, out_of_spec INTEGER NOT NULL DEFAULT 0,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m09_equipment (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT, kind TEXT, last_cal TEXT, cal_due TEXT,
  status TEXT NOT NULL DEFAULT 'in_use', notes TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m09_material_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m09_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m09_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m09_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m09_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m09_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m09_heats_key ON m09_heats (heat_key);
--> statement-breakpoint
CREATE INDEX m09_heats_date ON m09_heats (date);
--> statement-breakpoint
CREATE UNIQUE INDEX m09_tests_test_id ON m09_tests (test_id);
--> statement-breakpoint
CREATE INDEX m09_tests_heat ON m09_tests (heat_key);
--> statement-breakpoint
CREATE INDEX m09_tests_date ON m09_tests (date);
--> statement-breakpoint
CREATE INDEX m09_corrections_heat ON m09_corrections (heat_key);
--> statement-breakpoint
CREATE INDEX m09_mech_tests_heat ON m09_mech_tests (heat_key);
--> statement-breakpoint
CREATE INDEX m09_mech_tests_date ON m09_mech_tests (date);
--> statement-breakpoint
CREATE INDEX m09_decisions_heat ON m09_decisions (heat_key);
--> statement-breakpoint
CREATE UNIQUE INDEX m09_equipment_key ON m09_equipment (code_key);
--> statement-breakpoint
CREATE INDEX m09_material_refs_key ON m09_material_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m09_accounts_ek ON m09_accounts (ek);
--> statement-breakpoint
CREATE INDEX m09_audit_log_at ON m09_audit_log (at);
--> statement-breakpoint
CREATE TABLE m10_heats (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  furnace TEXT, grade TEXT, tapped_kg INTEGER, from_melting INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', close_note TEXT, closed_at TEXT, closed_by TEXT, recon TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m10_pour_schedule (
  id TEXT PRIMARY KEY, user_id TEXT,
  date TEXT NOT NULL, pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds_planned INTEGER NOT NULL, note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT
);
--> statement-breakpoint
CREATE TABLE m10_allocations (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds INTEGER NOT NULL, note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT
);
--> statement-breakpoint
CREATE TABLE m10_pours (
  id TEXT PRIMARY KEY, user_id TEXT,
  pour_id TEXT NOT NULL, heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, furnace TEXT,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT NOT NULL, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds_poured INTEGER NOT NULL, moulds_scrapped INTEGER NOT NULL DEFAULT 0,
  temp_c INTEGER, ladle TEXT, operator TEXT, start_at TEXT, end_at TEXT, metal_kg INTEGER, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m10_pour_exceptions (
  id TEXT PRIMARY KEY, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, pour_id TEXT,
  reason TEXT NOT NULL, note TEXT, moulds_affected INTEGER NOT NULL DEFAULT 0,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m10_pattern_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m10_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m10_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m10_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m10_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m10_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m10_heats_key ON m10_heats (heat_key);
--> statement-breakpoint
CREATE INDEX m10_heats_date ON m10_heats (date);
--> statement-breakpoint
CREATE INDEX m10_pour_schedule_date ON m10_pour_schedule (date);
--> statement-breakpoint
CREATE INDEX m10_allocations_heat ON m10_allocations (heat_key);
--> statement-breakpoint
CREATE INDEX m10_allocations_date ON m10_allocations (date);
--> statement-breakpoint
CREATE UNIQUE INDEX m10_pours_pour_id ON m10_pours (pour_id);
--> statement-breakpoint
CREATE INDEX m10_pours_heat ON m10_pours (heat_key);
--> statement-breakpoint
CREATE INDEX m10_pours_date ON m10_pours (date);
--> statement-breakpoint
CREATE INDEX m10_pour_exceptions_heat ON m10_pour_exceptions (heat_key);
--> statement-breakpoint
CREATE INDEX m10_pour_exceptions_date ON m10_pour_exceptions (date);
--> statement-breakpoint
CREATE INDEX m10_pattern_refs_key ON m10_pattern_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m10_accounts_ek ON m10_accounts (ek);
--> statement-breakpoint
CREATE INDEX m10_audit_log_at ON m10_audit_log (at);
--> statement-breakpoint
CREATE TABLE m11_casting_lots (
  id TEXT PRIMARY KEY, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, date TEXT NOT NULL,
  pour_id TEXT NOT NULL, pour_date TEXT, heat_no TEXT NOT NULL, pattern_code TEXT NOT NULL, pair_group_id TEXT,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL, cavities INTEGER, mould_count INTEGER,
  estimated_pieces INTEGER NOT NULL DEFAULT 0, cap INTEGER,
  recovered_pieces INTEGER NOT NULL DEFAULT 0, rejected_pieces INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  sand_kg INTEGER, from_pouring INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', override_reason TEXT, override_by TEXT,
  shakeout_at TEXT, operator TEXT, notes TEXT, closed_at TEXT, closed_by TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m11_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m11_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m11_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m11_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m11_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m11_casting_lots_lot_id ON m11_casting_lots (lot_id);
--> statement-breakpoint
CREATE UNIQUE INDEX m11_casting_lots_lot_key ON m11_casting_lots (lot_key);
--> statement-breakpoint
CREATE INDEX m11_casting_lots_date ON m11_casting_lots (date);
--> statement-breakpoint
CREATE INDEX m11_casting_lots_pour_date ON m11_casting_lots (pour_date);
--> statement-breakpoint
CREATE INDEX m11_casting_lots_part ON m11_casting_lots (part_key);
--> statement-breakpoint
CREATE INDEX m11_accounts_ek ON m11_accounts (ek);
--> statement-breakpoint
CREATE INDEX m11_audit_log_at ON m11_audit_log (at);
--> statement-breakpoint
CREATE TABLE m12_fettling_records (
  id TEXT PRIMARY KEY, user_id TEXT,
  record_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, heat_no TEXT,
  from_recovery INTEGER NOT NULL DEFAULT 0,
  pieces_in INTEGER NOT NULL, cleaned_pieces INTEGER NOT NULL DEFAULT 0, rejected_pieces INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  operations TEXT NOT NULL, shot_machine TEXT, shot_cycle TEXT,
  operator TEXT, workstation TEXT, start_at TEXT, end_at TEXT, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m12_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m12_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m12_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m12_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m12_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m12_fettling_records_record_id ON m12_fettling_records (record_id);
--> statement-breakpoint
CREATE INDEX m12_fettling_records_date ON m12_fettling_records (date);
--> statement-breakpoint
CREATE INDEX m12_fettling_records_lot ON m12_fettling_records (lot_key);
--> statement-breakpoint
CREATE INDEX m12_accounts_ek ON m12_accounts (ek);
--> statement-breakpoint
CREATE INDEX m12_audit_log_at ON m12_audit_log (at);
--> statement-breakpoint
CREATE TABLE m13_batches (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL, furnace TEXT NOT NULL,
  cycle TEXT NOT NULL, process TEXT NOT NULL, set_temp_c INTEGER, soak_min INTEGER, cooling TEXT,
  status TEXT NOT NULL DEFAULT 'loaded',
  actual_temp_c INTEGER, actual_soak_min INTEGER, cooling_actual TEXT, start_at TEXT, end_at TEXT, operator TEXT,
  notes TEXT, result_note TEXT, done_date TEXT, completed_at TEXT, completed_by TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m13_batch_lots (
  id TEXT PRIMARY KEY, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT, part_key TEXT,
  pieces INTEGER NOT NULL, weight_kg INTEGER,
  from_link INTEGER NOT NULL DEFAULT 0, source_pieces INTEGER, source_stage TEXT
);
--> statement-breakpoint
CREATE TABLE m13_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m13_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m13_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m13_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m13_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m13_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m13_batches_batch_id ON m13_batches (batch_id);
--> statement-breakpoint
CREATE INDEX m13_batches_date ON m13_batches (date);
--> statement-breakpoint
CREATE INDEX m13_batches_status ON m13_batches (status);
--> statement-breakpoint
CREATE INDEX m13_batches_done_date ON m13_batches (done_date);
--> statement-breakpoint
CREATE INDEX m13_batch_lots_batch ON m13_batch_lots (batch_id);
--> statement-breakpoint
CREATE INDEX m13_batch_lots_lot ON m13_batch_lots (lot_key);
--> statement-breakpoint
CREATE INDEX m13_part_refs_key ON m13_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m13_accounts_ek ON m13_accounts (ek);
--> statement-breakpoint
CREATE INDEX m13_audit_log_at ON m13_audit_log (at);
--> statement-breakpoint
CREATE TABLE m14_inspections (
  id TEXT PRIMARY KEY, user_id TEXT,
  inspection_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT, part_key TEXT, stage TEXT NOT NULL,
  pieces_inspected INTEGER NOT NULL, accepted INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0, rework INTEGER NOT NULL DEFAULT 0,
  disposition TEXT NOT NULL, inspector TEXT, defects TEXT, ndt TEXT, notes TEXT,
  from_link INTEGER NOT NULL DEFAULT 0, source_pieces INTEGER, source_from TEXT,
  status TEXT NOT NULL DEFAULT 'open', released_by TEXT, released_by_uid TEXT, released_at TEXT, released_date TEXT, release_note TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT, updated_by_uid TEXT
);
--> statement-breakpoint
CREATE TABLE m14_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m14_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m14_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m14_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m14_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m14_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m14_inspections_inspection_id ON m14_inspections (inspection_id);
--> statement-breakpoint
CREATE INDEX m14_inspections_date ON m14_inspections (date);
--> statement-breakpoint
CREATE INDEX m14_inspections_lot ON m14_inspections (lot_key);
--> statement-breakpoint
CREATE INDEX m14_inspections_status ON m14_inspections (status);
--> statement-breakpoint
CREATE INDEX m14_inspections_released_date ON m14_inspections (released_date);
--> statement-breakpoint
CREATE INDEX m14_part_refs_key ON m14_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m14_accounts_ek ON m14_accounts (ek);
--> statement-breakpoint
CREATE INDEX m14_audit_log_at ON m14_audit_log (at);
--> statement-breakpoint
CREATE TABLE m15_jobs (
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
--> statement-breakpoint
CREATE TABLE m15_part_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m15_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m15_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m15_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m15_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m15_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m15_jobs_job_id ON m15_jobs (job_id);
--> statement-breakpoint
CREATE INDEX m15_jobs_date ON m15_jobs (date);
--> statement-breakpoint
CREATE INDEX m15_jobs_lot ON m15_jobs (lot_key);
--> statement-breakpoint
CREATE INDEX m15_jobs_status ON m15_jobs (status);
--> statement-breakpoint
CREATE INDEX m15_jobs_done_date ON m15_jobs (done_date);
--> statement-breakpoint
CREATE INDEX m15_part_refs_key ON m15_part_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m15_accounts_ek ON m15_accounts (ek);
--> statement-breakpoint
CREATE INDEX m15_audit_log_at ON m15_audit_log (at);
--> statement-breakpoint
CREATE TABLE m16_source_cache (
  id TEXT PRIMARY KEY, user_id TEXT,
  source TEXT NOT NULL, connected INTEGER NOT NULL DEFAULT 0,
  data TEXT, count INTEGER NOT NULL DEFAULT 0, from_date TEXT, to_date TEXT,
  synced_at TEXT, tried_at TEXT, error TEXT
);
--> statement-breakpoint
CREATE TABLE m16_watches (
  id TEXT PRIMARY KEY, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, note TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL,
  cleared_at TEXT, cleared_by TEXT, clear_note TEXT
);
--> statement-breakpoint
CREATE TABLE m16_lot_notes (
  id TEXT PRIMARY KEY, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, note TEXT NOT NULL,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m16_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m16_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m16_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m16_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m16_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m16_source_cache_source ON m16_source_cache (source);
--> statement-breakpoint
CREATE INDEX m16_watches_lot ON m16_watches (lot_key);
--> statement-breakpoint
CREATE INDEX m16_watches_active ON m16_watches (active);
--> statement-breakpoint
CREATE INDEX m16_lot_notes_lot ON m16_lot_notes (lot_key);
--> statement-breakpoint
CREATE INDEX m16_accounts_ek ON m16_accounts (ek);
--> statement-breakpoint
CREATE INDEX m16_audit_log_at ON m16_audit_log (at);
--> statement-breakpoint
CREATE TABLE m17_fg_lots (
  id TEXT PRIMARY KEY, user_id TEXT,
  fg_lot_id TEXT NOT NULL, date TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  received INTEGER NOT NULL, inspection_id TEXT, casting_lot_id TEXT, from_quality INTEGER NOT NULL DEFAULT 0,
  location TEXT, bin TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'ok', cancel_note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m17_fg_events (
  id TEXT PRIMARY KEY, user_id TEXT,
  fg_lot_id TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, by_name TEXT, at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m17_stock_adjustments (
  id TEXT PRIMARY KEY, user_id TEXT,
  fg_lot_id TEXT NOT NULL, part_no TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by_uid TEXT, requested_by TEXT, requested_at TEXT,
  decided_by TEXT, decided_at TEXT, decision_note TEXT
);
--> statement-breakpoint
CREATE TABLE m17_dispatches (
  id TEXT PRIMARY KEY, user_id TEXT,
  dispatch_id TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
  customer_id TEXT, customer_name TEXT NOT NULL, from_customer INTEGER NOT NULL DEFAULT 0, ship_to TEXT,
  vehicle_no TEXT, lr_no TEXT, transporter TEXT, invoice_no TEXT, invoice_date TEXT, notes TEXT,
  dispatched_at TEXT, dispatched_by TEXT, cancel_note TEXT, cancelled_at TEXT, cancelled_by TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m17_dispatch_lines (
  id TEXT PRIMARY KEY, user_id TEXT,
  dispatch_id TEXT NOT NULL, line_no INTEGER NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL,
  order_id TEXT, order_line INTEGER, from_order INTEGER NOT NULL DEFAULT 0,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL, pieces INTEGER NOT NULL, notes TEXT
);
--> statement-breakpoint
CREATE TABLE m17_dispatch_picks (
  id TEXT PRIMARY KEY, user_id TEXT,
  dispatch_id TEXT NOT NULL, line_no INTEGER NOT NULL, fg_lot_id TEXT NOT NULL, part_no TEXT NOT NULL,
  pieces INTEGER NOT NULL, status TEXT NOT NULL, date TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE m17_customer_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
--> statement-breakpoint
CREATE TABLE m17_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m17_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m17_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m17_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m17_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m17_fg_lots_fg_lot_id ON m17_fg_lots (fg_lot_id);
--> statement-breakpoint
CREATE INDEX m17_fg_lots_part ON m17_fg_lots (part_key);
--> statement-breakpoint
CREATE INDEX m17_fg_lots_inspection ON m17_fg_lots (inspection_id);
--> statement-breakpoint
CREATE INDEX m17_fg_events_lot ON m17_fg_events (fg_lot_id);
--> statement-breakpoint
CREATE INDEX m17_stock_adjustments_lot ON m17_stock_adjustments (fg_lot_id);
--> statement-breakpoint
CREATE INDEX m17_stock_adjustments_status ON m17_stock_adjustments (status);
--> statement-breakpoint
CREATE UNIQUE INDEX m17_dispatches_dispatch_id ON m17_dispatches (dispatch_id);
--> statement-breakpoint
CREATE INDEX m17_dispatches_date ON m17_dispatches (date);
--> statement-breakpoint
CREATE INDEX m17_dispatches_status ON m17_dispatches (status);
--> statement-breakpoint
CREATE INDEX m17_dispatch_lines_dn ON m17_dispatch_lines (dispatch_id);
--> statement-breakpoint
CREATE INDEX m17_dispatch_lines_date ON m17_dispatch_lines (date);
--> statement-breakpoint
CREATE INDEX m17_dispatch_lines_order ON m17_dispatch_lines (order_id);
--> statement-breakpoint
CREATE INDEX m17_dispatch_picks_dn ON m17_dispatch_picks (dispatch_id);
--> statement-breakpoint
CREATE INDEX m17_dispatch_picks_lot ON m17_dispatch_picks (fg_lot_id);
--> statement-breakpoint
CREATE INDEX m17_customer_refs_key ON m17_customer_refs (ref_key);
--> statement-breakpoint
CREATE INDEX m17_accounts_ek ON m17_accounts (ek);
--> statement-breakpoint
CREATE INDEX m17_audit_log_at ON m17_audit_log (at);
--> statement-breakpoint
CREATE TABLE m18_assets (
  id TEXT PRIMARY KEY, user_id TEXT,
  asset_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, location TEXT NOT NULL,
  make TEXT, model TEXT, serial TEXT, install_date TEXT, criticality TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'running', running_hours REAL, hours_date TEXT, notes TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m18_asset_hours (
  id TEXT PRIMARY KEY, user_id TEXT,
  asset_id TEXT NOT NULL, date TEXT NOT NULL, hours REAL NOT NULL, note TEXT, at TEXT, by_name TEXT
);
--> statement-breakpoint
CREATE TABLE m18_breakdowns (
  id TEXT PRIMARY KEY, user_id TEXT,
  bd_id TEXT NOT NULL, date TEXT NOT NULL, asset_id TEXT NOT NULL, asset_name TEXT,
  start_at TEXT NOT NULL, end_at TEXT, minutes INTEGER, status TEXT NOT NULL DEFAULT 'open',
  cause TEXT NOT NULL, description TEXT, action TEXT, spares TEXT,
  reported_by TEXT, closed_by TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m18_pm_plans (
  id TEXT PRIMARY KEY, user_id TEXT,
  asset_id TEXT NOT NULL, title TEXT NOT NULL, interval_kind TEXT NOT NULL, interval_value INTEGER NOT NULL,
  checklist TEXT NOT NULL, start_date TEXT, start_hours REAL, last_done_date TEXT, last_done_hours REAL,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m18_work_orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  wo_id TEXT NOT NULL, date TEXT NOT NULL, asset_id TEXT NOT NULL, asset_name TEXT, plan_id TEXT, bd_id TEXT,
  kind TEXT NOT NULL, title TEXT NOT NULL, due_date TEXT, due_hours REAL, checklist TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', findings TEXT, minutes_spent INTEGER, hours_at_done REAL,
  started_at TEXT, completed_at TEXT, completed_by TEXT, cancel_note TEXT,
  created_by TEXT, created_at TEXT, updated_at TEXT
);
--> statement-breakpoint
CREATE TABLE m18_meters (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, unit TEXT NOT NULL,
  location TEXT, multiplier REAL NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
--> statement-breakpoint
CREATE TABLE m18_meter_readings (
  id TEXT PRIMARY KEY, user_id TEXT,
  reading_key TEXT NOT NULL, meter_code TEXT NOT NULL, date TEXT NOT NULL, reading REAL NOT NULL,
  reset INTEGER NOT NULL DEFAULT 0, note TEXT, at TEXT, by_name TEXT
);
--> statement-breakpoint
CREATE TABLE m18_accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m18_profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m18_roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m18_settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE m18_audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX m18_assets_id ON m18_assets (asset_id);
--> statement-breakpoint
CREATE INDEX m18_asset_hours_asset ON m18_asset_hours (asset_id);
--> statement-breakpoint
CREATE UNIQUE INDEX m18_breakdowns_id ON m18_breakdowns (bd_id);
--> statement-breakpoint
CREATE INDEX m18_breakdowns_date ON m18_breakdowns (date);
--> statement-breakpoint
CREATE INDEX m18_breakdowns_asset ON m18_breakdowns (asset_id);
--> statement-breakpoint
CREATE INDEX m18_breakdowns_status ON m18_breakdowns (status);
--> statement-breakpoint
CREATE INDEX m18_pm_plans_asset ON m18_pm_plans (asset_id);
--> statement-breakpoint
CREATE UNIQUE INDEX m18_work_orders_id ON m18_work_orders (wo_id);
--> statement-breakpoint
CREATE INDEX m18_work_orders_status ON m18_work_orders (status);
--> statement-breakpoint
CREATE INDEX m18_work_orders_asset ON m18_work_orders (asset_id);
--> statement-breakpoint
CREATE INDEX m18_work_orders_plan ON m18_work_orders (plan_id);
--> statement-breakpoint
CREATE UNIQUE INDEX m18_meters_code ON m18_meters (code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX m18_meter_readings_key ON m18_meter_readings (reading_key);
--> statement-breakpoint
CREATE INDEX m18_meter_readings_date ON m18_meter_readings (date);
--> statement-breakpoint
CREATE INDEX m18_accounts_ek ON m18_accounts (ek);
--> statement-breakpoint
CREATE INDEX m18_audit_log_at ON m18_audit_log (at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hosted_config (key TEXT PRIMARY KEY, value TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hosted_users (module TEXT NOT NULL, id TEXT NOT NULL, email TEXT NOT NULL, password_hash TEXT NOT NULL, PRIMARY KEY(module,id), UNIQUE(module,email));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS hosted_sessions (module TEXT NOT NULL, digest TEXT NOT NULL, uid TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(module,digest));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS hosted_sessions_uid ON hosted_sessions(module,uid);

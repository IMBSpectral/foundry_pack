CREATE TABLE d_m01_customers (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  customer_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, tax_id TEXT,
  billing_address TEXT, shipping_address TEXT, contacts TEXT, payment_terms TEXT,
  status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_orders (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  order_id TEXT NOT NULL, order_key TEXT NOT NULL, order_date TEXT NOT NULL,
  customer_id TEXT NOT NULL, customer_name TEXT, po_no TEXT, po_date TEXT, notes TEXT, lines TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT, pending_rev TEXT, approved_at TEXT,
  close_note TEXT, closed_at TEXT, closed_by TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_order_revisions (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_order_schedules (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  order_key TEXT NOT NULL, order_id TEXT NOT NULL, line INTEGER NOT NULL, entries TEXT NOT NULL,
  updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_order_dispatched (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  ref_key TEXT NOT NULL, order_id TEXT, part_no TEXT, pieces INTEGER NOT NULL DEFAULT 0, data TEXT, synced_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m01_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m01_customers_customer_id ON d_m01_customers(demo_scope,customer_id);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m01_customers_code ON d_m01_customers(demo_scope,code);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m01_orders_order_id ON d_m01_orders(demo_scope,order_id);
--> statement-breakpoint
CREATE INDEX d_m01_orders_order_key ON d_m01_orders(demo_scope,order_key);
--> statement-breakpoint
CREATE INDEX d_m01_orders_customer ON d_m01_orders(demo_scope,customer_id);
--> statement-breakpoint
CREATE INDEX d_m01_orders_status ON d_m01_orders(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m01_order_revisions_ekey ON d_m01_order_revisions(demo_scope,ekey, status);
--> statement-breakpoint
CREATE INDEX d_m01_order_schedules_order ON d_m01_order_schedules(demo_scope,order_key);
--> statement-breakpoint
CREATE INDEX d_m01_order_dispatched_key ON d_m01_order_dispatched(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m01_part_refs_key ON d_m01_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m01_accounts_ek ON d_m01_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m01_audit_log_at ON d_m01_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m02_parts (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  description TEXT, category TEXT, material_code TEXT,
  net_wt REAL, gross_wt REAL, target_wt REAL,
  route TEXT, quality TEXT, spec_notes TEXT,
  status TEXT NOT NULL DEFAULT 'draft', prev_status TEXT, rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '',
  approved_at TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_part_revisions (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL, rev TEXT NOT NULL,
  status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT,
  decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_materials (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  code TEXT NOT NULL, family TEXT NOT NULL, standard TEXT, description TEXT,
  chemistry TEXT, mechanical TEXT, active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_drawings (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL,
  drawing_no TEXT NOT NULL, rev TEXT NOT NULL, title TEXT, url TEXT,
  status TEXT NOT NULL DEFAULT 'current', added_by TEXT, added_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_customer_parts (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  part_key TEXT NOT NULL, part_no TEXT NOT NULL,
  customer_code TEXT NOT NULL, customer_name TEXT, customer_part_no TEXT NOT NULL,
  customer_drawing_no TEXT, notes TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m02_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m02_parts_key ON d_m02_parts(demo_scope,part_key);
--> statement-breakpoint
CREATE INDEX d_m02_part_revisions_key ON d_m02_part_revisions(demo_scope,part_key, status);
--> statement-breakpoint
CREATE INDEX d_m02_drawings_key ON d_m02_drawings(demo_scope,part_key);
--> statement-breakpoint
CREATE INDEX d_m02_customer_parts_key ON d_m02_customer_parts(demo_scope,part_key);
--> statement-breakpoint
CREATE INDEX d_m02_accounts_ek ON d_m02_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m02_audit_log_at ON d_m02_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m03_patterns (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL,
  description TEXT, pattern_type TEXT, material TEXT, flask_size TEXT, layout TEXT, gating TEXT,
  life_limit INTEGER, warn_pct INTEGER DEFAULT 80,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '', approved_at TEXT,
  condition TEXT NOT NULL DEFAULT 'available', location TEXT, owner TEXT DEFAULT 'own', owner_customer TEXT,
  cycles INTEGER NOT NULL DEFAULT 0,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_pattern_revisions (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_pattern_events (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  pattern_key TEXT NOT NULL, pattern_code TEXT NOT NULL,
  kind TEXT NOT NULL, note TEXT, cycles INTEGER, location TEXT, condition TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m03_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m03_patterns_key ON d_m03_patterns(demo_scope,pattern_key);
--> statement-breakpoint
CREATE INDEX d_m03_pattern_revisions_ekey ON d_m03_pattern_revisions(demo_scope,ekey, status);
--> statement-breakpoint
CREATE INDEX d_m03_pattern_events_key ON d_m03_pattern_events(demo_scope,pattern_key, at);
--> statement-breakpoint
CREATE INDEX d_m03_part_refs_key ON d_m03_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m03_accounts_ek ON d_m03_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m03_audit_log_at ON d_m03_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m04_demand (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  customer TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, due_date TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'open', order_id TEXT, source TEXT DEFAULT 'manual',
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_orders (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  order_id TEXT NOT NULL, order_key TEXT NOT NULL, year INTEGER, seq INTEGER,
  customer TEXT, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, due_date TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal', sort_order INTEGER NOT NULL DEFAULT 0,
  pattern_code TEXT, cavities INTEGER,
  demand_id TEXT, status TEXT NOT NULL DEFAULT 'open', note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT, closed_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_plans (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  plan_id TEXT NOT NULL, plan_key TEXT NOT NULL, week_start TEXT NOT NULL,
  lines TEXT, remarks TEXT,
  status TEXT NOT NULL DEFAULT 'draft', rev TEXT DEFAULT '', pending_rev TEXT DEFAULT '', approved_at TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_plan_revisions (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ekey TEXT NOT NULL, ref TEXT NOT NULL, rev TEXT NOT NULL, status TEXT NOT NULL, snapshot TEXT NOT NULL, changed TEXT, note TEXT, created_by TEXT, created_by_name TEXT, created_at TEXT, decided_by TEXT, decided_by_name TEXT, decided_at TEXT, decision_note TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_pattern_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m04_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE INDEX d_m04_demand_status ON d_m04_demand(demo_scope,status, due_date);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m04_orders_key ON d_m04_orders(demo_scope,order_key);
--> statement-breakpoint
CREATE INDEX d_m04_orders_status ON d_m04_orders(demo_scope,status, due_date);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m04_plans_key ON d_m04_plans(demo_scope,plan_key);
--> statement-breakpoint
CREATE INDEX d_m04_plans_week ON d_m04_plans(demo_scope,week_start);
--> statement-breakpoint
CREATE INDEX d_m04_plan_revisions_ekey ON d_m04_plan_revisions(demo_scope,ekey, status);
--> statement-breakpoint
CREATE INDEX d_m04_part_refs_key ON d_m04_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m04_pattern_refs_key ON d_m04_pattern_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m04_accounts_ek ON d_m04_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m04_audit_log_at ON d_m04_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m05_suppliers (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL, approved INTEGER NOT NULL DEFAULT 0, materials TEXT,
  contact TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_materials (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, description TEXT NOT NULL, uom TEXT NOT NULL, category TEXT NOT NULL,
  reorder_level REAL NOT NULL DEFAULT 0, grade_code TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_purchase_requests (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  pr_id TEXT NOT NULL, date TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL, qty REAL NOT NULL,
  needed_by TEXT, department TEXT, reason TEXT, status TEXT NOT NULL DEFAULT 'open', po_id TEXT,
  raised_by TEXT, raised_by_name TEXT, decided_by TEXT, decided_at TEXT, decision_note TEXT,
  created_at TEXT, updated_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_purchase_orders (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  po_id TEXT NOT NULL, date TEXT NOT NULL, supplier_code TEXT NOT NULL, supplier_key TEXT NOT NULL, supplier_name TEXT,
  expected_date TEXT, lines TEXT NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'draft',
  raised_by TEXT, raised_by_name TEXT, approved_by TEXT, approved_by_name TEXT, approved_at TEXT, status_note TEXT,
  created_at TEXT, updated_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_grns (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  grn_id TEXT NOT NULL, date TEXT NOT NULL, po_id TEXT NOT NULL, supplier_code TEXT NOT NULL, supplier_name TEXT,
  vehicle TEXT, challan_no TEXT, invoice_no TEXT, notes TEXT,
  received_by TEXT, received_by_name TEXT, created_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_batches (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  batch_id TEXT NOT NULL, grn_id TEXT NOT NULL, date TEXT NOT NULL, po_id TEXT, supplier_code TEXT, supplier_lot TEXT,
  material_code TEXT NOT NULL, material_key TEXT NOT NULL, uom TEXT, received_qty REAL NOT NULL,
  inspection TEXT NOT NULL DEFAULT 'pending', accepted_qty REAL, rejected_qty REAL, inspection_note TEXT, cert_ref TEXT,
  inspected_by TEXT, inspected_at TEXT, created_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_issues (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  issue_id TEXT NOT NULL, date TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL, qty REAL NOT NULL, uom TEXT,
  issued_to TEXT NOT NULL, ref TEXT, notes TEXT, draws TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'issued',
  issued_by TEXT, issued_by_name TEXT, cancelled_by TEXT, cancelled_at TEXT, cancel_note TEXT, created_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_stock_moves (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  at TEXT NOT NULL, date TEXT NOT NULL, kind TEXT NOT NULL, material_code TEXT NOT NULL, material_key TEXT NOT NULL,
  batch_id TEXT NOT NULL, qty REAL NOT NULL, ref TEXT, note TEXT, by_uid TEXT, by_name TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_grade_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m05_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_suppliers_code ON d_m05_suppliers(demo_scope,code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_materials_code ON d_m05_materials(demo_scope,code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_purchase_requests_id ON d_m05_purchase_requests(demo_scope,pr_id);
--> statement-breakpoint
CREATE INDEX d_m05_purchase_requests_status ON d_m05_purchase_requests(demo_scope,status);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_purchase_orders_id ON d_m05_purchase_orders(demo_scope,po_id);
--> statement-breakpoint
CREATE INDEX d_m05_purchase_orders_status ON d_m05_purchase_orders(demo_scope,status);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_grns_id ON d_m05_grns(demo_scope,grn_id);
--> statement-breakpoint
CREATE INDEX d_m05_grns_date ON d_m05_grns(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m05_grns_po ON d_m05_grns(demo_scope,po_id);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_batches_id ON d_m05_batches(demo_scope,batch_id);
--> statement-breakpoint
CREATE INDEX d_m05_batches_material ON d_m05_batches(demo_scope,material_key);
--> statement-breakpoint
CREATE INDEX d_m05_batches_grn ON d_m05_batches(demo_scope,grn_id);
--> statement-breakpoint
CREATE INDEX d_m05_batches_inspection ON d_m05_batches(demo_scope,inspection);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m05_issues_id ON d_m05_issues(demo_scope,issue_id);
--> statement-breakpoint
CREATE INDEX d_m05_issues_date ON d_m05_issues(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m05_issues_material ON d_m05_issues(demo_scope,material_key);
--> statement-breakpoint
CREATE INDEX d_m05_stock_moves_material ON d_m05_stock_moves(demo_scope,material_key);
--> statement-breakpoint
CREATE INDEX d_m05_stock_moves_batch ON d_m05_stock_moves(demo_scope,batch_id);
--> statement-breakpoint
CREATE INDEX d_m05_stock_moves_date ON d_m05_stock_moves(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m05_grade_refs_key ON d_m05_grade_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m05_accounts_ek ON d_m05_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m05_audit_log_at ON d_m05_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m06_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_hourly_entries (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  date TEXT NOT NULL, slot INTEGER NOT NULL, moulds INTEGER NOT NULL DEFAULT 0, stop_min INTEGER NOT NULL DEFAULT 0,
  cause TEXT, reason TEXT, pattern TEXT, part_no TEXT, part_name TEXT, mould_no TEXT, pc TEXT, part_split TEXT,
  breakdown_cat TEXT, breakdown_sub TEXT, entered_by TEXT, entered_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_alerts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, date TEXT NOT NULL, slot INTEGER NOT NULL, level INTEGER NOT NULL, raised_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_parts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, customer TEXT, part_no TEXT, part_name TEXT, mould_no TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_part_moulds (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, part_no TEXT NOT NULL, part_name TEXT, total_moulds INTEGER NOT NULL DEFAULT 0, hours_run INTEGER NOT NULL DEFAULT 0, first_date TEXT, last_date TEXT, updated_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_week_offs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, date TEXT NOT NULL, note TEXT, created_by TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m06_part_pairs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, part_no TEXT NOT NULL, cavity INTEGER NOT NULL DEFAULT 1, pair_code TEXT, updated_by TEXT, updated_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE INDEX d_m06_hourly_entries_date ON d_m06_hourly_entries(demo_scope,date, slot);
--> statement-breakpoint
CREATE TABLE d_m07_core_boxes (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, description TEXT, rev TEXT,
  parts TEXT NOT NULL, cores_per_box INTEGER NOT NULL, core_weight_kg REAL, process TEXT NOT NULL,
  box_life INTEGER, shots_before INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_core_batches (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL, shift TEXT,
  core_box TEXT NOT NULL, box_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  made INTEGER NOT NULL, ok INTEGER NOT NULL, rejected INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  sand_ref TEXT, operator TEXT, machine TEXT, curing_min INTEGER, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_core_moves (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  date TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'issue',
  core_box TEXT NOT NULL, box_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  qty INTEGER NOT NULL, mould_ref TEXT, pattern_code TEXT, note TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_typed_plan (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  date TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, pattern_code TEXT,
  moulds INTEGER NOT NULL, pieces_per_mould INTEGER NOT NULL DEFAULT 1, note TEXT,
  created_at TEXT, created_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_pattern_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m07_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m07_core_boxes_key ON d_m07_core_boxes(demo_scope,code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m07_core_batches_batch_id ON d_m07_core_batches(demo_scope,batch_id);
--> statement-breakpoint
CREATE INDEX d_m07_core_batches_date ON d_m07_core_batches(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m07_core_batches_box ON d_m07_core_batches(demo_scope,box_key);
--> statement-breakpoint
CREATE INDEX d_m07_core_moves_date ON d_m07_core_moves(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m07_typed_plan_date ON d_m07_typed_plan(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m07_part_refs_key ON d_m07_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m07_pattern_refs_key ON d_m07_pattern_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m07_accounts_ek ON d_m07_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m07_audit_log_at ON d_m07_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m08_heat_entries (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  ts TEXT NOT NULL, furnace TEXT NOT NULL, heat_code TEXT, part_no TEXT,
  heats INTEGER, hours INTEGER, moulds INTEGER, stop_min INTEGER, reason TEXT, note TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m08_heat_maint (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, furnace TEXT NOT NULL, kind TEXT NOT NULL, "start" TEXT NOT NULL, "end" TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m08_heat_lunch (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, day TEXT NOT NULL, slots TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m08_user_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, email TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m08_role_permissions (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT, role TEXT NOT NULL, page TEXT NOT NULL,
  can_create INTEGER NOT NULL DEFAULT 0, can_read INTEGER NOT NULL DEFAULT 0, can_update INTEGER NOT NULL DEFAULT 0, can_delete INTEGER NOT NULL DEFAULT 0
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m08_user_shifts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, email TEXT NOT NULL, shift TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m08_app_users (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, email TEXT NOT NULL, name TEXT, pw_mac TEXT NOT NULL, plat_email TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE INDEX d_m08_heat_entries_ts ON d_m08_heat_entries(demo_scope,ts, furnace);
--> statement-breakpoint
CREATE TABLE d_m09_heats (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  furnace TEXT, grade TEXT, from_melting INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending', reason TEXT, decided_by TEXT, decided_by_uid TEXT, decided_at TEXT,
  held_by TEXT, held_by_uid TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_tests (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  test_id TEXT NOT NULL, heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  sample_type TEXT NOT NULL, chemistry TEXT NOT NULL, ce REAL, temp_c INTEGER, nodularity_pct REAL, microstructure TEXT,
  equipment TEXT, cal_overdue INTEGER NOT NULL DEFAULT 0, tested_at TEXT, operator TEXT, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_corrections (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  test_id TEXT NOT NULL, heat_key TEXT NOT NULL, date TEXT NOT NULL,
  material TEXT NOT NULL, qty_kg REAL NOT NULL, note TEXT, by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_mech_tests (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, test_ref TEXT,
  tensile_mpa REAL, yield_mpa REAL, elongation_pct REAL, hardness REAL, hardness_unit TEXT, notes TEXT,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_decisions (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  from_status TEXT NOT NULL, to_status TEXT NOT NULL, reason TEXT, out_of_spec INTEGER NOT NULL DEFAULT 0,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_equipment (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT, kind TEXT, last_cal TEXT, cal_due TEXT,
  status TEXT NOT NULL DEFAULT 'in_use', notes TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_material_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m09_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m09_heats_key ON d_m09_heats(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m09_heats_date ON d_m09_heats(demo_scope,date);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m09_tests_test_id ON d_m09_tests(demo_scope,test_id);
--> statement-breakpoint
CREATE INDEX d_m09_tests_heat ON d_m09_tests(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m09_tests_date ON d_m09_tests(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m09_corrections_heat ON d_m09_corrections(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m09_mech_tests_heat ON d_m09_mech_tests(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m09_mech_tests_date ON d_m09_mech_tests(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m09_decisions_heat ON d_m09_decisions(demo_scope,heat_key);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m09_equipment_key ON d_m09_equipment(demo_scope,code_key);
--> statement-breakpoint
CREATE INDEX d_m09_material_refs_key ON d_m09_material_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m09_accounts_ek ON d_m09_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m09_audit_log_at ON d_m09_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m10_heats (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  furnace TEXT, grade TEXT, tapped_kg INTEGER, from_melting INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', close_note TEXT, closed_at TEXT, closed_by TEXT, recon TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_pour_schedule (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  date TEXT NOT NULL, pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds_planned INTEGER NOT NULL, note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_allocations (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds INTEGER NOT NULL, note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_pours (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  pour_id TEXT NOT NULL, heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, furnace TEXT,
  pattern_code TEXT NOT NULL, pattern_key TEXT NOT NULL, pair_group_id TEXT, layout TEXT NOT NULL, from_pattern INTEGER NOT NULL DEFAULT 0,
  moulds_poured INTEGER NOT NULL, moulds_scrapped INTEGER NOT NULL DEFAULT 0,
  temp_c INTEGER, ladle TEXT, operator TEXT, start_at TEXT, end_at TEXT, metal_kg INTEGER, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_pour_exceptions (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  heat_key TEXT NOT NULL, heat_no TEXT NOT NULL, date TEXT NOT NULL, pour_id TEXT,
  reason TEXT NOT NULL, note TEXT, moulds_affected INTEGER NOT NULL DEFAULT 0,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_pattern_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m10_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m10_heats_key ON d_m10_heats(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m10_heats_date ON d_m10_heats(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m10_pour_schedule_date ON d_m10_pour_schedule(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m10_allocations_heat ON d_m10_allocations(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m10_allocations_date ON d_m10_allocations(demo_scope,date);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m10_pours_pour_id ON d_m10_pours(demo_scope,pour_id);
--> statement-breakpoint
CREATE INDEX d_m10_pours_heat ON d_m10_pours(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m10_pours_date ON d_m10_pours(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m10_pour_exceptions_heat ON d_m10_pour_exceptions(demo_scope,heat_key);
--> statement-breakpoint
CREATE INDEX d_m10_pour_exceptions_date ON d_m10_pour_exceptions(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m10_pattern_refs_key ON d_m10_pattern_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m10_accounts_ek ON d_m10_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m10_audit_log_at ON d_m10_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m11_casting_lots (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, date TEXT NOT NULL,
  pour_id TEXT NOT NULL, pour_date TEXT, heat_no TEXT NOT NULL, pattern_code TEXT NOT NULL, pair_group_id TEXT,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL, cavities INTEGER, mould_count INTEGER,
  estimated_pieces INTEGER NOT NULL DEFAULT 0, cap INTEGER,
  recovered_pieces INTEGER NOT NULL DEFAULT 0, rejected_pieces INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  sand_kg INTEGER, from_pouring INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open', override_reason TEXT, override_by TEXT,
  shakeout_at TEXT, operator TEXT, notes TEXT, closed_at TEXT, closed_by TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m11_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m11_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m11_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m11_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m11_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m11_casting_lots_lot_id ON d_m11_casting_lots(demo_scope,lot_id);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m11_casting_lots_lot_key ON d_m11_casting_lots(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m11_casting_lots_date ON d_m11_casting_lots(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m11_casting_lots_pour_date ON d_m11_casting_lots(demo_scope,pour_date);
--> statement-breakpoint
CREATE INDEX d_m11_casting_lots_part ON d_m11_casting_lots(demo_scope,part_key);
--> statement-breakpoint
CREATE INDEX d_m11_accounts_ek ON d_m11_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m11_audit_log_at ON d_m11_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m12_fettling_records (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  record_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, heat_no TEXT,
  from_recovery INTEGER NOT NULL DEFAULT 0,
  pieces_in INTEGER NOT NULL, cleaned_pieces INTEGER NOT NULL DEFAULT 0, rejected_pieces INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  operations TEXT NOT NULL, shot_machine TEXT, shot_cycle TEXT,
  operator TEXT, workstation TEXT, start_at TEXT, end_at TEXT, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m12_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m12_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m12_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m12_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m12_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m12_fettling_records_record_id ON d_m12_fettling_records(demo_scope,record_id);
--> statement-breakpoint
CREATE INDEX d_m12_fettling_records_date ON d_m12_fettling_records(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m12_fettling_records_lot ON d_m12_fettling_records(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m12_accounts_ek ON d_m12_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m12_audit_log_at ON d_m12_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m13_batches (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL, furnace TEXT NOT NULL,
  cycle TEXT NOT NULL, process TEXT NOT NULL, set_temp_c INTEGER, soak_min INTEGER, cooling TEXT,
  status TEXT NOT NULL DEFAULT 'loaded',
  actual_temp_c INTEGER, actual_soak_min INTEGER, cooling_actual TEXT, start_at TEXT, end_at TEXT, operator TEXT,
  notes TEXT, result_note TEXT, done_date TEXT, completed_at TEXT, completed_by TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_batch_lots (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  batch_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT, part_key TEXT,
  pieces INTEGER NOT NULL, weight_kg INTEGER,
  from_link INTEGER NOT NULL DEFAULT 0, source_pieces INTEGER, source_stage TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m13_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m13_batches_batch_id ON d_m13_batches(demo_scope,batch_id);
--> statement-breakpoint
CREATE INDEX d_m13_batches_date ON d_m13_batches(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m13_batches_status ON d_m13_batches(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m13_batches_done_date ON d_m13_batches(demo_scope,done_date);
--> statement-breakpoint
CREATE INDEX d_m13_batch_lots_batch ON d_m13_batch_lots(demo_scope,batch_id);
--> statement-breakpoint
CREATE INDEX d_m13_batch_lots_lot ON d_m13_batch_lots(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m13_part_refs_key ON d_m13_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m13_accounts_ek ON d_m13_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m13_audit_log_at ON d_m13_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m14_inspections (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  inspection_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT, part_key TEXT, stage TEXT NOT NULL,
  pieces_inspected INTEGER NOT NULL, accepted INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0, rework INTEGER NOT NULL DEFAULT 0,
  disposition TEXT NOT NULL, inspector TEXT, defects TEXT, ndt TEXT, notes TEXT,
  from_link INTEGER NOT NULL DEFAULT 0, source_pieces INTEGER, source_from TEXT,
  status TEXT NOT NULL DEFAULT 'open', released_by TEXT, released_by_uid TEXT, released_at TEXT, released_date TEXT, release_note TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT, updated_by_uid TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m14_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m14_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m14_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m14_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m14_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m14_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m14_inspections_inspection_id ON d_m14_inspections(demo_scope,inspection_id);
--> statement-breakpoint
CREATE INDEX d_m14_inspections_date ON d_m14_inspections(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m14_inspections_lot ON d_m14_inspections(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m14_inspections_status ON d_m14_inspections(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m14_inspections_released_date ON d_m14_inspections(demo_scope,released_date);
--> statement-breakpoint
CREATE INDEX d_m14_part_refs_key ON d_m14_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m14_accounts_ek ON d_m14_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m14_audit_log_at ON d_m14_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m15_jobs (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  job_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, heat_no TEXT,
  from_lot INTEGER NOT NULL DEFAULT 0, basis TEXT, checked INTEGER NOT NULL DEFAULT 0,
  mode TEXT NOT NULL, machine TEXT, operation TEXT, operator TEXT,
  vendor TEXT, challan_no TEXT, sent_date TEXT, expected_date TEXT, received_date TEXT,
  pieces_in INTEGER NOT NULL, pieces_received INTEGER, machined_ok INTEGER, rejected INTEGER, reject_reason TEXT,
  rate REAL, done_date TEXT, status TEXT NOT NULL DEFAULT 'open', notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m15_part_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m15_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m15_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m15_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m15_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m15_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m15_jobs_job_id ON d_m15_jobs(demo_scope,job_id);
--> statement-breakpoint
CREATE INDEX d_m15_jobs_date ON d_m15_jobs(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m15_jobs_lot ON d_m15_jobs(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m15_jobs_status ON d_m15_jobs(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m15_jobs_done_date ON d_m15_jobs(demo_scope,done_date);
--> statement-breakpoint
CREATE INDEX d_m15_part_refs_key ON d_m15_part_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m15_accounts_ek ON d_m15_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m15_audit_log_at ON d_m15_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m16_source_cache (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  source TEXT NOT NULL, connected INTEGER NOT NULL DEFAULT 0,
  data TEXT, count INTEGER NOT NULL DEFAULT 0, from_date TEXT, to_date TEXT,
  synced_at TEXT, tried_at TEXT, error TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_watches (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, note TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL,
  cleared_at TEXT, cleared_by TEXT, clear_note TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_lot_notes (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, note TEXT NOT NULL,
  by_uid TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m16_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m16_source_cache_source ON d_m16_source_cache(demo_scope,source);
--> statement-breakpoint
CREATE INDEX d_m16_watches_lot ON d_m16_watches(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m16_watches_active ON d_m16_watches(demo_scope,active);
--> statement-breakpoint
CREATE INDEX d_m16_lot_notes_lot ON d_m16_lot_notes(demo_scope,lot_key);
--> statement-breakpoint
CREATE INDEX d_m16_accounts_ek ON d_m16_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m16_audit_log_at ON d_m16_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m17_fg_lots (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  fg_lot_id TEXT NOT NULL, date TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  received INTEGER NOT NULL, inspection_id TEXT, casting_lot_id TEXT, from_quality INTEGER NOT NULL DEFAULT 0,
  location TEXT, bin TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'ok', cancel_note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_fg_events (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  fg_lot_id TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, by_name TEXT, at TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_stock_adjustments (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  fg_lot_id TEXT NOT NULL, part_no TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by_uid TEXT, requested_by TEXT, requested_at TEXT,
  decided_by TEXT, decided_at TEXT, decision_note TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_dispatches (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  dispatch_id TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
  customer_id TEXT, customer_name TEXT NOT NULL, from_customer INTEGER NOT NULL DEFAULT 0, ship_to TEXT,
  vehicle_no TEXT, lr_no TEXT, transporter TEXT, invoice_no TEXT, invoice_date TEXT, notes TEXT,
  dispatched_at TEXT, dispatched_by TEXT, cancel_note TEXT, cancelled_at TEXT, cancelled_by TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_dispatch_lines (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  dispatch_id TEXT NOT NULL, line_no INTEGER NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL,
  order_id TEXT, order_line INTEGER, from_order INTEGER NOT NULL DEFAULT 0,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL, pieces INTEGER NOT NULL, notes TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_dispatch_picks (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  dispatch_id TEXT NOT NULL, line_no INTEGER NOT NULL, fg_lot_id TEXT NOT NULL, part_no TEXT NOT NULL,
  pieces INTEGER NOT NULL, status TEXT NOT NULL, date TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_customer_refs (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m17_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m17_fg_lots_fg_lot_id ON d_m17_fg_lots(demo_scope,fg_lot_id);
--> statement-breakpoint
CREATE INDEX d_m17_fg_lots_part ON d_m17_fg_lots(demo_scope,part_key);
--> statement-breakpoint
CREATE INDEX d_m17_fg_lots_inspection ON d_m17_fg_lots(demo_scope,inspection_id);
--> statement-breakpoint
CREATE INDEX d_m17_fg_events_lot ON d_m17_fg_events(demo_scope,fg_lot_id);
--> statement-breakpoint
CREATE INDEX d_m17_stock_adjustments_lot ON d_m17_stock_adjustments(demo_scope,fg_lot_id);
--> statement-breakpoint
CREATE INDEX d_m17_stock_adjustments_status ON d_m17_stock_adjustments(demo_scope,status);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m17_dispatches_dispatch_id ON d_m17_dispatches(demo_scope,dispatch_id);
--> statement-breakpoint
CREATE INDEX d_m17_dispatches_date ON d_m17_dispatches(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m17_dispatches_status ON d_m17_dispatches(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m17_dispatch_lines_dn ON d_m17_dispatch_lines(demo_scope,dispatch_id);
--> statement-breakpoint
CREATE INDEX d_m17_dispatch_lines_date ON d_m17_dispatch_lines(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m17_dispatch_lines_order ON d_m17_dispatch_lines(demo_scope,order_id);
--> statement-breakpoint
CREATE INDEX d_m17_dispatch_picks_dn ON d_m17_dispatch_picks(demo_scope,dispatch_id);
--> statement-breakpoint
CREATE INDEX d_m17_dispatch_picks_lot ON d_m17_dispatch_picks(demo_scope,fg_lot_id);
--> statement-breakpoint
CREATE INDEX d_m17_customer_refs_key ON d_m17_customer_refs(demo_scope,ref_key);
--> statement-breakpoint
CREATE INDEX d_m17_accounts_ek ON d_m17_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m17_audit_log_at ON d_m17_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_m18_assets (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  asset_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, location TEXT NOT NULL,
  make TEXT, model TEXT, serial TEXT, install_date TEXT, criticality TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'running', running_hours REAL, hours_date TEXT, notes TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_asset_hours (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  asset_id TEXT NOT NULL, date TEXT NOT NULL, hours REAL NOT NULL, note TEXT, at TEXT, by_name TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_breakdowns (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  bd_id TEXT NOT NULL, date TEXT NOT NULL, asset_id TEXT NOT NULL, asset_name TEXT,
  start_at TEXT NOT NULL, end_at TEXT, minutes INTEGER, status TEXT NOT NULL DEFAULT 'open',
  cause TEXT NOT NULL, description TEXT, action TEXT, spares TEXT,
  reported_by TEXT, closed_by TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_pm_plans (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  asset_id TEXT NOT NULL, title TEXT NOT NULL, interval_kind TEXT NOT NULL, interval_value INTEGER NOT NULL,
  checklist TEXT NOT NULL, start_date TEXT, start_hours REAL, last_done_date TEXT, last_done_hours REAL,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_work_orders (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  wo_id TEXT NOT NULL, date TEXT NOT NULL, asset_id TEXT NOT NULL, asset_name TEXT, plan_id TEXT, bd_id TEXT,
  kind TEXT NOT NULL, title TEXT NOT NULL, due_date TEXT, due_hours REAL, checklist TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', findings TEXT, minutes_spent INTEGER, hours_at_done REAL,
  started_at TEXT, completed_at TEXT, completed_by TEXT, cancel_note TEXT,
  created_by TEXT, created_at TEXT, updated_at TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_meters (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, unit TEXT NOT NULL,
  location TEXT, multiplier REAL NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_meter_readings (demo_scope TEXT NOT NULL,
  id TEXT NOT NULL, user_id TEXT,
  reading_key TEXT NOT NULL, meter_code TEXT NOT NULL, date TEXT NOT NULL, reading REAL NOT NULL,
  reset INTEGER NOT NULL DEFAULT 0, note TEXT, at TEXT, by_name TEXT
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_accounts (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_profiles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_roles (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_settings (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE d_m18_audit_log (demo_scope TEXT NOT NULL,id TEXT NOT NULL, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE UNIQUE INDEX d_m18_assets_id ON d_m18_assets(demo_scope,asset_id);
--> statement-breakpoint
CREATE INDEX d_m18_asset_hours_asset ON d_m18_asset_hours(demo_scope,asset_id);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m18_breakdowns_id ON d_m18_breakdowns(demo_scope,bd_id);
--> statement-breakpoint
CREATE INDEX d_m18_breakdowns_date ON d_m18_breakdowns(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m18_breakdowns_asset ON d_m18_breakdowns(demo_scope,asset_id);
--> statement-breakpoint
CREATE INDEX d_m18_breakdowns_status ON d_m18_breakdowns(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m18_pm_plans_asset ON d_m18_pm_plans(demo_scope,asset_id);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m18_work_orders_id ON d_m18_work_orders(demo_scope,wo_id);
--> statement-breakpoint
CREATE INDEX d_m18_work_orders_status ON d_m18_work_orders(demo_scope,status);
--> statement-breakpoint
CREATE INDEX d_m18_work_orders_asset ON d_m18_work_orders(demo_scope,asset_id);
--> statement-breakpoint
CREATE INDEX d_m18_work_orders_plan ON d_m18_work_orders(demo_scope,plan_id);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m18_meters_code ON d_m18_meters(demo_scope,code_key);
--> statement-breakpoint
CREATE UNIQUE INDEX d_m18_meter_readings_key ON d_m18_meter_readings(demo_scope,reading_key);
--> statement-breakpoint
CREATE INDEX d_m18_meter_readings_date ON d_m18_meter_readings(demo_scope,date);
--> statement-breakpoint
CREATE INDEX d_m18_accounts_ek ON d_m18_accounts(demo_scope,ek);
--> statement-breakpoint
CREATE INDEX d_m18_audit_log_at ON d_m18_audit_log(demo_scope,at);
--> statement-breakpoint
CREATE TABLE d_hosted_config (demo_scope TEXT NOT NULL,key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(demo_scope,key));
--> statement-breakpoint
CREATE TABLE d_hosted_users (demo_scope TEXT NOT NULL,module TEXT NOT NULL, id TEXT NOT NULL, email TEXT NOT NULL, password_hash TEXT NOT NULL, PRIMARY KEY(demo_scope,module,id), UNIQUE(demo_scope,module,email));
--> statement-breakpoint
CREATE TABLE d_hosted_sessions (demo_scope TEXT NOT NULL,module TEXT NOT NULL, digest TEXT NOT NULL, uid TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(demo_scope,module,digest));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS d_hosted_sessions_uid ON d_hosted_sessions(demo_scope,module,uid);
--> statement-breakpoint
CREATE TABLE d_ops_records (demo_scope TEXT NOT NULL,
 id TEXT NOT NULL, kind TEXT NOT NULL, occurred_on TEXT NOT NULL, reference TEXT NOT NULL,
 data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 created_by TEXT NOT NULL, updated_by TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE INDEX d_ops_records_kind_date ON d_ops_records(demo_scope,kind, occurred_on DESC);
--> statement-breakpoint
CREATE TABLE d_ops_cases (demo_scope TEXT NOT NULL,
 id TEXT NOT NULL, problem_id INTEGER, title TEXT NOT NULL, reference TEXT NOT NULL,
 department TEXT NOT NULL, severity TEXT NOT NULL, assignee TEXT NOT NULL, due_date TEXT NOT NULL,
 status TEXT NOT NULL, description TEXT NOT NULL, containment TEXT NOT NULL, root_cause TEXT NOT NULL,
 corrective_action TEXT NOT NULL, verification TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_by TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE INDEX d_ops_cases_status_due ON d_ops_cases(demo_scope,status, due_date);
--> statement-breakpoint
CREATE TABLE d_ops_audit (demo_scope TEXT NOT NULL,
 id TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL,
 at TEXT NOT NULL, actor TEXT NOT NULL, snapshot TEXT NOT NULL
, PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE INDEX d_ops_audit_entity ON d_ops_audit(demo_scope,entity, entity_id, at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX d_ops_heat_unique ON d_ops_records(demo_scope,occurred_on, lower(trim(reference))) WHERE kind='heat';
--> statement-breakpoint
CREATE TABLE d_suite_members (demo_scope TEXT NOT NULL,
 email TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
, PRIMARY KEY(demo_scope,email));
--> statement-breakpoint
CREATE TABLE d_suite_session_scope (demo_scope TEXT NOT NULL,
 digest TEXT NOT NULL, module TEXT NOT NULL, actor_id TEXT NOT NULL, actor_email TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(demo_scope,digest,module)
);

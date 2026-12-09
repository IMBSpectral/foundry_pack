-- Maintenance & Utilities: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- Every row belongs to the module's system account; all access goes through functions/api.ts.

-- Asset register (AS-####). running_hours = latest running-hours reading (for hours-based maintenance plans).
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY, user_id TEXT,
  asset_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, location TEXT NOT NULL,
  make TEXT, model TEXT, serial TEXT, install_date TEXT, criticality TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'running', running_hours REAL, hours_date TEXT, notes TEXT,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS assets_id ON assets (asset_id);

-- Running-hours readings per asset (history behind assets.running_hours).
CREATE TABLE IF NOT EXISTS asset_hours (
  id TEXT PRIMARY KEY, user_id TEXT,
  asset_id TEXT NOT NULL, date TEXT NOT NULL, hours REAL NOT NULL, note TEXT, at TEXT, by_name TEXT
);
CREATE INDEX IF NOT EXISTS asset_hours_asset ON asset_hours (asset_id);

-- Breakdowns (BD-YYYY-####). date = production date of the start. spares = JSON [{item, qty, uom}].
CREATE TABLE IF NOT EXISTS breakdowns (
  id TEXT PRIMARY KEY, user_id TEXT,
  bd_id TEXT NOT NULL, date TEXT NOT NULL, asset_id TEXT NOT NULL, asset_name TEXT,
  start_at TEXT NOT NULL, end_at TEXT, minutes INTEGER, status TEXT NOT NULL DEFAULT 'open',
  cause TEXT NOT NULL, description TEXT, action TEXT, spares TEXT,
  reported_by TEXT, closed_by TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS breakdowns_id ON breakdowns (bd_id);
CREATE INDEX IF NOT EXISTS breakdowns_date ON breakdowns (date);
CREATE INDEX IF NOT EXISTS breakdowns_asset ON breakdowns (asset_id);
CREATE INDEX IF NOT EXISTS breakdowns_status ON breakdowns (status);

-- Preventive maintenance plans: every N days or N running hours. checklist = JSON list of items.
CREATE TABLE IF NOT EXISTS pm_plans (
  id TEXT PRIMARY KEY, user_id TEXT,
  asset_id TEXT NOT NULL, title TEXT NOT NULL, interval_kind TEXT NOT NULL, interval_value INTEGER NOT NULL,
  checklist TEXT NOT NULL, start_date TEXT, start_hours REAL, last_done_date TEXT, last_done_hours REAL,
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE INDEX IF NOT EXISTS pm_plans_asset ON pm_plans (asset_id);

-- Work orders (WO-YYYY-####): preventive (made from a plan when due) or corrective.
-- checklist = JSON [{item, done, note}].
CREATE TABLE IF NOT EXISTS work_orders (
  id TEXT PRIMARY KEY, user_id TEXT,
  wo_id TEXT NOT NULL, date TEXT NOT NULL, asset_id TEXT NOT NULL, asset_name TEXT, plan_id TEXT, bd_id TEXT,
  kind TEXT NOT NULL, title TEXT NOT NULL, due_date TEXT, due_hours REAL, checklist TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', findings TEXT, minutes_spent INTEGER, hours_at_done REAL,
  started_at TEXT, completed_at TEXT, completed_by TEXT, cancel_note TEXT,
  created_by TEXT, created_at TEXT, updated_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS work_orders_id ON work_orders (wo_id);
CREATE INDEX IF NOT EXISTS work_orders_status ON work_orders (status);
CREATE INDEX IF NOT EXISTS work_orders_asset ON work_orders (asset_id);
CREATE INDEX IF NOT EXISTS work_orders_plan ON work_orders (plan_id);

-- Utility meters: power (kWh), water, compressed air, gas. multiplier = CT/PT or meter factor.
CREATE TABLE IF NOT EXISTS meters (
  id TEXT PRIMARY KEY, user_id TEXT,
  code TEXT NOT NULL, code_key TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, unit TEXT NOT NULL,
  location TEXT, multiplier REAL NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS meters_code ON meters (code_key);

-- Daily meter readings (cumulative). One per meter and production date (reading_key = "CODE|YYYY-MM-DD").
-- reset = 1 when the meter was replaced or rolled over (that day's consumption is unknown).
CREATE TABLE IF NOT EXISTS meter_readings (
  id TEXT PRIMARY KEY, user_id TEXT,
  reading_key TEXT NOT NULL, meter_code TEXT NOT NULL, date TEXT NOT NULL, reading REAL NOT NULL,
  reset INTEGER NOT NULL DEFAULT 0, note TEXT, at TEXT, by_name TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS meter_readings_key ON meter_readings (reading_key);
CREATE INDEX IF NOT EXISTS meter_readings_date ON meter_readings (date);

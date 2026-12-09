-- Finished Goods & Dispatch: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- FG lots (FG-YYYYMMDD-###): accepted pieces received into finished goods. date is the production date of
-- the receipt. from_quality = 1 when taken from Quality's accepted pieces; 0 when typed. status: ok | cancelled.
CREATE TABLE IF NOT EXISTS fg_lots (
  id TEXT PRIMARY KEY, user_id TEXT,
  fg_lot_id TEXT NOT NULL, date TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL,
  received INTEGER NOT NULL, inspection_id TEXT, casting_lot_id TEXT, from_quality INTEGER NOT NULL DEFAULT 0,
  location TEXT, bin TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'ok', cancel_note TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS fg_lots_fg_lot_id ON fg_lots (fg_lot_id);
CREATE INDEX IF NOT EXISTS fg_lots_part ON fg_lots (part_key);
CREATE INDEX IF NOT EXISTS fg_lots_inspection ON fg_lots (inspection_id);
-- Lot history besides receipt, adjustments and picks: moves between locations and bins, cancelled receipts.
CREATE TABLE IF NOT EXISTS fg_events (
  id TEXT PRIMARY KEY, user_id TEXT,
  fg_lot_id TEXT NOT NULL, kind TEXT NOT NULL, note TEXT, by_name TEXT, at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS fg_events_lot ON fg_events (fg_lot_id);
-- Stock adjustments: +/- pieces on a lot with a reason; they count only once approved.
-- status: pending | approved | rejected.
CREATE TABLE IF NOT EXISTS stock_adjustments (
  id TEXT PRIMARY KEY, user_id TEXT,
  fg_lot_id TEXT NOT NULL, part_no TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, note TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by_uid TEXT, requested_by TEXT, requested_at TEXT,
  decided_by TEXT, decided_at TEXT, decision_note TEXT
);
CREATE INDEX IF NOT EXISTS stock_adjustments_lot ON stock_adjustments (fg_lot_id);
CREATE INDEX IF NOT EXISTS stock_adjustments_status ON stock_adjustments (status);
-- Dispatch notes (DN-YYYY-####). status: draft | dispatched | cancelled. date is the dispatch's production date.
CREATE TABLE IF NOT EXISTS dispatches (
  id TEXT PRIMARY KEY, user_id TEXT,
  dispatch_id TEXT NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft',
  customer_id TEXT, customer_name TEXT NOT NULL, from_customer INTEGER NOT NULL DEFAULT 0, ship_to TEXT,
  vehicle_no TEXT, lr_no TEXT, transporter TEXT, invoice_no TEXT, invoice_date TEXT, notes TEXT,
  dispatched_at TEXT, dispatched_by TEXT, cancel_note TEXT, cancelled_at TEXT, cancelled_by TEXT,
  created_at TEXT, created_by TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS dispatches_dispatch_id ON dispatches (dispatch_id);
CREATE INDEX IF NOT EXISTS dispatches_date ON dispatches (date);
CREATE INDEX IF NOT EXISTS dispatches_status ON dispatches (status);
-- Lines of a dispatch note: an order line (or a typed part) and the pieces sent. status copies the note's.
CREATE TABLE IF NOT EXISTS dispatch_lines (
  id TEXT PRIMARY KEY, user_id TEXT,
  dispatch_id TEXT NOT NULL, line_no INTEGER NOT NULL, date TEXT NOT NULL, status TEXT NOT NULL,
  order_id TEXT, order_line INTEGER, from_order INTEGER NOT NULL DEFAULT 0,
  part_no TEXT NOT NULL, part_key TEXT NOT NULL, pieces INTEGER NOT NULL, notes TEXT
);
CREATE INDEX IF NOT EXISTS dispatch_lines_dn ON dispatch_lines (dispatch_id);
CREATE INDEX IF NOT EXISTS dispatch_lines_date ON dispatch_lines (date);
CREATE INDEX IF NOT EXISTS dispatch_lines_order ON dispatch_lines (order_id);
-- FG lots picked for a dispatch line. Draft picks reserve stock; dispatched picks take it out.
CREATE TABLE IF NOT EXISTS dispatch_picks (
  id TEXT PRIMARY KEY, user_id TEXT,
  dispatch_id TEXT NOT NULL, line_no INTEGER NOT NULL, fg_lot_id TEXT NOT NULL, part_no TEXT NOT NULL,
  pieces INTEGER NOT NULL, status TEXT NOT NULL, date TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS dispatch_picks_dn ON dispatch_picks (dispatch_id);
CREATE INDEX IF NOT EXISTS dispatch_picks_lot ON dispatch_picks (fg_lot_id);
-- Local copy of customers from Customer & Order (kit masters.ts).
CREATE TABLE IF NOT EXISTS customer_refs (id TEXT PRIMARY KEY, user_id TEXT, ref_key TEXT NOT NULL, ref TEXT NOT NULL, data TEXT, gone INTEGER NOT NULL DEFAULT 0, synced_at TEXT);
CREATE INDEX IF NOT EXISTS customer_refs_key ON customer_refs (ref_key);

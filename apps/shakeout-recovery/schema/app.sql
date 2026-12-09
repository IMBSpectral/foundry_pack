-- Shakeout & Recovery: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- A Casting Lot is one part line of one pour record (a pair pattern gives one lot per part).
-- lot_key = "POURID|PARTNO" (upper case) so each pour line gets one lot only.
CREATE TABLE IF NOT EXISTS casting_lots (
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
CREATE UNIQUE INDEX IF NOT EXISTS casting_lots_lot_id ON casting_lots (lot_id);
CREATE UNIQUE INDEX IF NOT EXISTS casting_lots_lot_key ON casting_lots (lot_key);
CREATE INDEX IF NOT EXISTS casting_lots_date ON casting_lots (date);
CREATE INDEX IF NOT EXISTS casting_lots_pour_date ON casting_lots (pour_date);
CREATE INDEX IF NOT EXISTS casting_lots_part ON casting_lots (part_key);

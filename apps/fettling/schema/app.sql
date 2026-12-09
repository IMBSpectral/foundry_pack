-- Fettling & Shot Blasting: the module's own tables (the kit's tables are in functions/_kit/schema.sql).
-- One fettling record = work done on part of a casting lot (pieces in → cleaned + rejected; the rest still in work).
-- lot_key is the lot ID in upper case, so pieces taken from a lot can be added up.
CREATE TABLE IF NOT EXISTS fettling_records (
  id TEXT PRIMARY KEY, user_id TEXT,
  record_id TEXT NOT NULL, date TEXT NOT NULL,
  lot_id TEXT NOT NULL, lot_key TEXT NOT NULL, part_no TEXT NOT NULL, part_key TEXT NOT NULL, heat_no TEXT,
  from_recovery INTEGER NOT NULL DEFAULT 0,
  pieces_in INTEGER NOT NULL, cleaned_pieces INTEGER NOT NULL DEFAULT 0, rejected_pieces INTEGER NOT NULL DEFAULT 0, rejects TEXT,
  operations TEXT NOT NULL, shot_machine TEXT, shot_cycle TEXT,
  operator TEXT, workstation TEXT, start_at TEXT, end_at TEXT, notes TEXT,
  created_by TEXT, created_by_name TEXT, created_at TEXT, updated_at TEXT, updated_by TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS fettling_records_record_id ON fettling_records (record_id);
CREATE INDEX IF NOT EXISTS fettling_records_date ON fettling_records (date);
CREATE INDEX IF NOT EXISTS fettling_records_lot ON fettling_records (lot_key);

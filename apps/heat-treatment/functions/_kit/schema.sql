-- GENERATED from kit/functions/_kit/schema.sql by scripts/sync-kit.mjs. Edit kit/, not this copy.
-- Foundry module kit: tables every module has. Copied into each app by scripts/sync-kit.mjs.
-- Every table has user_id: rows belong to the module's system account and the policy is "owner",
-- so only the module's server function can read or write them.
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, alias TEXT NOT NULL, salt TEXT NOT NULL, ek TEXT NOT NULL, ec TEXT NOT NULL, ph TEXT NOT NULL, sig TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS accounts_ek ON accounts (ek);
CREATE TABLE IF NOT EXISTS profiles (id TEXT PRIMARY KEY, user_id TEXT, uid TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS roles (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, user_id TEXT, key TEXT NOT NULL, value TEXT NOT NULL, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (id TEXT PRIMARY KEY, user_id TEXT, at TEXT NOT NULL, uid TEXT, who TEXT, action TEXT NOT NULL, ref TEXT, detail TEXT, sig TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS audit_log_at ON audit_log (at);

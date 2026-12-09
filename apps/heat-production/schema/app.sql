-- Heat Production tables, written from the code (src/lib/store.tsx, src/lib/lunch.ts, src/lib/auth.tsx,
-- src/components/ops/*, functions/auth.ts) for new installs and local tests.
-- Times are the plant's wall clock with no time zone. The production day runs 07:00 to 07:00.

-- One row per furnace per hour. ts = "YYYY-MM-DDTHH:00"; furnace = F1..F4; heat_code = heat number ("H-4001"),
-- empty when the hour made no heat; heats = 0 or 1; hours = furnace-hours (target 1 heat per furnace-hour);
-- part_no = "A | B" for several parts; stop_min and reason are filled when no heat was made.
CREATE TABLE IF NOT EXISTS heat_entries (
  id TEXT PRIMARY KEY, user_id TEXT,
  ts TEXT NOT NULL, furnace TEXT NOT NULL, heat_code TEXT, part_no TEXT,
  heats INTEGER, hours INTEGER, moulds INTEGER, stop_min INTEGER, reason TEXT, note TEXT
);
CREATE INDEX IF NOT EXISTS heat_entries_ts ON heat_entries (ts, furnace);
-- Lining / patching of a furnace. kind = lining | patching; start and "end" = "YYYY-MM-DDTHH:mm"; "end" is null while it is going on.
CREATE TABLE IF NOT EXISTS heat_maint (id TEXT PRIMARY KEY, user_id TEXT, furnace TEXT NOT NULL, kind TEXT NOT NULL, "start" TEXT NOT NULL, "end" TEXT);
-- Lunch slots chosen for one production day (slots = JSON list of slot numbers, slot 0 = 07:00-08:00). No row = default slot 5.
CREATE TABLE IF NOT EXISTS heat_lunch (id TEXT PRIMARY KEY, user_id TEXT, day TEXT NOT NULL, slots TEXT NOT NULL);
-- Access: role per login email, and what each role may do on each page (1 = allowed).
CREATE TABLE IF NOT EXISTS user_roles (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, role TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS role_permissions (
  id TEXT PRIMARY KEY, user_id TEXT, role TEXT NOT NULL, page TEXT NOT NULL,
  can_create INTEGER NOT NULL DEFAULT 0, can_read INTEGER NOT NULL DEFAULT 0, can_update INTEGER NOT NULL DEFAULT 0, can_delete INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS user_shifts (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, shift TEXT NOT NULL);
-- Managed logins (functions/auth.ts): pw_mac = HMAC of the password with ROLE_SIGNING_KEY; plat_email = the internal
-- platform account (<id>@app.local) whose password is derived from the same secret.
CREATE TABLE IF NOT EXISTS app_users (id TEXT PRIMARY KEY, user_id TEXT, email TEXT NOT NULL, name TEXT, pw_mac TEXT NOT NULL, plat_email TEXT NOT NULL);

-- Access: the browser reads and writes heat_entries, heat_maint, heat_lunch, user_roles, role_permissions and
-- user_shifts directly under the signed-in user's own session (src/lib/store.tsx, lunch.ts, auth.tsx, ops/Shifts.tsx,
-- ops/UsersAccess.tsx), and the Users page lists app_users directly. The server functions (auth.ts, summary.ts) use an
-- internal service login, which is also just a signed-in user. So every table must be readable and writable by
-- signed-in users; what each person may do is enforced by the app (role_permissions) and, for logins, by auth.ts.
-- Tightening any of these to an owner-only policy would break the screens that use them.
-- policy: heat_entries read=authenticated write=authenticated
-- policy: heat_maint read=authenticated write=authenticated
-- policy: heat_lunch read=authenticated write=authenticated
-- policy: user_roles read=authenticated write=authenticated
-- policy: role_permissions read=authenticated write=authenticated
-- policy: user_shifts read=authenticated write=authenticated
-- policy: app_users read=authenticated write=authenticated
-- Note: role_permissions starts empty here. A new install needs its rows (role x page) and a first admin in user_roles
-- before anyone can use the screens.

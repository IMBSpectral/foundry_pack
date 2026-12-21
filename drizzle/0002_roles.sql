CREATE TABLE IF NOT EXISTS suite_members (
 email TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS suite_session_scope (
 digest TEXT NOT NULL, module TEXT NOT NULL, actor_id TEXT NOT NULL, actor_email TEXT NOT NULL, role TEXT NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(digest,module)
);

CREATE TABLE IF NOT EXISTS d_suite_write_lease (demo_scope TEXT NOT NULL,id TEXT NOT NULL,token TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS d_suite_write_guard (demo_scope TEXT NOT NULL,id TEXT NOT NULL,PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS d_suite_write_audit (demo_scope TEXT NOT NULL,id TEXT NOT NULL,actor_email TEXT NOT NULL,role TEXT NOT NULL,route TEXT NOT NULL,method TEXT NOT NULL,started_at TEXT NOT NULL,finished_at TEXT,status INTEGER,PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS d_suite_heat_change_audit (demo_scope TEXT NOT NULL,id TEXT NOT NULL,actor_email TEXT NOT NULL,stamp TEXT NOT NULL,changed_at TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL,PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS d_suite_heat_baseline (demo_scope TEXT NOT NULL,id TEXT NOT NULL,counters TEXT NOT NULL,evidence TEXT NOT NULL,changed_at TEXT NOT NULL,changed_by TEXT NOT NULL,PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS d_suite_heat_baseline_audit (demo_scope TEXT NOT NULL,id TEXT NOT NULL,counters TEXT NOT NULL,evidence TEXT NOT NULL,changed_at TEXT NOT NULL,changed_by TEXT NOT NULL,PRIMARY KEY(demo_scope,id));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS d_suite_sso_used (demo_scope TEXT NOT NULL,nonce TEXT NOT NULL,expires INTEGER NOT NULL,PRIMARY KEY(demo_scope,nonce));

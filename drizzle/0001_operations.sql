CREATE TABLE ops_records (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL, occurred_on TEXT NOT NULL, reference TEXT NOT NULL,
 data TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 created_by TEXT NOT NULL, updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX ops_records_kind_date ON ops_records(kind, occurred_on DESC);
--> statement-breakpoint
CREATE TABLE ops_cases (
 id TEXT PRIMARY KEY, problem_id INTEGER, title TEXT NOT NULL, reference TEXT NOT NULL,
 department TEXT NOT NULL, severity TEXT NOT NULL, assignee TEXT NOT NULL, due_date TEXT NOT NULL,
 status TEXT NOT NULL, description TEXT NOT NULL, containment TEXT NOT NULL, root_cause TEXT NOT NULL,
 corrective_action TEXT NOT NULL, verification TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, created_by TEXT NOT NULL, updated_by TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX ops_cases_status_due ON ops_cases(status, due_date);
--> statement-breakpoint
CREATE TABLE ops_audit (
 id TEXT PRIMARY KEY, entity TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL,
 at TEXT NOT NULL, actor TEXT NOT NULL, snapshot TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX ops_audit_entity ON ops_audit(entity, entity_id, at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX ops_heat_unique ON ops_records(occurred_on, lower(trim(reference))) WHERE kind='heat';

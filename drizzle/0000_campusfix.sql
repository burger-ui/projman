CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT,
  role TEXT NOT NULL CHECK (role IN ('reporter', 'faculty', 'staff', 'maintenance', 'admin')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  demo INTEGER NOT NULL DEFAULT 0 CHECK (demo IN (0, 1)),
  auth_version INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  auth_version INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX sessions_expiration ON sessions (expires_at);
--> statement-breakpoint
CREATE TABLE login_attempts (
  email TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  location TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Submitted', 'Assigned', 'In Progress', 'Resolved')),
  priority TEXT NOT NULL CHECK (priority IN ('Low', 'Normal', 'High', 'Urgent')),
  reporter_id TEXT NOT NULL REFERENCES users(id),
  assignee_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  resolved_at TEXT,
  resolution TEXT,
  photo_type TEXT,
  version INTEGER NOT NULL DEFAULT 0,
  last_change TEXT,
  CHECK ((status = 'Submitted') = (assignee_id IS NULL)),
  CHECK ((status = 'Resolved') = (resolved_at IS NOT NULL AND resolution IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX reports_by_reporter ON reports (reporter_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX reports_by_assignee ON reports (assignee_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX reports_by_date ON reports (created_at DESC);
--> statement-breakpoint
CREATE TABLE history (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES reports(id),
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_name TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  UNIQUE (report_id, sequence)
);

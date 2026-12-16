DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE missions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_text TEXT NOT NULL,
  mode TEXT NOT NULL,
  status TEXT NOT NULL,
  final_result TEXT,
  error TEXT,
  task_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  finished_at INTEGER
);
--> statement-breakpoint
CREATE TABLE steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id INTEGER NOT NULL,
  member TEXT NOT NULL,
  role TEXT NOT NULL,
  task_text TEXT,
  status TEXT NOT NULL,
  result TEXT,
  sort INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER
);
--> statement-breakpoint
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mission_id INTEGER,
  member TEXT,
  kind TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

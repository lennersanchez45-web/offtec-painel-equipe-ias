ALTER TABLE missions ADD COLUMN scheduled_id INTEGER;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN project_memory TEXT;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN theme TEXT NOT NULL DEFAULT 'oscuro';
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN schedule_daily_limit INTEGER NOT NULL DEFAULT 3;
--> statement-breakpoint
CREATE TABLE scheduled_missions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_text TEXT NOT NULL,
  mode TEXT NOT NULL,
  debate INTEGER NOT NULL DEFAULT 0,
  frequency TEXT NOT NULL,
  next_run_at INTEGER NOT NULL,
  last_run_at INTEGER,
  last_mission_id INTEGER,
  last_note TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

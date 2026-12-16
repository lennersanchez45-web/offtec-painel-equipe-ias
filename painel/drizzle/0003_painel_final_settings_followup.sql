ALTER TABLE missions ADD COLUMN parent_id INTEGER;
--> statement-breakpoint
CREATE TABLE settings (
  id INTEGER PRIMARY KEY,
  owner_name TEXT,
  chatgpt_ready INTEGER NOT NULL DEFAULT 0,
  gemini_ready INTEGER NOT NULL DEFAULT 0,
  deepseek_ready INTEGER NOT NULL DEFAULT 0,
  onboarded_at INTEGER,
  updated_at INTEGER NOT NULL
);

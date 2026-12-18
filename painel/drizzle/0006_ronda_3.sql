CREATE TABLE conversations (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  title text NOT NULL,
  memory text,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
INSERT INTO conversations (id, title, memory, created_at, updated_at)
SELECT 1, 'Conversación general', (SELECT project_memory FROM settings WHERE id = 1), CAST(strftime('%s','now') AS integer) * 1000, CAST(strftime('%s','now') AS integer) * 1000;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN conversation_id integer;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN favorite integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN response_length text DEFAULT 'normal' NOT NULL;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN tone text DEFAULT 'simple' NOT NULL;
--> statement-breakpoint
UPDATE missions SET conversation_id = 1 WHERE conversation_id IS NULL;
--> statement-breakpoint
ALTER TABLE scheduled_missions ADD COLUMN conversation_id integer;
--> statement-breakpoint
ALTER TABLE scheduled_missions ADD COLUMN response_length text DEFAULT 'normal' NOT NULL;
--> statement-breakpoint
ALTER TABLE scheduled_missions ADD COLUMN tone text DEFAULT 'simple' NOT NULL;
--> statement-breakpoint
UPDATE scheduled_missions SET conversation_id = 1 WHERE conversation_id IS NULL;

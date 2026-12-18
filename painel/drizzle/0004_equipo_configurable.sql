ALTER TABLE missions ADD COLUMN debate INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN summary TEXT;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN attachment_name TEXT;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN attachment_type TEXT;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN attachment_data TEXT;
--> statement-breakpoint
ALTER TABLE missions ADD COLUMN attachment_text TEXT;
--> statement-breakpoint
ALTER TABLE settings ADD COLUMN members_json TEXT;

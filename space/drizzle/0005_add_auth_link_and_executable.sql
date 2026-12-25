ALTER TABLE connections ADD COLUMN auth_link text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE connections ADD COLUMN executable integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE connections ADD COLUMN executable_at integer;

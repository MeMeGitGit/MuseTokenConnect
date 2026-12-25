ALTER TABLE connections ADD COLUMN key_prefix TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE connections ADD COLUMN key_suffix TEXT NOT NULL DEFAULT '';

ALTER TABLE connections ADD COLUMN token_stored INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
UPDATE connections SET token_stored = 1 WHERE executable = 1;

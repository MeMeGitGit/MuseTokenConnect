ALTER TABLE connections ADD COLUMN health_status TEXT NOT NULL DEFAULT 'unknown';
--> statement-breakpoint
ALTER TABLE connections ADD COLUMN last_checked_at INTEGER;

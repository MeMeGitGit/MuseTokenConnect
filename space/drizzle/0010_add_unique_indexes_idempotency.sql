DELETE FROM pending_ops WHERE status = 'pending' AND connection_id IS NOT NULL AND id NOT IN (SELECT MIN(id) FROM pending_ops WHERE status = 'pending' AND connection_id IS NOT NULL GROUP BY type, connection_id);
--> statement-breakpoint
DELETE FROM repo_snapshots WHERE id NOT IN (SELECT MAX(id) FROM repo_snapshots GROUP BY connection_id, repo);
--> statement-breakpoint
CREATE UNIQUE INDEX pending_ops_pending_unique ON pending_ops (type, connection_id) WHERE status = 'pending' AND connection_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX repo_snapshots_connection_repo_unique ON repo_snapshots (connection_id, repo);

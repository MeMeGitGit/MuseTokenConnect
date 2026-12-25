CREATE TABLE repo_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  connection_id INTEGER NOT NULL,
  connection_name TEXT NOT NULL DEFAULT '',
  repo TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT '',
  file_count INTEGER NOT NULL DEFAULT 0,
  truncated INTEGER NOT NULL DEFAULT 0,
  files_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
);

CREATE TABLE official_connections (
  id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
  name text NOT NULL,
  account text DEFAULT '' NOT NULL,
  description text DEFAULT '' NOT NULL,
  connected_date text DEFAULT '' NOT NULL,
  created_at integer NOT NULL,
  updated_at integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX official_connections_name_unique ON official_connections (name);

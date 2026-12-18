DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  mem_used_pct REAL NOT NULL,
  load1 REAL NOT NULL,
  load_per_core REAL NOT NULL,
  cpu_pct REAL,
  disk_used_pct REAL NOT NULL,
  uptime_sec INTEGER NOT NULL
);

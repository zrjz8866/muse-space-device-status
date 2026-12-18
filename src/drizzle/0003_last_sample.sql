CREATE TABLE last_sample (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  cpu_idle INTEGER NOT NULL,
  cpu_total INTEGER NOT NULL,
  net_rx INTEGER,
  net_tx INTEGER
);

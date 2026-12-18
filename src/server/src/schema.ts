import { integer, real, sqliteTable } from "drizzle-orm/sqlite-core";

// One row per minute at most, recorded by getStatus while the page is open.
// Pruned to the last 7 days on write.
export const snapshots = sqliteTable("snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  ts: integer("ts").notNull(), // epoch ms
  memUsedPct: real("mem_used_pct").notNull(),
  load1: real("load1").notNull(),
  loadPerCore: real("load_per_core").notNull(),
  cpuPct: real("cpu_pct"),
  diskUsedPct: real("disk_used_pct").notNull(),
  uptimeSec: integer("uptime_sec").notNull(),
});

// Single-row (id=1) previous raw counters, so CPU busy % and network rates
// can be computed across separate action invocations.
export const lastSample = sqliteTable("last_sample", {
  id: integer("id").primaryKey(),
  ts: integer("ts").notNull(),
  cpuIdle: integer("cpu_idle").notNull(),
  cpuTotal: integer("cpu_total").notNull(),
  netRx: integer("net_rx"),
  netTx: integer("net_tx"),
});

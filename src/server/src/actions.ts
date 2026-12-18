// Muse专用机状态 — live machine status via the privileged readMachine
// contract, plus a throttled per-minute snapshot history in ctx.db.
// No hostname, IPs, or network interface names leave the server.

import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { asc, desc, gte, lt } from "drizzle-orm";
import { contracts } from "@space/privileged";
import * as schema from "./schema";

const level = z.enum(["ok", "warn", "alert"]);
type Level = z.infer<typeof level>;

function levelFor(value: number, warn: number, alert: number): Level {
  if (value >= alert) return "alert";
  if (value >= warn) return "warn";
  return "ok";
}
const rank: Record<Level, number> = { ok: 0, warn: 1, alert: 2 };
function worst(...levels: Level[]): Level {
  return levels.reduce((a, b) => (rank[b] > rank[a] ? b : a), "ok" as Level);
}


const statusResponse = z.object({
  checkedAt: z.number(),
  verdict: z.object({ level, headline: z.string(), detail: z.string() }),
  memory: z.object({
    totalBytes: z.number(),
    availableBytes: z.number(),
    usedPct: z.number(),
    level,
  }),
  cpu: z.object({
    cores: z.number(),
    model: z.string(),
    busyPct: z.number().nullable(),
    load1: z.number(),
    load5: z.number(),
    load15: z.number(),
    loadPerCore: z.number(),
    level,
  }),
  disk: z.object({
    totalBytes: z.number(),
    freeBytes: z.number(),
    usedPct: z.number(),
    level,
  }),
  rootDisk: z
    .object({ totalBytes: z.number(), freeBytes: z.number(), usedPct: z.number() })
    .nullable(),
  network: z.object({
    rxBytesPerSec: z.number().nullable(),
    txBytesPerSec: z.number().nullable(),
  }),
  machine: z.object({
    platform: z.string(),
    arch: z.string(),
    kernel: z.string(),
    uptimeSec: z.number(),
    spacesCount: z.number().nullable(),
    processRssBytes: z.number(),
  }),
  history: z.array(
    z.object({
      ts: z.number(),
      memUsedPct: z.number(),
      loadPerCore: z.number(),
      cpuPct: z.number().nullable(),
    }),
  ),
});

export const Actions = {
  getStatus: defineAction({
    description:
      "Reads the Muse dedicated machine's live status (memory, CPU load, disk, network rate, uptime) and returns it with the last 24h of per-minute snapshots.",
    request: z.object({}),
    response: statusResponse,
    privileged: [contracts.readMachine],
    async handler(ctx): Promise<z.infer<typeof statusResponse>> {
      const now = Date.now();
      const m = await ctx.executePrivileged(contracts.readMachine, { spaceDir: ctx.spaceDir });

      const memUsedPct = ((m.totalMem - m.availableMem) / m.totalMem) * 100;
      const memLevel = levelFor(memUsedPct, 85, 95);
      const loadPerCore = m.load1 / m.cores;
      const cpuLevel = levelFor(loadPerCore, 1.0, 2.0);

      // Deltas against the previous poll's raw counters (stored in DB,
      // since each invocation may be a fresh process). Stale (>10 min,
      // e.g. machine rebooted) or backwards counters yield null, not junk.
      const db = ctx.db<typeof schema>();
      const [prev] = await db.select().from(schema.lastSample).limit(1);
      let busyPct: number | null = null;
      let rxRate: number | null = null;
      let txRate: number | null = null;
      if (prev && now > prev.ts && now - prev.ts <= 600_000) {
        const dTotal = m.cpuTotal - prev.cpuTotal;
        const dIdle = m.cpuIdle - prev.cpuIdle;
        if (dTotal > 0 && dIdle >= 0) {
          busyPct = Math.min(100, Math.max(0, (1 - dIdle / dTotal) * 100));
        }
        if (m.netRx !== null && m.netTx !== null && prev.netRx !== null && prev.netTx !== null) {
          const secs = (now - prev.ts) / 1000;
          if (m.netRx >= prev.netRx) rxRate = (m.netRx - prev.netRx) / secs;
          if (m.netTx >= prev.netTx) txRate = (m.netTx - prev.netTx) / secs;
        }
      }
      await db
        .insert(schema.lastSample)
        .values({ id: 1, ts: now, cpuIdle: m.cpuIdle, cpuTotal: m.cpuTotal, netRx: m.netRx, netTx: m.netTx })
        .onConflictDoUpdate({
          target: schema.lastSample.id,
          set: { ts: now, cpuIdle: m.cpuIdle, cpuTotal: m.cpuTotal, netRx: m.netRx, netTx: m.netTx },
        });

      const home = m.homeDisk ?? { total: 0, free: 0 };
      const diskUsedPct = home.total > 0 ? ((home.total - home.free) / home.total) * 100 : 0;
      const diskLevel = levelFor(diskUsedPct, 80, 90);

      const overall = worst(memLevel, cpuLevel, diskLevel);
      const reasons: string[] = [];
      if (memLevel !== "ok") reasons.push(`内存已用 ${memUsedPct.toFixed(0)}%`);
      if (cpuLevel !== "ok") reasons.push(`负载 ${m.load1.toFixed(2)}（每核 ${loadPerCore.toFixed(2)}）`);
      if (diskLevel !== "ok") reasons.push(`磁盘已用 ${diskUsedPct.toFixed(0)}%`);
      const headline = overall === "ok" ? "运行正常" : overall === "warn" ? "有点吃紧" : "需要留意";
      const detail =
        reasons.length > 0
          ? reasons.join(" · ")
          : `内存 ${memUsedPct.toFixed(0)}% · 负载 ${m.load1.toFixed(2)} · 磁盘 ${diskUsedPct.toFixed(0)}%，都在健康区间`;

      // Snapshot history: at most one row a minute, pruned to 7 days.
      const [latest] = await db
        .select()
        .from(schema.snapshots)
        .orderBy(desc(schema.snapshots.ts))
        .limit(1);
      if (!latest || now - latest.ts >= 60_000) {
        await db.insert(schema.snapshots).values({
          ts: now,
          memUsedPct,
          load1: m.load1,
          loadPerCore,
          cpuPct: busyPct,
          diskUsedPct,
          uptimeSec: m.uptimeSec,
        });
        await db.delete(schema.snapshots).where(lt(schema.snapshots.ts, now - 7 * 24 * 3600_000));
      }
      const rows = await db
        .select()
        .from(schema.snapshots)
        .where(gte(schema.snapshots.ts, now - 24 * 3600_000))
        .orderBy(asc(schema.snapshots.ts));

      return {
        checkedAt: now,
        verdict: { level: overall, headline, detail },
        memory: {
          totalBytes: m.totalMem,
          availableBytes: m.availableMem,
          usedPct: memUsedPct,
          level: memLevel,
        },
        cpu: {
          cores: m.cores,
          model: m.cpuModel,
          busyPct,
          load1: m.load1,
          load5: m.load5,
          load15: m.load15,
          loadPerCore,
          level: cpuLevel,
        },
        disk: { totalBytes: home.total, freeBytes: home.free, usedPct: diskUsedPct, level: diskLevel },
        rootDisk: m.rootDisk
          ? {
              totalBytes: m.rootDisk.total,
              freeBytes: m.rootDisk.free,
              usedPct: ((m.rootDisk.total - m.rootDisk.free) / m.rootDisk.total) * 100,
            }
          : null,
        network: { rxBytesPerSec: rxRate, txBytesPerSec: txRate },
        machine: {
          platform: m.platform,
          arch: m.arch,
          kernel: m.kernel,
          uptimeSec: m.uptimeSec,
          spacesCount: m.spacesCount,
          processRssBytes: m.processRssBytes,
        },
        history: rows.map((r) => ({
          ts: r.ts,
          memUsedPct: r.memUsedPct,
          loadPerCore: r.loadPerCore,
          cpuPct: r.cpuPct,
        })),
      };
    },
  }),
} satisfies ActionsModule;

// Host-only machine reads. Actions reach this only through the privileged
// contract descriptors; nothing here is imported by action-reachable code.

import { definePrivilegedContracts, definePrivilegedHandlers, z } from "@hatch/space-sdk";
import os from "node:os";
import fs from "node:fs";

export const contracts = definePrivilegedContracts({
  readMachine: {
    request: z.object({ spaceDir: z.string() }),
    response: z.object({
      totalMem: z.number(), availableMem: z.number(), cores: z.number(), cpuModel: z.string(),
      load1: z.number(), load5: z.number(), load15: z.number(), cpuIdle: z.number(), cpuTotal: z.number(),
      netRx: z.number().nullable(), netTx: z.number().nullable(),
      homeDisk: z.object({ total: z.number(), free: z.number() }).nullable(),
      rootDisk: z.object({ total: z.number(), free: z.number() }).nullable(),
      platform: z.string(), arch: z.string(), kernel: z.string(), uptimeSec: z.number(),
      spacesCount: z.number().nullable(), processRssBytes: z.number(),
    }),
  },
});

function memAvailable(): number | null {
  try {
    const text = fs.readFileSync("/proc/meminfo", "utf8");
    const match = text.match(/^MemAvailable:\s+(\d+)\s+kB/m);
    return match?.[1] ? Number(match[1]) * 1024 : null;
  } catch {
    return null;
  }
}

function diskOf(path: string): { total: number; free: number } | null {
  try {
    const s = fs.statfsSync(path);
    const total = s.blocks * s.bsize;
    if (total <= 0) return null;
    return { total, free: s.bavail * s.bsize };
  } catch {
    return null;
  }
}

function netSample(): { rx: number; tx: number } | null {
  try {
    const text = fs.readFileSync("/proc/net/dev", "utf8");
    let rx = 0;
    let tx = 0;
    for (const line of text.split("\n").slice(2)) {
      const [iface, rest] = line.split(":");
      if (!iface || !rest || iface.trim() === "lo") continue;
      const fields = rest.trim().split(/\s+/).map(Number);
      rx += fields[0] ?? 0;
      tx += fields[8] ?? 0;
    }
    return { rx, tx };
  } catch {
    return null;
  }
}

function countSpaces(spaceDir: string): number | null {
  // The spaces root is both spaceDir's parent and ~/workspace/ts-spaces in
  // production; sandbox copies isolate each, so take the larger count.
  const candidates = [
    spaceDir.replace(/\/[^/]+\/?$/, ""),
    `${os.homedir()}/workspace/ts-spaces`,
  ];
  let best: number | null = null;
  for (const dir of candidates) {
    try {
      const n = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).length;
      if (best === null || n > best) best = n;
    } catch {
      // try next candidate
    }
  }
  return best;
}

export default definePrivilegedHandlers(contracts, {
  readMachine: async ({ spaceDir }) => {
    const cpus = os.cpus();
    let cpuIdle = 0;
    let cpuTotal = 0;
    for (const cpu of cpus) {
      const t = cpu.times;
      cpuIdle += t.idle;
      cpuTotal += t.user + t.nice + t.sys + t.idle + t.irq;
    }
    const [load1 = 0, load5 = 0, load15 = 0] = os.loadavg();
    const net = netSample();
    return {
      totalMem: os.totalmem(),
      availableMem: memAvailable() ?? os.freemem(),
      cores: Math.max(1, cpus.length),
      cpuModel: cpus[0]?.model?.trim() ?? "未知",
      load1,
      load5,
      load15,
      cpuIdle,
      cpuTotal,
      netRx: net?.rx ?? null,
      netTx: net?.tx ?? null,
      homeDisk: diskOf(spaceDir),
      rootDisk: diskOf("/"),
      platform: os.platform(),
      arch: os.arch(),
      kernel: os.release(),
      uptimeSec: Math.floor(os.uptime()),
      spacesCount: countSpaces(spaceDir),
      processRssBytes: process.memoryUsage().rss,
    };
  },
});

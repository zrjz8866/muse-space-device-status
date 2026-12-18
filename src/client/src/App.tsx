import { useQuery } from "@tanstack/react-query";
import { SafeAreaTopScrim } from "@hatch/space-sdk/client";
import { api, type ApiResponse } from "./api";
import { fmtBytes, fmtClock, fmtRate, fmtUptime, levelColor, type Level } from "./format";

type Status = ApiResponse<typeof api, "getStatus">;

export function useStatus(refetchMs = 5000) {
  return useQuery({
    queryKey: ["machine-status"],
    queryFn: () => api.getStatus({}),
    refetchInterval: refetchMs,
  });
}

function Ring({ pct, level, label, sub }: { pct: number; level: Level; label: string; sub: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const filled = Math.min(100, Math.max(0, pct)) / 100;
  return (
    <div className="relative h-32 w-32 shrink-0" role="img" aria-label={`${label} ${pct.toFixed(0)}%，${sub}`}>
      <svg viewBox="0 0 128 128" className="h-full w-full -rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" stroke="var(--border)" strokeWidth="11" />
        <circle
          cx="64"
          cy="64"
          r={r}
          fill="none"
          stroke={levelColor[level]}
          strokeWidth="11"
          strokeLinecap="round"
          strokeDasharray={`${c * filled} ${c}`}
          style={{ transition: "stroke-dasharray 0.8s ease, stroke 0.4s ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="mono text-3xl font-semibold text-[var(--text)]">{pct.toFixed(0)}%</span>
        <span className="text-xs text-[var(--dim)]">{label}</span>
      </div>
    </div>
  );
}

function Bar({ pct, level }: { pct: number; level: Level }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--border)]" aria-hidden="true">
      <div
        className="h-full rounded-full"
        style={{
          width: `${Math.min(100, Math.max(0, pct))}%`,
          background: levelColor[level],
          transition: "width 0.8s ease",
        }}
      />
    </div>
  );
}

function Metric({
  title,
  value,
  sub,
  pct,
  level,
}: {
  title: string;
  value: string;
  sub: string;
  pct: number;
  level: Level;
}) {
  return (
    <section className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-medium text-[var(--dim)]">{title}</h2>
        <span className="mono text-xl font-semibold text-[var(--text)]">{value}</span>
      </div>
      <div className="mt-3">
        <Bar pct={pct} level={level} />
      </div>
      <p className="mono mt-2 text-xs leading-relaxed text-[var(--dim)]">{sub}</p>
    </section>
  );
}

function HistoryChart({ history }: { history: Status["history"] }) {
  const w = 640;
  const h = 160;
  const pad = 8;
  if (history.length < 2) {
    return (
      <p className="py-6 text-center text-sm text-[var(--dim)]">
        趋势记录刚开始攒（已记 {history.length} 个点，每分钟一个），开着这个页面过几分钟再看。
      </p>
    );
  }
  const t0 = history[0]?.ts ?? 0;
  const t1 = history[history.length - 1]?.ts ?? t0 + 1;
  const x = (ts: number) => pad + ((ts - t0) / Math.max(1, t1 - t0)) * (w - pad * 2);
  const yMem = (pct: number) => h - pad - (Math.min(100, pct) / 100) * (h - pad * 2);
  const yLoad = (v: number) => h - pad - (Math.min(2, v) / 2) * (h - pad * 2);
  const memLine = history.map((p) => `${x(p.ts).toFixed(1)},${yMem(p.memUsedPct).toFixed(1)}`).join(" ");
  const loadLine = history.map((p) => `${x(p.ts).toFixed(1)},${yLoad(p.loadPerCore).toFixed(1)}`).join(" ");
  const spanMin = Math.round((t1 - t0) / 60000);
  return (
    <div>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`最近 ${spanMin} 分钟内存与负载趋势，共 ${history.length} 个记录点`}>
        {[25, 50, 75].map((g) => (
          <line key={g} x1={pad} x2={w - pad} y1={yMem(g)} y2={yMem(g)} stroke="var(--border)" strokeWidth="1" />
        ))}
        <polyline points={loadLine} fill="none" stroke="var(--warn)" strokeWidth="2" strokeLinejoin="round" />
        <polyline points={memLine} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />
      </svg>
      <div className="mono mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--dim)]">
        <span><span style={{ color: "var(--accent)" }}>━</span> 内存占用 %</span>
        <span><span style={{ color: "var(--warn)" }}>━</span> 每核负载（满格=2.0）</span>
        <span className="ml-auto">
          {fmtClock(t0)} – {fmtClock(t1)} · {history.length} 个点
        </span>
      </div>
    </div>
  );
}

export function App() {
  const status = useStatus(5000);
  const data = status.data;

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto w-full max-w-3xl px-4 pb-10">
        {status.isPending && (
          <p className="mono py-20 text-center text-sm text-[var(--dim)]">正在读取专用机状态…</p>
        )}
        {status.isError && !data && (
          <div className="py-20 text-center">
            <p className="text-base text-[var(--text)]">没读到状态，机器可能正忙。</p>
            <button
              type="button"
              onClick={() => status.refetch()}
              className="mt-4 rounded-full bg-[var(--accent)] px-5 py-2 text-sm font-semibold text-[var(--on-accent)]"
            >
              再试一次
            </button>
          </div>
        )}
        {data && (
          <>
            <header className="flex items-center gap-4 pt-6">
              <span
                className="live-dot h-3.5 w-3.5 shrink-0 rounded-full"
                style={{ background: levelColor[data.verdict.level] }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h1 className="text-2xl font-semibold text-[var(--text)]">{data.verdict.headline}</h1>
                <p className="mono mt-0.5 truncate text-xs text-[var(--dim)]">{data.verdict.detail}</p>
              </div>
              <div className="mono ml-auto shrink-0 text-right text-xs text-[var(--dim)]">
                <div>{fmtClock(data.checkedAt)}</div>
                <div>每 5 秒刷新</div>
              </div>
            </header>
            {status.isError && (
              <p role="status" className="mono mt-3 text-xs" style={{ color: "var(--warn)" }}>
                刚才一次刷新没成功，下面是上次读到的数据。
              </p>
            )}

            <section className="mt-5 flex items-center gap-5 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-5">
              <Ring
                pct={data.memory.usedPct}
                level={data.memory.level}
                label="内存已用"
                sub={`可用 ${fmtBytes(data.memory.availableBytes)}`}
              />
              <dl className="mono min-w-0 flex-1 space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--dim)]">内存总量</dt>
                  <dd className="text-[var(--text)]">{fmtBytes(data.memory.totalBytes)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--dim)]">当前可用</dt>
                  <dd style={{ color: levelColor[data.memory.level] }}>{fmtBytes(data.memory.availableBytes)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--dim)]">已运行</dt>
                  <dd className="text-[var(--text)]">{fmtUptime(data.machine.uptimeSec)}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--dim)]">已建空间</dt>
                  <dd className="text-[var(--text)]">
                    {data.machine.spacesCount === null ? "—" : `${data.machine.spacesCount} 个`}
                  </dd>
                </div>
              </dl>
            </section>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Metric
                title="CPU 负载"
                value={data.cpu.load1.toFixed(2)}
                pct={data.cpu.loadPerCore * 50}
                level={data.cpu.level}
                sub={`1/5/15 分钟 ${data.cpu.load1.toFixed(2)} / ${data.cpu.load5.toFixed(2)} / ${data.cpu.load15.toFixed(2)} · ${data.cpu.cores} 核 · 每核 ${data.cpu.loadPerCore.toFixed(2)}${data.cpu.busyPct === null ? "" : ` · 忙碌 ${data.cpu.busyPct.toFixed(0)}%`}`}
              />
              <Metric
                title="磁盘（空间所在盘）"
                value={`${data.disk.usedPct.toFixed(1)}%`}
                pct={data.disk.usedPct}
                level={data.disk.level}
                sub={`共 ${fmtBytes(data.disk.totalBytes)} · 还剩 ${fmtBytes(data.disk.freeBytes)}${data.rootDisk ? ` · 系统盘已用 ${data.rootDisk.usedPct.toFixed(0)}%` : ""}`}
              />
              <Metric
                title="网络 ↓ 下载"
                value={fmtRate(data.network.rxBytesPerSec)}
                pct={data.network.rxBytesPerSec === null ? 0 : Math.min(100, (data.network.rxBytesPerSec / (10 * 1024 * 1024)) * 100)}
                level="ok"
                sub="满格 = 10 MB/s · 不含本地回环"
              />
              <Metric
                title="网络 ↑ 上传"
                value={fmtRate(data.network.txBytesPerSec)}
                pct={data.network.txBytesPerSec === null ? 0 : Math.min(100, (data.network.txBytesPerSec / (10 * 1024 * 1024)) * 100)}
                level="ok"
                sub="满格 = 10 MB/s · 不含本地回环"
              />
            </div>

            <section className="mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--surface)] p-4">
              <h2 className="text-sm font-medium text-[var(--dim)]">最近 24 小时趋势</h2>
              <div className="mt-2">
                <HistoryChart history={data.history} />
              </div>
            </section>

            <section className="mono mt-4 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--panel)] p-4 text-xs leading-6 text-[var(--dim)]">
              <div className="flex flex-wrap gap-x-5">
                <span>系统 {data.machine.platform} / {data.machine.arch}</span>
                <span>内核 {data.machine.kernel}</span>
              </div>
              <div className="truncate">处理器 {data.cpu.model} × {data.cpu.cores}</div>
              <div>本空间进程内存 {fmtBytes(data.machine.processRssBytes)}</div>
            </section>

          </>
        )}
      </main>
    </div>
  );
}

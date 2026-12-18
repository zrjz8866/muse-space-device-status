import { useStatus } from "./App";
import { fmtBytes, fmtUptime } from "./format";
import { Status, WidgetFrame } from "./widget-kit";

export function Widget() {
  const status = useStatus(30_000);
  const data = status.data;
  return (
    <WidgetFrame>
      {!data ? (
        <Status label="Muse 专用机" state={status.isError ? "读不到状态" : "读取中…"} tone="neutral" />
      ) : (
        <Status
          label="Muse 专用机"
          state={data.verdict.headline}
          tone={data.verdict.level}
          detail={data.verdict.detail}
          rows={[
            { id: "mem", title: `内存已用 ${data.memory.usedPct.toFixed(0)}%`, detail: `可用 ${fmtBytes(data.memory.availableBytes)}` },
            { id: "load", title: `CPU 负载 ${data.cpu.load1.toFixed(2)}`, detail: `${data.cpu.cores} 核` },
            { id: "disk", title: `磁盘已用 ${data.disk.usedPct.toFixed(1)}%`, detail: `剩 ${fmtBytes(data.disk.freeBytes)}` },
            { id: "up", title: `已运行 ${fmtUptime(data.machine.uptimeSec)}` },
          ]}
        />
      )}
    </WidgetFrame>
  );
}

"use client";

import { useState } from "react";
import { useSnapshot } from "@/lib/useSnapshot";
import { STATE_COLOR, CATEGORY_COLOR, CATEGORY_LABEL, fracState } from "@/lib/colors";
import { bytes, gb, duration, pct } from "@/lib/format";
import Gauge from "@/components/Gauge";
import Sparkline from "@/components/Sparkline";
import CpuStrip from "@/components/CpuStrip";
import Treemap from "@/components/Treemap";
import CleanupPanel from "@/components/CleanupPanel";
import ProcessDrawer from "@/components/ProcessDrawer";
import LogPanel from "@/components/LogPanel";
import type { Category, ProcGroup } from "@/lib/types";

export default function Page() {
  const { snap, connected, history } = useSnapshot();
  const [selected, setSelected] = useState<ProcGroup | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);

  // keep the drawer's group in sync with fresh snapshots (live data while open)
  const selectedLive =
    selected && snap ? snap.groups.find((g) => g.key === selected.key) ?? null : selected;

  if (!snap) {
    return (
      <main className="flex min-h-screen items-center justify-center text-base-400">
        <div className="flex items-center gap-3">
          <span className="h-2 w-2 animate-breathe rounded-full bg-good" />
          {connected ? "Reading /proc…" : "Connecting to WSL Pulse…"}
        </div>
      </main>
    );
  }

  const m = snap.memory;
  const memFrac = m.used / m.ceiling;
  const swapFrac = m.swapTotal ? m.swapUsed / m.swapTotal : 0;
  const cpuFrac = snap.cpu.overall / 100;
  const rootDisk = snap.disks.find((d) => d.mount === "/") ?? snap.disks[0];
  const v = snap.verdict;
  const usedCats = Array.from(new Set(snap.groups.map((g) => g.category))) as Category[];

  return (
    <main className="mx-auto max-w-[1400px] px-4 py-5 md:px-6">
      {/* header */}
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className="inline-block h-3 w-3 animate-breathe rounded-full"
            style={{ backgroundColor: STATE_COLOR[snap.health] }}
          />
          <h1 className="text-lg font-bold tracking-tight text-base-100">
            WSL <span style={{ color: STATE_COLOR[snap.health] }}>Pulse</span>
          </h1>
          <span className="hidden text-xs text-base-500 sm:inline">
            uptime {duration(snap.uptimeSec)} · ceiling {gb(m.ceiling, 0)} GB ({m.ceilingSource}) · overcommit
            mode {snap.overcommitMode}
          </span>
        </div>
        <div className="flex items-center gap-3 text-xs text-base-500">
          <button
            onClick={() => setLogsOpen(true)}
            className="rounded-md border border-base-600 px-2.5 py-1 text-base-300 transition hover:bg-base-700 hover:text-base-100"
          >
            Activity log
          </button>
          <span className={connected ? "text-good" : "text-warn"}>{connected ? "● live 2s" : "○ reconnecting"}</span>
        </div>
      </header>

      {/* launch verdict banner */}
      <section
        className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-5 py-3"
        style={{ borderColor: STATE_COLOR[v.state] + "55", backgroundColor: STATE_COLOR[v.state] + "12" }}
      >
        <div className="flex items-center gap-3">
          <span className="text-2xl">{v.state === "good" ? "✅" : v.state === "warn" ? "⚠️" : "⛔"}</span>
          <div>
            <div className="text-sm font-semibold" style={{ color: STATE_COLOR[v.state] }}>
              {v.headline}
            </div>
            <div className="text-xs text-base-400">{v.detail}</div>
          </div>
        </div>
        <div className="text-right text-[11px] text-base-500">
          verdict from <span className="text-base-300">free RAM + swap</span>, not MemAvailable
        </div>
      </section>

      {/* gauges */}
      <section className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile>
          <Gauge
            value={memFrac}
            state={v.state}
            label="Memory vs ceiling"
            big={`${pct(memFrac * 100)}`}
            sub={`${gb(m.used)} / ${gb(m.ceiling)} GB`}
          />
          <Mini>
            <span className="whitespace-nowrap">
              free <b className="tabular-nums text-base-200">{bytes(m.free)}</b> · avail{" "}
              <span className="tabular-nums">{bytes(m.available)}</span>
            </span>
            <Sparkline data={history.free} color={STATE_COLOR.good} max={m.ceiling} />
          </Mini>
        </Tile>

        <Tile>
          <Gauge
            value={swapFrac}
            state={fracState(swapFrac, 0.4, 0.7)}
            label="Swap"
            big={`${pct(swapFrac * 100)}`}
            sub={`${gb(m.swapUsed)} / ${gb(m.swapTotal)} GB`}
          />
          <Mini>
            {swapFrac > 0.4 ? <span className="text-warn">pressure</span> : "healthy"}
            <Sparkline data={history.swap} color={STATE_COLOR.warn} max={m.swapTotal || 1} />
          </Mini>
        </Tile>

        <Tile>
          <Gauge
            value={cpuFrac}
            state={fracState(cpuFrac, 0.75, 0.9)}
            label="CPU"
            big={`${pct(snap.cpu.overall)}`}
            sub={`load ${snap.cpu.load1.toFixed(2)} / ${snap.cpu.cores}c`}
          />
          <Mini>
            <CpuStrip perCore={snap.cpu.perCore} />
          </Mini>
        </Tile>

        <Tile>
          <Gauge
            value={rootDisk ? rootDisk.usePct / 100 : 0}
            state={fracState(rootDisk ? rootDisk.usePct / 100 : 0, 0.8, 0.92)}
            label="Disk (rootfs)"
            big={rootDisk ? pct(rootDisk.usePct) : "—"}
            sub={rootDisk ? `${gb(rootDisk.used, 0)} / ${gb(rootDisk.total, 0)} GB` : ""}
          />
          <Mini>
            {snap.disks
              .filter((d) => d.mount !== "/")
              .map((d) => (
                <span key={d.mount} className="tabular-nums">
                  {d.mount} {pct(d.usePct)}
                </span>
              ))}
          </Mini>
        </Tile>
      </section>

      {/* treemap + cleanup */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1.55fr_1fr]">
        <div className="rounded-xl border border-base-600 bg-base-800/60 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-base-100">
              Memory by process <span className="font-normal text-base-500">· click to drill in</span>
            </h2>
            <div className="flex flex-wrap gap-2">
              {usedCats.map((c) => (
                <span key={c} className="flex items-center gap-1 text-[10px] text-base-400">
                  <span className="h-2 w-2 rounded-sm" style={{ backgroundColor: CATEGORY_COLOR[c] }} />
                  {CATEGORY_LABEL[c]}
                </span>
              ))}
            </div>
          </div>
          <Treemap groups={snap.groups} onSelect={setSelected} />
        </div>
        <CleanupPanel groups={snap.cleanup} onSelect={setSelected} />
      </section>

      <ProcessDrawer group={selectedLive} processes={snap.processes} onClose={() => setSelected(null)} />
      <LogPanel open={logsOpen} onClose={() => setLogsOpen(false)} />

      <footer className="mt-6 text-center text-[11px] text-base-500">
        WSL Pulse · reading live /proc · {snap.processes.length} processes · committed{" "}
        {gb(m.committedAS)}/{gb(m.commitLimit)} GB
      </footer>
    </main>
  );
}

function Tile({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-base-600 bg-base-800/60 p-3">
      {children}
    </div>
  );
}

function Mini({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-[34px] flex-col items-center gap-1 text-[11px] text-base-400">{children}</div>;
}

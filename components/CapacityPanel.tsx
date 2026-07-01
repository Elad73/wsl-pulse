"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

interface HostInfo {
  hostRamGB: number;
  winFreeGB: number;
  cores: number;
  cFreeGB: number;
  cTotalGB: number;
}
interface CapData {
  host: HostInfo;
  memTotalGB: number;
  config: { path: string; memoryGB: number | null; swapGB: number | null; processors: number | null } | null;
}
interface WriteResult {
  ok: boolean;
  path?: string;
  backup?: string;
  written?: string;
  applyCommand?: string;
  note?: string;
  error?: string;
}

type Sev = "good" | "warn" | "crit";
const SEV: Record<Sev, string> = { good: "#7fdca4", warn: "#f4c87a", crit: "#f08a8a" };

export default function CapacityPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<CapData | null>(null);
  const [loading, setLoading] = useState(false);
  const [mem, setMem] = useState(20);
  const [swap, setSwap] = useState(8);
  const [procs, setProcs] = useState(12);
  const [manualRam, setManualRam] = useState(32);
  const [writing, setWriting] = useState(false);
  const [result, setResult] = useState<WriteResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setResult(null);
    fetch("/api/capacity")
      .then((r) => r.json())
      .then((j: CapData) => {
        setData(j);
        setMem(j.config?.memoryGB ?? Math.round(j.memTotalGB));
        setSwap(j.config?.swapGB ?? 8);
        setProcs(j.config?.processors ?? j.host.cores ?? 12);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  const host = data?.host;
  // host RAM / Windows-free come from Windows (WSL interop) and can be unreadable;
  // cores (nproc) and C: (df) are WSL-side and reliable. Fall back to a manual
  // RAM figure so the planner still previews trade-offs when interop is down.
  const hostUnavailable = !!data && (!host || host.hostRamGB <= 0);
  const effRam = host && host.hostRamGB > 0 ? host.hostRamGB : manualRam;
  const cores = host?.cores || 12;
  const cFree = host?.cFreeGB ?? 0;

  const winReserve = effRam - mem;
  const memSev: Sev = winReserve < 6 ? "crit" : winReserve < 8 ? "warn" : "good";
  const swapSev: Sev = cFree > 0 && swap > cFree ? "crit" : swap > 24 ? "warn" : "good";
  const dirty =
    !!data?.config &&
    (mem !== (data.config.memoryGB ?? -1) ||
      swap !== (data.config.swapGB ?? -1) ||
      procs !== (data.config.processors ?? cores ?? -1));

  const preview = useMemo(
    () => `[wsl2]\nmemory=${mem}GB\nswap=${swap}GB\nprocessors=${procs}\n# …existing keys (swapFile, localhostForwarding) preserved`,
    [mem, swap, procs]
  );

  const copy = (text: string, tag: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(tag);
      setTimeout(() => setCopied(null), 1500);
    });
  };

  const write = async () => {
    setWriting(true);
    setResult(null);
    try {
      const res = await fetch("/api/capacity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memoryGB: mem, swapGB: swap, processors: procs }),
      });
      setResult(await res.json());
    } catch (e) {
      setResult({ ok: false, error: String(e) });
    } finally {
      setWriting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.96, y: 10 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, y: 10 }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-2 border-crit/50 bg-base-900 shadow-2xl"
          >
            {/* ⚠ big destructive-action banner */}
            <div className="flex items-center gap-3 border-b border-crit/40 bg-crit/15 px-5 py-3">
              <span className="text-2xl">⚠️</span>
              <div>
                <div className="text-sm font-bold uppercase tracking-wide text-crit-soft">
                  Danger zone — changing these restarts WSL
                </div>
                <div className="text-xs text-base-300">
                  Applying kills <b>every running terminal, process, dev server, and Claude agent</b>. Save your work
                  first. This tool writes the config and backs it up — it never restarts WSL for you.
                </div>
              </div>
              <button
                onClick={onClose}
                className="ml-auto shrink-0 rounded p-1 text-base-400 hover:bg-base-700 hover:text-base-100"
              >
                ✕
              </button>
            </div>

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              {!data || loading ? (
                <div className="py-8 text-center text-sm text-base-400">Reading host limits…</div>
              ) : (
                <>
                  {/* interop-down notice + manual RAM fallback */}
                  {hostUnavailable && (
                    <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">
                      <div className="font-semibold text-warn">Couldn&apos;t read host RAM (WSL interop is down).</div>
                      <div className="mt-1 text-base-300">
                        Cores and C: are still read locally. Enter your host RAM to preview trade-offs. In-app writing
                        is disabled until the host can be verified — copy the config below and edit{" "}
                        <span className="font-mono text-base-200">~/.wslconfig</span> manually, or retry.
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <label className="text-base-300">Host RAM:</label>
                        <input
                          type="number"
                          min={4}
                          max={512}
                          value={manualRam}
                          onChange={(e) => setManualRam(parseInt(e.target.value, 10) || 0)}
                          className="w-20 rounded border border-base-600 bg-base-900 px-2 py-1 text-base-100"
                        />
                        <span className="text-base-400">GB</span>
                        <button
                          onClick={load}
                          className="ml-auto rounded border border-base-600 px-2 py-1 text-[11px] text-base-300 hover:bg-base-700 hover:text-base-100"
                        >
                          ↻ Retry auto-detect
                        </button>
                      </div>
                    </div>
                  )}

                  {/* host budget */}
                  <div className="rounded-lg border border-base-700 bg-base-800/60 p-3 text-xs text-base-300">
                    Host: <b className="text-base-100">{effRam.toFixed(1)} GB</b>
                    {hostUnavailable && <span className="text-warn"> (manual)</span>} RAM ·{" "}
                    <b className="text-base-100">{cores}</b> CPUs · Windows free now{" "}
                    {hostUnavailable ? (
                      <b className="text-base-500">—</b>
                    ) : (
                      <b style={{ color: host!.winFreeGB < 3 ? SEV.warn : SEV.good }}>{host!.winFreeGB.toFixed(1)} GB</b>
                    )}{" "}
                    · C: <b className="text-base-100">{cFree.toFixed(0)} GB</b> free of{" "}
                    {(host?.cTotalGB ?? 0).toFixed(0)} GB
                  </div>

                  {/* memory */}
                  <Slider
                    label="Memory ceiling"
                    unit="GB"
                    value={mem}
                    min={2}
                    max={Math.max(2, Math.floor(effRam))}
                    onChange={setMem}
                    sev={memSev}
                    note={
                      memSev === "crit"
                        ? `Leaves only ${winReserve.toFixed(0)} GB for Windows — it will thrash. Keep ≥ 8 GB free for the host.`
                        : memSev === "warn"
                          ? `Leaves ${winReserve.toFixed(0)} GB for Windows — tight but workable.`
                          : `Leaves ${winReserve.toFixed(0)} GB for Windows — healthy.`
                    }
                  />

                  {/* swap */}
                  <Slider
                    label="Swap file"
                    unit="GB"
                    value={swap}
                    min={0}
                    max={Math.max(1, Math.min(Math.floor(cFree || 64), 64))}
                    onChange={setSwap}
                    sev={swapSev}
                    note={
                      swapSev === "crit"
                        ? `Exceeds free C: space (${cFree.toFixed(0)} GB). The swap file lives on C:.`
                        : `Costs ${swap} GB on C: (${cFree.toFixed(0)} GB free). Swap prevents OOM but is slow — a safety net, not speed.`
                    }
                  />

                  {/* processors */}
                  <Slider
                    label="Processors"
                    unit="cores"
                    value={procs}
                    min={1}
                    max={cores}
                    onChange={setProcs}
                    sev="good"
                    note={
                      procs >= cores
                        ? "All host cores (default). Can't exceed the host."
                        : `${cores - procs} core(s) reserved for Windows.`
                    }
                  />

                  {/* generated config */}
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[11px] uppercase tracking-wider text-base-500">
                        Generated .wslconfig
                      </span>
                      <button
                        onClick={() => copy(preview, "cfg")}
                        className="rounded border border-base-600 px-2 py-0.5 text-[11px] text-base-300 hover:bg-base-700 hover:text-base-100"
                      >
                        {copied === "cfg" ? "copied ✓" : "copy"}
                      </button>
                    </div>
                    <pre className="overflow-x-auto rounded-lg border border-base-700 bg-base-800 p-3 font-mono text-[11px] text-base-200">
                      {preview}
                    </pre>
                  </div>

                  {/* result of write */}
                  {result && (
                    <div
                      className="rounded-lg border p-3 text-xs"
                      style={{
                        borderColor: (result.ok ? SEV.good : SEV.crit) + "66",
                        backgroundColor: (result.ok ? SEV.good : SEV.crit) + "14",
                      }}
                    >
                      {result.ok ? (
                        <div className="space-y-2">
                          <div className="font-semibold text-good">✓ Config written &amp; backed up.</div>
                          <div className="text-base-300">
                            Backup: <span className="font-mono text-base-200">{result.backup}</span>
                          </div>
                          <div className="rounded-md border border-warn/40 bg-warn/10 p-2">
                            <div className="mb-1 font-semibold text-warn">
                              Not applied yet. To activate, run this in a Windows terminal (kills all WSL sessions):
                            </div>
                            <div className="flex items-center gap-2">
                              <code className="flex-1 rounded bg-base-900 px-2 py-1 font-mono text-base-100">
                                {result.applyCommand}
                              </code>
                              <button
                                onClick={() => copy(result.applyCommand ?? "", "apply")}
                                className="rounded border border-base-600 px-2 py-1 text-[11px] text-base-300 hover:bg-base-700 hover:text-base-100"
                              >
                                {copied === "apply" ? "copied ✓" : "copy"}
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="font-semibold text-crit-soft">✗ {result.error}</div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* footer actions */}
            <div className="flex items-center justify-between gap-3 border-t border-base-600 px-5 py-3">
              <span className="text-[11px] text-base-500">
                {dirty ? "Unsaved changes" : "Matches current config"}
              </span>
              <div className="flex gap-2">
                <button
                  onClick={onClose}
                  className="rounded-md px-3 py-1.5 text-sm text-base-300 hover:text-base-100"
                >
                  Close
                </button>
                <button
                  onClick={write}
                  disabled={!dirty || writing || hostUnavailable || memSev === "crit" || swapSev === "crit"}
                  className="rounded-md border border-crit/50 bg-crit/15 px-4 py-1.5 text-sm font-semibold text-crit-soft transition hover:bg-crit/25 disabled:cursor-not-allowed disabled:opacity-40"
                  title={
                    hostUnavailable
                      ? "In-app write disabled — host RAM couldn't be verified (interop down)"
                      : memSev === "crit" || swapSev === "crit"
                        ? "Fix the red warnings first"
                        : "Back up & write .wslconfig"
                  }
                >
                  {writing ? "Writing…" : "Write .wslconfig (backs up)"}
                </button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Slider({
  label,
  unit,
  value,
  min,
  max,
  onChange,
  sev,
  note,
}: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  onChange: (n: number) => void;
  sev: Sev;
  note: string;
}) {
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-sm font-medium text-base-100">{label}</span>
        <span className="tabular-nums text-sm font-semibold" style={{ color: SEV[sev] }}>
          {value} {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        className="w-full accent-current"
        style={{ accentColor: SEV[sev] }}
      />
      <div className="mt-1 flex justify-between text-[10px] text-base-500">
        <span>
          {min} {unit}
        </span>
        <span style={{ color: sev === "good" ? undefined : SEV[sev] }}>{note}</span>
        <span>
          {max} {unit}
        </span>
      </div>
    </div>
  );
}

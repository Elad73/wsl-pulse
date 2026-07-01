"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { ProcInfo } from "@/lib/types";
import { killSafety } from "@/lib/colors";
import { bytes, duration, pct } from "@/lib/format";

export type ResourceMetric = "memory" | "swap" | "cpu";

interface MetricMeta {
  title: string;
  accent: string;
  hint: string;
  value: (p: ProcInfo) => number;
  format: (p: ProcInfo) => string;
}

const META: Record<ResourceMetric, MetricMeta> = {
  memory: {
    title: "Top memory consumers",
    accent: "#9db8f6",
    hint: "ranked by resident RAM (RSS) — the memory actually held right now",
    value: (p) => p.rss,
    format: (p) => bytes(p.rss),
  },
  swap: {
    title: "Top swap consumers",
    accent: "#f4c87a",
    hint: "ranked by pages pushed to swap (VmSwap) — reclaim these to relieve pressure",
    value: (p) => p.swap,
    format: (p) => bytes(p.swap),
  },
  cpu: {
    title: "Top CPU consumers",
    accent: "#7fdca4",
    hint: "ranked by instantaneous CPU — spiky by nature, refreshes every 2s",
    value: (p) => p.cpu,
    format: (p) => pct(p.cpu),
  },
};

export default function ResourceDrawer({
  metric,
  processes,
  onClose,
}: {
  metric: ResourceMetric | null;
  processes: ProcInfo[];
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const meta = metric ? META[metric] : null;

  const rows = useMemo(() => {
    if (!meta) return [];
    return [...processes]
      .filter((p) => meta.value(p) > 0)
      .sort((a, b) => meta.value(b) - meta.value(a))
      .slice(0, 30);
  }, [processes, meta]);

  const total = useMemo(() => rows.reduce((a, p) => a + (meta?.value(p) ?? 0), 0), [rows, meta]);

  const killOne = async (p: ProcInfo) => {
    setBusy(p.pid);
    try {
      const res = await fetch("/api/kill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pids: [p.pid], signal: "SIGTERM", label: `${p.project}/${p.comm}` }),
      });
      const json = await res.json();
      const r = (json.results ?? [])[0];
      setToast(
        r?.ok
          ? p.managed
            ? `Killed pid ${p.pid} — managed, may respawn`
            : `Killed pid ${p.pid} — freed ~${bytes(p.rss)}`
          : `Refused: ${r?.reason ?? "error"}`
      );
    } catch {
      setToast("Kill request failed — is the server reachable?");
    } finally {
      setBusy(null);
      setTimeout(() => setToast(null), 4000);
    }
  };

  return (
    <AnimatePresence>
      {metric && meta && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-40 flex justify-end bg-black/20"
          onClick={onClose}
        >
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-2xl flex-col border-l border-base-600 bg-base-900 shadow-2xl"
          >
            {/* header */}
            <div className="flex items-start justify-between border-b border-base-600 p-4">
              <div className="flex items-center gap-3">
                <span className="h-9 w-1.5 rounded-full" style={{ backgroundColor: meta.accent }} />
                <div>
                  <h2 className="text-base font-semibold text-base-100">{meta.title}</h2>
                  <div className="mt-0.5 text-xs text-base-400">
                    {meta.hint} · top {rows.length}
                    {metric !== "cpu" && <> · {bytes(total)} combined</>}
                  </div>
                </div>
              </div>
              <button onClick={onClose} className="rounded p-1 text-base-400 hover:bg-base-700 hover:text-base-100">
                ✕
              </button>
            </div>

            {/* list */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {rows.length === 0 ? (
                <div className="py-8 text-center text-sm text-base-500">Nothing measurable here right now.</div>
              ) : (
                <ul className="space-y-2">
                  {rows.map((p) => {
                    const frac = total > 0 ? meta.value(p) / total : 0;
                    const verdict = killSafety(p);
                    return (
                      <li
                        key={p.pid}
                        className="rounded-lg border border-base-700 bg-base-800/60 p-3"
                        style={{ boxShadow: `inset 3px 0 0 ${verdict.color}` }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-semibold text-base-100">{p.project}</span>
                              <span className="shrink-0 rounded bg-base-700 px-1.5 py-0.5 text-[10px] tabular-nums text-base-300">
                                pid {p.pid}
                              </span>
                              <span
                                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                style={{ backgroundColor: verdict.color + "22", color: verdict.color }}
                              >
                                {verdict.label}
                              </span>
                            </div>
                            <div className="mt-1 truncate font-mono text-[11px] text-base-400" title={p.cmdline}>
                              {p.cmdline}
                            </div>
                            {/* share bar */}
                            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-base-700">
                              <div
                                className="h-full rounded-full"
                                style={{ width: `${Math.max(2, frac * 100)}%`, backgroundColor: meta.accent }}
                              />
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            <span className="tabular-nums text-sm font-semibold" style={{ color: meta.accent }}>
                              {meta.format(p)}
                            </span>
                            <span className="tabular-nums text-[10px] text-base-500">
                              {bytes(p.rss)} rss · {duration(p.ageSec)}
                            </span>
                            <button
                              onClick={() => killOne(p)}
                              disabled={p.protectedProc || busy === p.pid}
                              className="mt-1 rounded border border-crit/40 bg-crit/10 px-2.5 py-1 text-[11px] font-medium text-crit-soft transition hover:bg-crit/20 disabled:cursor-not-allowed disabled:opacity-40"
                              title={p.protectedProc ? "Protected — cannot kill" : "Send SIGTERM"}
                            >
                              {busy === p.pid ? "…" : "Kill"}
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <AnimatePresence>
              {toast && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  className="border-t border-base-600 bg-base-800 px-4 py-2 text-sm text-base-100"
                >
                  {toast}
                </motion.div>
              )}
            </AnimatePresence>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

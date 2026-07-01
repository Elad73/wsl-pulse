"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { ProcGroup, ProcInfo } from "@/lib/types";
import { CATEGORY_COLOR, CATEGORY_LABEL, killSafety } from "@/lib/colors";
import { bytes, duration, pct } from "@/lib/format";

interface Props {
  group: ProcGroup | null;
  processes: ProcInfo[];
  onClose: () => void;
}

export default function ProcessDrawer({ group, processes, onClose }: Props) {
  const [busy, setBusy] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const members = useMemo(() => {
    if (!group) return [];
    const set = new Set(group.pids);
    return processes.filter((p) => set.has(p.pid)).sort((a, b) => b.rss - a.rss);
  }, [group, processes]);

  // group members by project so you can see "which projects" at a glance
  const byProject = useMemo(() => {
    const m = new Map<string, { rss: number; count: number }>();
    for (const p of members) {
      const cur = m.get(p.project) ?? { rss: 0, count: 0 };
      cur.rss += p.rss;
      cur.count += 1;
      m.set(p.project, cur);
    }
    return Array.from(m.entries()).sort((a, b) => b[1].rss - a[1].rss);
  }, [members]);

  const killOne = async (p: ProcInfo) => {
    setBusy(p.pid);
    // eslint-disable-next-line no-console
    console.log("[wsl-pulse] kill → pid", p.pid, p.project, p.comm);
    try {
      const res = await fetch("/api/kill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pids: [p.pid], signal: "SIGTERM", label: `${p.project}/${p.comm}` }),
      });
      const json = await res.json();
      // eslint-disable-next-line no-console
      console.log("[wsl-pulse] kill result", json);
      const r = (json.results ?? [])[0];
      setToast(
        r?.ok
          ? p.managed
            ? `Killed pid ${p.pid} — managed, may respawn`
            : `Killed pid ${p.pid} — freed ~${bytes(p.rss)}`
          : `Refused: ${r?.reason ?? "error"}`
      );
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[wsl-pulse] kill failed", e);
      setToast("Kill request failed — is the server reachable?");
    } finally {
      setBusy(null);
      setTimeout(() => setToast(null), 4000);
    }
  };

  return (
    <AnimatePresence>
      {group && (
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
                <span className="h-9 w-1.5 rounded-full" style={{ backgroundColor: CATEGORY_COLOR[group.category] }} />
                <div>
                  <h2 className="text-base font-semibold text-base-100">
                    {group.label} <span className="text-base-400">×{group.count}</span>
                  </h2>
                  <div className="mt-0.5 text-xs text-base-400">
                    {CATEGORY_LABEL[group.category]} · {bytes(group.rss)} total · {pct(group.cpu)} CPU
                    {group.ports.length > 0 && <> · ports {group.ports.join(", ")}</>}
                  </div>
                </div>
              </div>
              <button onClick={onClose} className="rounded p-1 text-base-400 hover:bg-base-700 hover:text-base-100">
                ✕
              </button>
            </div>

            {/* per-project breakdown */}
            {byProject.length > 1 && (
              <div className="border-b border-base-600 px-4 py-3">
                <div className="mb-2 text-[11px] uppercase tracking-wider text-base-500">By project</div>
                <div className="flex flex-wrap gap-2">
                  {byProject.map(([proj, agg]) => (
                    <span
                      key={proj}
                      className="flex items-center gap-1.5 rounded-md bg-base-800 px-2 py-1 text-xs"
                    >
                      <span className="font-medium text-base-100">{proj}</span>
                      <span className="tabular-nums text-base-400">
                        {agg.count}× · {bytes(agg.rss)}
                      </span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* member list */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <ul className="space-y-2">
                {members.map((p) => {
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
                        <div className="mt-1 truncate text-[10px] text-base-500" title={p.cwd}>
                          {p.cwd || "—"}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          {p.reasons.map((r) => (
                            <span key={r} className="rounded bg-base-700 px-1.5 py-0.5 text-[10px] text-base-300">
                              {r}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="tabular-nums text-sm font-semibold text-base-100">{bytes(p.rss)}</span>
                        <span className="tabular-nums text-[10px] text-base-500">
                          {pct(p.cpu)} cpu · {duration(p.ageSec)}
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

"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { ProcGroup } from "@/lib/types";
import { CATEGORY_COLOR, CATEGORY_LABEL, killSafety } from "@/lib/colors";
import { bytes, duration } from "@/lib/format";

export default function CleanupPanel({
  groups,
  onSelect,
}: {
  groups: ProcGroup[];
  onSelect?: (g: ProcGroup) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ProcGroup | null>(null);

  const doKill = async (g: ProcGroup) => {
    setBusy(g.key);
    setConfirm(null);
    // eslint-disable-next-line no-console
    console.log("[wsl-pulse] kill →", g.label, g.pids);
    try {
      const res = await fetch("/api/kill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pids: g.pids, signal: "SIGTERM", label: g.label }),
      });
      const json = await res.json();
      // eslint-disable-next-line no-console
      console.log("[wsl-pulse] kill result", json);
      const results = json.results ?? [];
      const ok = results.filter((r: { ok: boolean }) => r.ok).length;
      const failed = results.filter((r: { ok: boolean }) => !r.ok);
      setToast(
        failed.length
          ? `Killed ${ok}/${g.pids.length} — ${failed[0].reason}`
          : g.managed
            ? `Killed ${ok} — but these are managed and may respawn`
            : `Freed ~${bytes(g.rss)} (killed ${ok} process${ok > 1 ? "es" : ""})`
      );
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error("[wsl-pulse] kill failed", e);
      setToast("Kill request failed — is the server reachable?");
    } finally {
      setBusy(null);
      setTimeout(() => setToast(null), 5000);
    }
  };

  return (
    <div className="rounded-xl border border-base-600 bg-base-800/60 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-base-100">
          <span className="text-warn">⚠</span> Cleanup candidates
        </h2>
        <span className="text-[11px] text-base-500">stale / orphaned / dev servers</span>
      </div>

      {groups.length === 0 ? (
        <div className="py-6 text-center text-sm text-base-500">Nothing stale — instance is clean ✨</div>
      ) : (
        <ul className="space-y-2">
          <AnimatePresence>
            {groups.map((g) => {
              const verdict = killSafety({
                protectedProc: g.protectedGroup,
                managed: g.managed,
                reasons: g.reasons,
                staleness: g.staleness,
              });
              return (
              <motion.li
                key={g.key}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center gap-3 rounded-lg bg-base-900/70 px-3 py-2"
                style={{ boxShadow: `inset 3px 0 0 ${verdict.color}` }}
              >
                <span
                  className="h-8 w-1 rounded-full"
                  style={{ backgroundColor: CATEGORY_COLOR[g.category] }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onSelect?.(g)}
                      className="truncate text-left text-sm font-medium text-base-100 hover:text-good hover:underline"
                      title="Drill into these processes"
                    >
                      {g.label}
                      {g.count > 1 ? ` ×${g.count}` : ""}
                      {g.count > 1 && <span className="ml-1 text-base-500">→</span>}
                    </button>
                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-base-500">
                      {CATEGORY_LABEL[g.category]}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1">
                    {/* kill-safety verdict — the headline signal */}
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                      style={{ backgroundColor: verdict.color + "22", color: verdict.color }}
                    >
                      {verdict.label}
                    </span>
                    {g.ports.map((p) => (
                      <span key={p} className="rounded bg-base-600/60 px-1.5 py-0.5 text-[10px] text-base-300">
                        :{p}
                      </span>
                    ))}
                    {/* reasons are the *evidence* for reclaiming — neutral, not alarming */}
                    {g.reasons.map((r) => (
                      <span key={r} className="rounded bg-base-700 px-1.5 py-0.5 text-[10px] text-base-300">
                        {r}
                      </span>
                    ))}
                    {g.reasons.length === 0 && (
                      <span className="text-[10px] text-base-500">oldest {duration(g.oldestAgeSec)}</span>
                    )}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="tabular-nums text-sm font-semibold text-base-100">{bytes(g.rss)}</div>
                  <div className="text-[10px] text-base-500">reclaimable</div>
                </div>
                <button
                  onClick={() => setConfirm(g)}
                  disabled={busy === g.key}
                  className="shrink-0 rounded-md border border-crit/40 bg-crit/10 px-3 py-1.5 text-xs font-medium text-crit-soft transition hover:bg-crit/20 disabled:opacity-50"
                >
                  {busy === g.key ? "…" : "Kill"}
                </button>
              </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}

      {/* confirm modal */}
      <AnimatePresence>
        {confirm && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
            onClick={() => setConfirm(null)}
          >
            <motion.div
              initial={{ scale: 0.94, y: 8 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.94, y: 8 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-xl border border-base-600 bg-base-800 p-5 shadow-2xl"
            >
              <h3 className="text-base font-semibold text-base-100">
                Kill {confirm.label}
                {confirm.count > 1 ? ` ×${confirm.count}` : ""}?
              </h3>
              <p className="mt-2 text-sm text-base-400">
                Sends <span className="text-base-200">SIGTERM</span> to{" "}
                <span className="tabular-nums text-base-200">{confirm.pids.length}</span> process
                {confirm.pids.length > 1 ? "es" : ""} (PIDs {confirm.pids.slice(0, 6).join(", ")}
                {confirm.pids.length > 6 ? "…" : ""}). Estimated reclaim:{" "}
                <span className="font-semibold text-good">{bytes(confirm.rss)}</span>.
              </p>
              <div className="mt-4 flex justify-end gap-2">
                <button
                  onClick={() => setConfirm(null)}
                  className="rounded-md px-3 py-1.5 text-sm text-base-300 hover:text-base-100"
                >
                  Cancel
                </button>
                <button
                  onClick={() => doKill(confirm)}
                  className="rounded-md bg-crit px-4 py-1.5 text-sm font-medium text-base-900 hover:opacity-90"
                >
                  Kill it
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg border border-base-600 bg-base-800 px-4 py-2 text-sm text-base-100 shadow-xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

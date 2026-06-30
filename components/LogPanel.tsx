"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";

interface LogEntry {
  ts: string;
  level: "info" | "warn" | "error";
  event: string;
  [k: string]: unknown;
}

const LEVEL_COLOR: Record<string, string> = {
  info: "#7c8aa3",
  warn: "#f4c87a",
  error: "#f08a8a",
};

export default function LogPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [entries, setEntries] = useState<LogEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch("/api/logs?limit=80");
        const json = await res.json();
        if (alive) setEntries(json.entries ?? []);
      } catch {
        /* ignore */
      }
    };
    load();
    const t = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-40 flex justify-start bg-black/50"
          onClick={onClose}
        >
          <motion.aside
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-xl flex-col border-r border-base-600 bg-base-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-base-600 p-4">
              <h2 className="text-base font-semibold text-base-100">Activity log</h2>
              <button onClick={onClose} className="rounded p-1 text-base-400 hover:bg-base-700 hover:text-base-100">
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {entries.length === 0 ? (
                <div className="py-8 text-center text-sm text-base-500">No activity yet</div>
              ) : (
                <ul className="space-y-1 font-mono text-[11px]">
                  {entries.map((e, i) => {
                    const { ts, level, event, ...rest } = e;
                    return (
                      <li key={i} className="flex gap-2 rounded px-2 py-1 hover:bg-base-800/60">
                        <span className="shrink-0 tabular-nums text-base-500">{ts.slice(11, 19)}</span>
                        <span className="shrink-0 font-semibold" style={{ color: LEVEL_COLOR[level] }}>
                          {event}
                        </span>
                        <span className="truncate text-base-400">
                          {Object.keys(rest).length ? JSON.stringify(rest) : ""}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="border-t border-base-600 px-4 py-2 text-[11px] text-base-500">
              Also written to <span className="text-base-300">logs/wsl-pulse.log</span>
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { DiskSnapshot } from "@/lib/types";
import { bytes, pct } from "@/lib/format";

interface DirRow {
  path: string;
  bytes: number;
  reclaimable: boolean;
}

export default function DiskDrawer({
  open,
  disks,
  onClose,
}: {
  open: boolean;
  disks: DiskSnapshot[];
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(false);
  const [root, setRoot] = useState<string>("");
  const [rows, setRows] = useState<DirRow[]>([]);
  const [partial, setPartial] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    fetch("/api/disk")
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setRoot(j.root ?? "");
        setRows(j.rows ?? []);
        setPartial(Boolean(j.partial));
      })
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [open]);

  const max = rows.reduce((a, r) => Math.max(a, r.bytes), 0) || 1;

  return (
    <AnimatePresence>
      {open && (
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
            <div className="flex items-start justify-between border-b border-base-600 p-4">
              <div className="flex items-center gap-3">
                <span className="h-9 w-1.5 rounded-full" style={{ backgroundColor: "#7fdca4" }} />
                <div>
                  <h2 className="text-base font-semibold text-base-100">Disk usage</h2>
                  <div className="mt-0.5 text-xs text-base-400">
                    Disk isn&apos;t a process — nothing to kill. Biggest folders under{" "}
                    <span className="font-mono text-base-300">{root || "~"}</span>, worst first.
                    {partial && <span className="ml-1 text-warn">· partial scan (timed out)</span>}
                  </div>
                </div>
              </div>
              <button onClick={onClose} className="rounded p-1 text-base-400 hover:bg-base-700 hover:text-base-100">
                ✕
              </button>
            </div>

            {/* per-filesystem summary */}
            <div className="border-b border-base-600 px-4 py-3">
              <div className="mb-2 text-[11px] uppercase tracking-wider text-base-500">Filesystems</div>
              <div className="space-y-1.5">
                {disks.map((d) => (
                  <div key={d.mount} className="flex items-center gap-3 text-xs">
                    <span className="w-16 shrink-0 font-mono text-base-300">{d.mount}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-base-700">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, d.usePct)}%`,
                          backgroundColor: d.usePct >= 92 ? "#f08a8a" : d.usePct >= 80 ? "#f4c87a" : "#7fdca4",
                        }}
                      />
                    </div>
                    <span className="w-28 shrink-0 text-right tabular-nums text-base-400">
                      {bytes(d.used)} / {bytes(d.total)} · {pct(d.usePct)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* biggest directories */}
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-base-400">
                  <span className="h-2 w-2 animate-breathe rounded-full bg-good" /> Scanning directories…
                </div>
              ) : rows.length === 0 ? (
                <div className="py-8 text-center text-sm text-base-500">
                  No directory data (scan timed out or root unreadable).
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {rows.map((r) => (
                    <li key={r.path} className="rounded-lg border border-base-700 bg-base-800/60 px-3 py-2">
                      <div className="flex items-center justify-between gap-3">
                        <span className="truncate font-mono text-[12px] text-base-200" title={r.path}>
                          {r.path}
                        </span>
                        <div className="flex shrink-0 items-center gap-2">
                          {r.reclaimable && (
                            <span className="rounded bg-good/15 px-1.5 py-0.5 text-[10px] text-good">reclaimable</span>
                          )}
                          <span className="tabular-nums text-sm font-semibold text-base-100">{bytes(r.bytes)}</span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-base-700">
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${Math.max(2, (r.bytes / max) * 100)}%`, backgroundColor: "#7fdca4" }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="border-t border-base-600 px-4 py-2 text-[11px] text-base-500">
              Tip: <span className="font-mono text-base-300">reclaimable</span> caches (node_modules, .next, .cache)
              rebuild on demand — safe to delete.
            </div>
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

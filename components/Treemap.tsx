"use client";

import { useMemo, useState } from "react";
import { hierarchy, treemap, type HierarchyRectangularNode } from "d3-hierarchy";
import { motion } from "framer-motion";
import type { ProcGroup } from "@/lib/types";
import { CATEGORY_COLOR, CATEGORY_LABEL } from "@/lib/colors";
import { bytes } from "@/lib/format";

const W = 1000;
const H = 460;

type TreeDatum = { children: ProcGroup[] } | ProcGroup;

export default function Treemap({
  groups,
  onSelect,
}: {
  groups: ProcGroup[];
  onSelect?: (g: ProcGroup) => void;
}) {
  const [hover, setHover] = useState<ProcGroup | null>(null);

  const nodes = useMemo<HierarchyRectangularNode<TreeDatum>[]>(() => {
    const data = groups.filter((g) => g.rss > 0);
    if (!data.length) return [];
    const root = hierarchy<TreeDatum>({ children: data } as { children: ProcGroup[] })
      .sum((d) => ("rss" in d ? (d as ProcGroup).rss : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const laidOut = treemap<TreeDatum>().size([W, H]).paddingInner(3).round(true)(root);
    return laidOut.leaves();
  }, [groups]);

  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: "auto" }}>
        {nodes.map((n) => {
          const g = n.data as ProcGroup;
          const w = (n.x1 ?? 0) - (n.x0 ?? 0);
          const h = (n.y1 ?? 0) - (n.y0 ?? 0);
          const color = CATEGORY_COLOR[g.category];
          const showLabel = w > 90 && h > 38;
          const stale = g.staleness >= 35;
          return (
            <motion.g
              key={g.key}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              onMouseEnter={() => setHover(g)}
              onMouseLeave={() => setHover((p) => (p?.key === g.key ? null : p))}
              onClick={() => onSelect?.(g)}
              style={{ cursor: onSelect ? "pointer" : "default" }}
            >
              <motion.rect
                initial={{ x: n.x0, y: n.y0, width: w, height: h }}
                animate={{ x: n.x0, y: n.y0, width: w, height: h }}
                transition={{ type: "spring", stiffness: 120, damping: 22 }}
                rx={5}
                fill={color}
                fillOpacity={hover?.key === g.key ? 1 : 0.82}
                stroke={stale ? "#f08a8a" : "transparent"}
                strokeWidth={stale ? 1.5 : 0}
              />
              {showLabel && (
                <motion.text
                  initial={{ x: (n.x0 ?? 0) + 10, y: (n.y0 ?? 0) + 22 }}
                  animate={{ x: (n.x0 ?? 0) + 10, y: (n.y0 ?? 0) + 22 }}
                  className="pointer-events-none select-none"
                  fill="#0e1117"
                  fontSize={13}
                  fontWeight={600}
                >
                  {g.label}
                  {g.count > 1 ? ` ×${g.count}` : ""}
                  <tspan x={(n.x0 ?? 0) + 10} dy={16} fontWeight={400} fontSize={12} fillOpacity={0.75}>
                    {bytes(g.rss)}
                  </tspan>
                </motion.text>
              )}
            </motion.g>
          );
        })}
      </svg>

      {hover && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-base-600 bg-base-900/95 px-3 py-2 text-xs shadow-xl backdrop-blur">
          <div className="font-semibold text-base-100">{hover.label}</div>
          <div className="mt-1 grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 tabular-nums text-base-400">
            <span>memory</span>
            <span className="text-right text-base-200">{bytes(hover.rss)}</span>
            <span>processes</span>
            <span className="text-right text-base-200">{hover.count}</span>
            <span>category</span>
            <span className="text-right text-base-200">{CATEGORY_LABEL[hover.category]}</span>
            {hover.ports.length > 0 && (
              <>
                <span>ports</span>
                <span className="text-right text-base-200">{hover.ports.join(", ")}</span>
              </>
            )}
          </div>
          {hover.reasons.length > 0 && (
            <div className="mt-1.5 flex flex-wrap gap-1">
              {hover.reasons.map((r) => (
                <span key={r} className="rounded bg-crit/20 px-1.5 py-0.5 text-[10px] text-crit-soft">
                  {r}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

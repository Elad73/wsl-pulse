"use client";

import { interpolateRgb } from "d3-interpolate";

const scale = (v: number) => {
  const t = Math.max(0, Math.min(1, v / 100));
  if (t < 0.6) return interpolateRgb("#27303d", "#7fdca4")(t / 0.6);
  if (t < 0.85) return interpolateRgb("#7fdca4", "#f4c87a")((t - 0.6) / 0.25);
  return interpolateRgb("#f4c87a", "#f08a8a")((t - 0.85) / 0.15);
};

export default function CpuStrip({ perCore }: { perCore: number[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {perCore.map((c, i) => (
        <div
          key={i}
          title={`core ${i}: ${c.toFixed(0)}%`}
          className="h-5 w-5 rounded-[3px] transition-colors duration-500"
          style={{ backgroundColor: scale(c) }}
        />
      ))}
    </div>
  );
}

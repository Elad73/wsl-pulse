"use client";

import { motion, useSpring, useTransform } from "framer-motion";
import { useEffect } from "react";
import type { HealthState } from "@/lib/types";
import { STATE_COLOR } from "@/lib/colors";

interface Props {
  value: number; // 0..1 fill fraction
  state: HealthState;
  label: string;
  big: string; // main readout
  sub?: string;
  size?: number;
}

const R = 52;
const CIRC = 2 * Math.PI * R;

export default function Gauge({ value, state, label, big, sub, size = 140 }: Props) {
  const frac = Math.max(0, Math.min(1, value));
  const spring = useSpring(0, { stiffness: 90, damping: 20 });
  useEffect(() => {
    spring.set(frac);
  }, [frac, spring]);
  const dash = useTransform(spring, (v) => `${v * CIRC} ${CIRC}`);
  const color = STATE_COLOR[state];

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg viewBox="0 0 120 120" className="-rotate-90" width={size} height={size}>
          <circle cx="60" cy="60" r={R} fill="none" stroke="#27303d" strokeWidth="10" />
          <motion.circle
            cx="60"
            cy="60"
            r={R}
            fill="none"
            stroke={color}
            strokeWidth="10"
            strokeLinecap="round"
            style={{ strokeDasharray: dash }}
            animate={{ stroke: color }}
            transition={{ duration: 0.6 }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums tracking-tight" style={{ color }}>
            {big}
          </span>
          {sub && <span className="text-[11px] text-base-500 tabular-nums mt-0.5">{sub}</span>}
        </div>
      </div>
      <span className="mt-1 text-xs uppercase tracking-wider text-base-500">{label}</span>
    </div>
  );
}

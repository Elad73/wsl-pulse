import type { Category, HealthState } from "./types";

export const STATE_COLOR: Record<HealthState, string> = {
  good: "#7fdca4",
  warn: "#f4c87a",
  crit: "#f08a8a",
};

export const CATEGORY_COLOR: Record<Category, string> = {
  agent: "#9db8f6",
  server: "#f4a98c",
  browser: "#c5a3f0",
  runtime: "#7fdca4",
  db: "#f4c87a",
  system: "#7c8aa3",
  other: "#5a6678",
};

export const CATEGORY_LABEL: Record<Category, string> = {
  agent: "Agent",
  server: "Dev Server",
  browser: "Browser",
  runtime: "Runtime",
  db: "Database",
  system: "System",
  other: "Other",
};

/** state from a 0..1 fraction against warn/crit thresholds */
export function fracState(frac: number, warn = 0.8, crit = 0.92): HealthState {
  if (frac >= crit) return "crit";
  if (frac >= warn) return "warn";
  return "good";
}

// ---- kill-safety classification -------------------------------------------
// One clear verdict per process/group so the user knows, at a glance, whether
// something is safe to reclaim. Green = safe, amber = pointless (respawns),
// blue = can't (protected), slate = killable but currently active.
export type KillTone = "safe" | "respawns" | "protected" | "active";

export interface KillVerdict {
  tone: KillTone;
  label: string;
  color: string;
}

const STALE_REASON = /idle|orphaned|detached|old/i;

export function killSafety(o: {
  protectedProc: boolean;
  managed: boolean;
  reasons: string[];
  staleness: number;
}): KillVerdict {
  if (o.protectedProc) return { tone: "protected", label: "protected", color: "#9db8f6" };
  if (o.managed) return { tone: "respawns", label: "respawns if killed", color: "#f4c87a" };
  const stale = o.staleness >= 30 || o.reasons.some((r) => STALE_REASON.test(r));
  if (stale) return { tone: "safe", label: "✓ safe to kill", color: "#7fdca4" };
  return { tone: "active", label: "killable · in use", color: "#7c8aa3" };
}

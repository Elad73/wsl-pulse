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

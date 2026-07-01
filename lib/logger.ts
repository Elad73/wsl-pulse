import { appendFile, mkdir, readFile } from "fs/promises";
import path from "path";

// Server-side structured logger. Writes JSON lines to logs/wsl-pulse.log and
// mirrors to the console. Fire-and-forget so it never blocks a request.

const LOG_DIR = path.join(process.cwd(), "logs");
const LOG_FILE = path.join(LOG_DIR, "wsl-pulse.log");

type Level = "info" | "warn" | "error";

let dirReady: Promise<void> | null = null;
function ensureDir() {
  if (!dirReady) dirReady = mkdir(LOG_DIR, { recursive: true }).then(() => undefined).catch(() => undefined);
  return dirReady;
}

// keep a small in-memory ring so the UI can show recent events without tailing a file
const RING_MAX = 200;
const ring: LogEntry[] = [];

export interface LogEntry {
  ts: string;
  level: Level;
  event: string;
  [k: string]: unknown;
}

async function write(level: Level, event: string, data?: Record<string, unknown>) {
  const entry: LogEntry = { ts: new Date().toISOString(), level, event, ...data };
  ring.push(entry);
  if (ring.length > RING_MAX) ring.shift();

  const line = JSON.stringify(entry);
  const consoleFn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
  consoleFn(`[wsl-pulse] ${line}`);

  try {
    await ensureDir();
    await appendFile(LOG_FILE, line + "\n", "utf8");
  } catch {
    /* logging must never throw */
  }
}

export const log = {
  info: (event: string, data?: Record<string, unknown>) => void write("info", event, data),
  warn: (event: string, data?: Record<string, unknown>) => void write("warn", event, data),
  error: (event: string, data?: Record<string, unknown>) => void write("error", event, data),
  // Read from the log FILE, not the in-memory ring: Next.js bundles each API
  // route separately, so the module-level `ring` in the /api/logs route is a
  // different instance than the one the stream/kill/snapshot routes write to
  // (it would always look empty). The file is the shared source of truth and
  // also lets the panel show history that predates the current server process.
  recent: async (limit = 50): Promise<LogEntry[]> => {
    try {
      const txt = await readFile(LOG_FILE, "utf8");
      const lines = txt.split("\n").filter(Boolean);
      const entries: LogEntry[] = [];
      for (const line of lines.slice(-limit)) {
        try {
          entries.push(JSON.parse(line) as LogEntry);
        } catch {
          /* skip a partially-written / malformed line */
        }
      }
      return entries.reverse(); // newest first
    } catch {
      // file missing (nothing logged yet) — fall back to this instance's ring
      return ring.slice(-limit).reverse();
    }
  },
};

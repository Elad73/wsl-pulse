import { exec } from "child_process";
import { promisify } from "util";
import { log } from "@/lib/logger";

const execAsync = promisify(exec);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface DirRow {
  path: string;
  bytes: number;
  reclaimable: boolean;
}
interface DiskPayload {
  root: string;
  total: number | null;
  partial: boolean;
  rows: DirRow[];
  scannedAt: number;
}

// `du` on a 100GB+ tree is genuinely slow, so cache the result per-root and
// serve it instantly on repeat opens. Only the first open (or a stale one) pays
// the scan cost. Module-level cache lives for the server process's lifetime.
const CACHE_TTL_MS = 2 * 60 * 1000;
const cache = new Map<string, DiskPayload>();

// caches that rebuild on demand — safe to delete to reclaim space
const RECLAIMABLE =
  /(node_modules|\.next|\.cache|\.npm|dist|\.turbo|\.venv|__pycache__|target|\.gradle|\.m2)$/;

export async function GET(req: Request) {
  const url = new URL(req.url);
  const root = url.searchParams.get("root") || process.env.HOME || "/root";
  const force = url.searchParams.get("refresh") === "1";

  const cached = cache.get(root);
  if (!force && cached && Date.now() - cached.scannedAt < CACHE_TTL_MS) {
    return Response.json({ ...cached, cached: true });
  }

  const dirs: DirRow[] = [];
  let stdout = "";
  try {
    // -x: one filesystem · -B1: bytes · -d1: one level. A pipeline's exit code is
    // `head`'s, so a `timeout`-killed du still exits 0 — we detect truncation below
    // by the ABSENCE of du's grand-total row (path === root), which prints last.
    const res = await execAsync(`timeout 18 du -x -B1 -d1 "${root}" 2>/dev/null | sort -rn`, {
      maxBuffer: 8 * 1024 * 1024,
    }).catch((e: unknown) => ({ stdout: (e as { stdout?: string })?.stdout ?? "" }));
    stdout = res.stdout;
  } catch (e) {
    log.warn("disk.scan_error", { root, error: String(e) });
  }

  for (const line of stdout.split("\n")) {
    const m = line.match(/^(\d+)\s+(.+)$/);
    if (m) dirs.push({ bytes: parseInt(m[1], 10), path: m[2], reclaimable: RECLAIMABLE.test(m[2]) });
  }

  const totalRow = dirs.find((d) => d.path === root);
  const rows = dirs.filter((d) => d.path !== root).slice(0, 25);
  // no grand-total row ⇒ du was cut short by the timeout ⇒ these are the biggest
  // of only the subtrees that finished, not necessarily the biggest overall.
  const partial = !totalRow;

  const payload: DiskPayload = {
    root,
    total: totalRow?.bytes ?? null,
    partial,
    rows,
    scannedAt: Date.now(),
  };
  cache.set(root, payload);
  return Response.json({ ...payload, cached: false });
}

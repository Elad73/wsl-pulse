import { promises as fs } from "fs";
import { exec } from "child_process";
import { promisify } from "util";
import { log } from "@/lib/logger";

const execAsync = promisify(exec);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KB = 1024;
const GB = 1024 ** 3;

interface WslConfig {
  path: string;
  memoryGB: number | null;
  swapGB: number | null;
  processors: number | null;
  raw: string;
}

// Parse a memory-style value like "20GB" / "8192MB" into GB.
function toGB(n: number, unit: string): number {
  const u = (unit || "GB").toUpperCase();
  const bytes = u.startsWith("G") ? n * GB : u.startsWith("M") ? n * 1024 ** 2 : u.startsWith("K") ? n * KB : n;
  return bytes / GB;
}

async function readMemTotalGB(): Promise<number> {
  try {
    const txt = await fs.readFile("/proc/meminfo", "utf8");
    const m = txt.match(/MemTotal:\s+(\d+)/);
    return m ? (parseInt(m[1], 10) * KB) / GB : 0;
  } catch {
    return 0;
  }
}

// Find the active .wslconfig: WSL sizes the VM to the *active* ceiling, so the
// config whose memory is closest to MemTotal is the live one (others are stale
// profiles). Returns its parsed values + raw text so a write can preserve keys.
async function findActiveConfig(memTotalGB: number): Promise<WslConfig | null> {
  const candidates: string[] = [];
  try {
    for (const u of await fs.readdir("/mnt/c/Users")) candidates.push(`/mnt/c/Users/${u}/.wslconfig`);
  } catch {
    return null;
  }
  const parsed: WslConfig[] = [];
  for (const path of candidates) {
    try {
      const raw = await fs.readFile(path, "utf8");
      const mem = raw.match(/^\s*memory\s*=\s*(\d+)\s*([GMK]?B?)/im);
      const swp = raw.match(/^\s*swap\s*=\s*(\d+)\s*([GMK]?B?)/im);
      const cpu = raw.match(/^\s*processors\s*=\s*(\d+)/im);
      parsed.push({
        path,
        memoryGB: mem ? toGB(parseInt(mem[1], 10), mem[2]) : null,
        swapGB: swp ? toGB(parseInt(swp[1], 10), swp[2]) : null,
        processors: cpu ? parseInt(cpu[1], 10) : null,
        raw,
      });
    } catch {
      /* absent for this profile */
    }
  }
  if (!parsed.length) return null;
  // closest active memory to MemTotal; fall back to first if none set memory
  return parsed.reduce((a, b) => {
    const da = a.memoryGB == null ? Infinity : Math.abs(a.memoryGB - memTotalGB);
    const db = b.memoryGB == null ? Infinity : Math.abs(b.memoryGB - memTotalGB);
    return db < da ? b : a;
  });
}

// PowerShell CIM cold-starts over WSL interop are slow (seconds) and flaky, so
// cache the host-memory read — physical RAM never changes and Windows-free drifts
// slowly. We pay the CIM cost at most once per TTL; everything else is cheap.
let hostMemCache: { hostRamGB: number; winFreeGB: number; ts: number } | null = null;
const HOST_MEM_TTL = 60_000;

async function readHostMem(): Promise<{ hostRamGB: number; winFreeGB: number }> {
  if (hostMemCache && hostMemCache.hostRamGB > 0 && Date.now() - hostMemCache.ts < HOST_MEM_TTL) {
    return { hostRamGB: hostMemCache.hostRamGB, winFreeGB: hostMemCache.winFreeGB };
  }
  let hostRamGB = 0;
  let winFreeGB = 0;
  try {
    // ONE CIM call, JSON out, no `$` vars (the shell would expand them). Generous
    // timeout because the first interop call after idle can take many seconds.
    const ps = await execAsync(
      `powershell.exe -NoProfile -Command "Get-CimInstance Win32_OperatingSystem | Select-Object TotalVisibleMemorySize,FreePhysicalMemory | ConvertTo-Json -Compress"`,
      { maxBuffer: 1 << 20, timeout: 12000 }
    );
    const j = JSON.parse(ps.stdout.replace(/\r/g, "").trim());
    hostRamGB = (Number(j.TotalVisibleMemorySize) || 0) / (1024 * 1024); // KB → GB
    winFreeGB = (Number(j.FreePhysicalMemory) || 0) / (1024 * 1024);
  } catch (e) {
    log.warn("capacity.host_read_error", { error: String(e) });
  }
  if (hostRamGB > 0) hostMemCache = { hostRamGB, winFreeGB, ts: Date.now() };
  return { hostRamGB, winFreeGB };
}

async function readHost(): Promise<{ hostRamGB: number; winFreeGB: number; cores: number; cFreeGB: number; cTotalGB: number }> {
  const out = { hostRamGB: 0, winFreeGB: 0, cores: 0, cFreeGB: 0, cTotalGB: 0 };
  try {
    const nproc = await execAsync("nproc").catch(() => ({ stdout: "0" }));
    out.cores = parseInt(nproc.stdout.trim(), 10) || 0;
  } catch {
    /* ignore */
  }
  // C: size/free straight from the mounted drive — no fragile WMI quoting
  try {
    const df = await execAsync("df -kP /mnt/c 2>/dev/null");
    const p = df.stdout.trim().split("\n").slice(-1)[0].split(/\s+/);
    if (p.length >= 4) {
      out.cTotalGB = (parseInt(p[1], 10) * KB) / GB;
      out.cFreeGB = (parseInt(p[3], 10) * KB) / GB;
    }
  } catch {
    /* /mnt/c may not be mounted */
  }
  const mem = await readHostMem();
  out.hostRamGB = mem.hostRamGB;
  out.winFreeGB = mem.winFreeGB;
  return out;
}

export async function GET() {
  const memTotalGB = await readMemTotalGB();
  const [host, cfg] = await Promise.all([readHost(), findActiveConfig(memTotalGB)]);
  return Response.json({
    host,
    memTotalGB,
    config: cfg
      ? { path: cfg.path, memoryGB: cfg.memoryGB, swapGB: cfg.swapGB, processors: cfg.processors }
      : null,
  });
}

// Update memory/swap/processors in the active .wslconfig, preserving every other
// key and comment. Backs up the current file first. Does NOT restart WSL — that
// destructive step (`wsl --shutdown`) is left to the user on purpose.
export async function POST(req: Request) {
  let body: { memoryGB?: number; swapGB?: number; processors?: number };
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "invalid JSON body" }, { status: 400 });
  }

  const memTotalGB = await readMemTotalGB();
  const [host, cfg] = await Promise.all([readHost(), findActiveConfig(memTotalGB)]);
  if (!cfg) {
    return Response.json({ ok: false, error: "no active .wslconfig found under /mnt/c/Users" }, { status: 404 });
  }

  // ---- FAIL CLOSED: never write without known host limits to validate against.
  // (An unreadable host must block the write, not bypass the guard.) ----
  if (!host.hostRamGB || !host.cores) {
    return Response.json(
      { ok: false, error: "could not read host RAM/CPU limits — refusing to write without them. Try again." },
      { status: 503 }
    );
  }

  // ---- validate against host hard limits ----
  const WIN_RESERVE_GB = 4; // never starve Windows below this
  const memoryGB = Math.round(Number(body.memoryGB));
  const swapGB = Math.round(Number(body.swapGB));
  const processors = Math.round(Number(body.processors));
  const errors: string[] = [];
  if (!Number.isFinite(memoryGB) || memoryGB < 2) errors.push("memory must be ≥ 2 GB");
  if (memoryGB > Math.floor(host.hostRamGB) - WIN_RESERVE_GB)
    errors.push(
      `memory ${memoryGB} GB leaves < ${WIN_RESERVE_GB} GB for Windows (host ${host.hostRamGB.toFixed(0)} GB)`
    );
  if (!Number.isFinite(swapGB) || swapGB < 0) errors.push("swap must be ≥ 0 GB");
  if (host.cFreeGB && swapGB > Math.floor(host.cFreeGB))
    errors.push(`swap ${swapGB} GB exceeds free C: space (${host.cFreeGB.toFixed(0)} GB)`);
  if (!Number.isFinite(processors) || processors < 1) errors.push("processors must be ≥ 1");
  if (processors > host.cores) errors.push(`processors ${processors} exceeds host cores (${host.cores})`);
  if (errors.length) return Response.json({ ok: false, error: errors.join("; ") }, { status: 422 });

  // ---- rewrite, preserving other keys ----
  const setKey = (raw: string, key: string, value: string): string => {
    const re = new RegExp(`^(\\s*${key}\\s*=).*$`, "im");
    if (re.test(raw)) return raw.replace(re, `$1${value}`);
    // insert after the [wsl2] header, or append a section if none
    if (/^\s*\[wsl2\]/im.test(raw)) return raw.replace(/^(\s*\[wsl2\]\s*)$/im, `$1\n${key}=${value}`);
    return `${raw.trim()}\n[wsl2]\n${key}=${value}\n`;
  };

  let next = cfg.raw;
  next = setKey(next, "memory", `${memoryGB}GB`);
  next = setKey(next, "swap", `${swapGB}GB`);
  next = setKey(next, "processors", `${processors}`);

  const backup = `${cfg.path}.bak-${Math.round(memTotalGB)}g-${Date.now()}`;
  try {
    await fs.copyFile(cfg.path, backup);
    await fs.writeFile(cfg.path, next, "utf8");
  } catch (e) {
    log.error("capacity.write_error", { error: String(e) });
    return Response.json({ ok: false, error: `write failed: ${String(e)}` }, { status: 500 });
  }

  log.warn("capacity.wslconfig_written", { path: cfg.path, backup, memoryGB, swapGB, processors });
  return Response.json({
    ok: true,
    path: cfg.path,
    backup,
    written: next,
    applyCommand: "wsl --shutdown",
    note: "Config written & backed up. WSL was NOT restarted — run the apply command yourself when ready.",
  });
}

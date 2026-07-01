import { promises as fs } from "fs";
import { execSync } from "child_process";
import type {
  Category,
  CpuSnapshot,
  DiskSnapshot,
  HealthState,
  LaunchVerdict,
  MemorySnapshot,
  ProcGroup,
  ProcInfo,
  Snapshot,
} from "./types";

const KB = 1024;
const PAGE = 4096;

// ---- clock ticks per second (for starttime / cpu time) ----
let CLK_TCK = 100;
try {
  CLK_TCK = parseInt(execSync("getconf CLK_TCK").toString().trim(), 10) || 100;
} catch {
  CLK_TCK = 100;
}

// ---- per-pid + cpu deltas across collect() calls ----
interface CpuSample {
  total: number; // process utime+stime in ticks
  ts: number;
}
const prevProcCpu = new Map<number, CpuSample>();
let prevCpuTotals: { idle: number; total: number; perCore: { idle: number; total: number }[] } | null =
  null;

// ---- our own process tree (never killable) ----
const SELF_PID = process.pid;
let selfTree: Set<number> | null = null;

async function readMeminfo(): Promise<Record<string, number>> {
  const txt = await fs.readFile("/proc/meminfo", "utf8");
  const out: Record<string, number> = {};
  for (const line of txt.split("\n")) {
    const m = line.match(/^(\w+):\s+(\d+)/);
    if (m) out[m[1]] = parseInt(m[2], 10) * KB; // bytes
  }
  return out;
}

async function readWslCeiling(memTotal: number): Promise<{ ceiling: number; source: "wslconfig" | "memtotal" }> {
  // .wslconfig lives on the Windows side; multiple user profiles may each have
  // one (incl. stale machine accounts). WSL2 sizes the VM's RAM to the *active*
  // ceiling, so MemTotal ≈ the real ceiling — pick the candidate closest to it.
  const candidates: string[] = [];
  try {
    const users = await fs.readdir("/mnt/c/Users");
    for (const u of users) candidates.push(`/mnt/c/Users/${u}/.wslconfig`);
  } catch {
    /* /mnt/c may not exist (non-WSL or no Windows mount) */
  }

  const parsed: number[] = [];
  for (const path of candidates) {
    try {
      const txt = await fs.readFile(path, "utf8");
      const m = txt.match(/^\s*memory\s*=\s*(\d+)\s*([GMK]?B?)/im);
      if (m) {
        const n = parseInt(m[1], 10);
        const unit = (m[2] || "GB").toUpperCase();
        const mult =
          unit.startsWith("G") ? 1024 ** 3 : unit.startsWith("M") ? 1024 ** 2 : unit.startsWith("K") ? 1024 : 1;
        parsed.push(n * mult);
      }
    } catch {
      /* file absent for this profile — keep trying */
    }
  }

  if (parsed.length) {
    // closest to MemTotal, but only trust it if within 30% (else config is stale)
    const best = parsed.reduce((a, b) => (Math.abs(b - memTotal) < Math.abs(a - memTotal) ? b : a));
    if (memTotal === 0 || Math.abs(best - memTotal) / memTotal <= 0.3) {
      return { ceiling: best, source: "wslconfig" };
    }
  }
  return { ceiling: memTotal, source: "memtotal" };
}

async function readOvercommit(): Promise<number> {
  try {
    return parseInt((await fs.readFile("/proc/sys/vm/overcommit_memory", "utf8")).trim(), 10);
  } catch {
    return 0;
  }
}

async function readUptime(): Promise<number> {
  const txt = await fs.readFile("/proc/uptime", "utf8");
  return parseFloat(txt.split(" ")[0]);
}

async function readLoad(): Promise<[number, number, number]> {
  const txt = await fs.readFile("/proc/loadavg", "utf8");
  const p = txt.split(" ");
  return [parseFloat(p[0]), parseFloat(p[1]), parseFloat(p[2])];
}

async function readCpu(cores: number, load: [number, number, number]): Promise<CpuSnapshot> {
  const txt = await fs.readFile("/proc/stat", "utf8");
  const lines = txt.split("\n").filter((l) => l.startsWith("cpu"));
  const parse = (l: string) => {
    const v = l.trim().split(/\s+/).slice(1).map(Number);
    const idle = v[3] + (v[4] || 0); // idle + iowait
    const total = v.reduce((a, b) => a + b, 0);
    return { idle, total };
  };
  const aggLine = lines.find((l) => /^cpu\s/.test(l))!;
  const coreLines = lines.filter((l) => /^cpu\d/.test(l));
  const agg = parse(aggLine);
  const perCoreNow = coreLines.map(parse);

  let overall = 0;
  let perCore: number[] = new Array(perCoreNow.length).fill(0);
  if (prevCpuTotals) {
    const dt = agg.total - prevCpuTotals.total;
    const di = agg.idle - prevCpuTotals.idle;
    overall = dt > 0 ? Math.max(0, Math.min(100, (1 - di / dt) * 100)) : 0;
    perCore = perCoreNow.map((c, i) => {
      const p = prevCpuTotals!.perCore[i];
      if (!p) return 0;
      const ct = c.total - p.total;
      const ci = c.idle - p.idle;
      return ct > 0 ? Math.max(0, Math.min(100, (1 - ci / ct) * 100)) : 0;
    });
  }
  prevCpuTotals = { idle: agg.idle, total: agg.total, perCore: perCoreNow };

  return { overall, perCore, cores, load1: load[0], load5: load[1], load15: load[2] };
}

async function readDisks(): Promise<DiskSnapshot[]> {
  try {
    const out = execSync("df -kP / /mnt/c 2>/dev/null", { encoding: "utf8" });
    const rows: DiskSnapshot[] = [];
    for (const line of out.split("\n").slice(1)) {
      const p = line.trim().split(/\s+/);
      if (p.length < 6) continue;
      const total = parseInt(p[1], 10) * KB;
      const used = parseInt(p[2], 10) * KB;
      rows.push({
        filesystem: p[0],
        total,
        used,
        usePct: total > 0 ? (used / total) * 100 : 0,
        mount: p[5],
      });
    }
    return rows;
  } catch {
    return [];
  }
}

function categorize(comm: string, cmdline: string): Category {
  const c = cmdline.toLowerCase();
  const n = comm.toLowerCase();
  if (/\bclaude\b/.test(c) || n === "claude") return "agent";
  if (/(next dev|next-server|vite|webpack|nodemon|ng serve|rails server|\bpnpm\b.*\bdev\b|npm run dev|react-scripts)/.test(c))
    return "server";
  if (/(chrome|chromium|playwright|puppeteer|msedge|firefox|headless_shell)/.test(c)) return "browser";
  if (/(postgres|mysqld|redis-server|mongod|memcached)/.test(c)) return "db";
  if (/(systemd|\/init\b|dbus|pm2|docker|containerd|tmux|sshd|cron|rsyslog|snapfuse|wslservice)/.test(c))
    return "system";
  if (/(node|python|ruby|java|deno|bun|php|dotnet|go run)/.test(c) || ["node", "python3", "python", "ruby", "java"].includes(n))
    return "runtime";
  return "other";
}

// Friendly project label from a process's working directory. The project root
// is wherever the repo's `.git` lives — walk up from cwd to find it (this also
// resolves a monorepo subdir like …/repo/apps/web back to the repo name).
// Falls back to the cwd basename when nothing is a git repo. Cached per cwd
// since working dirs are stable for a process's lifetime.
const projectCache = new Map<string, string>();
function basename(p: string): string {
  const parts = p.split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "/";
}
async function projectForCwd(cwd: string): Promise<string> {
  if (!cwd) return "—";
  const cached = projectCache.get(cwd);
  if (cached !== undefined) return cached;

  let result = "";
  let dir = cwd;
  for (let i = 0; i < 8 && dir && dir !== "/"; i++) {
    try {
      await fs.access(`${dir}/.git`);
      result = basename(dir);
      break;
    } catch {
      const cut = dir.lastIndexOf("/");
      dir = cut > 0 ? dir.slice(0, cut) : "/";
    }
  }
  if (!result) result = basename(cwd); // not a git repo -> use the cwd folder name

  projectCache.set(cwd, result);
  return result;
}

// processes that a parent auto-restarts: killing them is futile while the owner
// (e.g. the Claude session that spawned the MCP server) is alive.
const MANAGED_RE = /(playwright-mcp|@playwright\/mcp|@modelcontextprotocol|\bmcp@|npm exec)/;
function isManaged(cmdline: string): boolean {
  return MANAGED_RE.test(cmdline);
}

const BROWSER_BIN_RE = /(\/chrome\b|chromium|headless_shell|msedge|\/firefox\b|chrome --type)/;

function toolKey(comm: string, cmdline: string, cat: Category): string {
  if (cat === "agent") return "claude";
  // MCP servers are node processes, NOT the browser — label them honestly so a
  // "Playwright Chrome" row isn't really a pile of respawning MCP servers.
  if (/(playwright-mcp|@playwright\/mcp)/.test(cmdline)) return "playwright-mcp";
  if (cat === "browser" && BROWSER_BIN_RE.test(cmdline)) {
    if (/playwright|ms-playwright/.test(cmdline)) return "playwright-chrome";
    return "chrome";
  }
  if (cat === "server") {
    const m = cmdline.match(/(next|vite|webpack|nodemon|react-scripts)/);
    return `devserver:${m ? m[1] : comm}`;
  }
  return comm || "unknown";
}

async function readProcs(uptimeSec: number, ports: Map<number, number[]>): Promise<ProcInfo[]> {
  const now = Date.now();
  const pids = (await fs.readdir("/proc")).filter((d) => /^\d+$/.test(d)).map(Number);
  const procs: ProcInfo[] = [];
  const live = new Set<number>();

  for (const pid of pids) {
    try {
      const [statRaw, statusRaw, cmdRaw, cwd] = await Promise.all([
        fs.readFile(`/proc/${pid}/stat`, "utf8"),
        fs.readFile(`/proc/${pid}/status`, "utf8").catch(() => ""),
        fs.readFile(`/proc/${pid}/cmdline`, "utf8").catch(() => ""),
        fs.readlink(`/proc/${pid}/cwd`).catch(() => ""),
      ]);

      // comm is wrapped in (), may contain spaces/parens -> split on last ')'
      const close = statRaw.lastIndexOf(")");
      const comm = statRaw.slice(statRaw.indexOf("(") + 1, close);
      const rest = statRaw.slice(close + 2).split(" ");
      // rest[0]=state rest[1]=ppid ... fields are (index = statfield-3)
      const ppid = parseInt(rest[1], 10);
      const tty = parseInt(rest[4], 10); // tty_nr (field 7)
      const utime = parseInt(rest[11], 10); // field 14
      const stime = parseInt(rest[12], 10); // field 15
      const starttime = parseInt(rest[19], 10); // field 22

      const cpuTimeTicks = utime + stime;
      const cpuTimeSec = cpuTimeTicks / CLK_TCK;
      const ageSec = Math.max(0, uptimeSec - starttime / CLK_TCK);

      // RSS from status (VmRSS, kB); fallback to stat rss pages
      let rss = 0;
      const m = statusRaw.match(/VmRSS:\s+(\d+)/);
      if (m) rss = parseInt(m[1], 10) * KB;
      else rss = parseInt(rest[21], 10) * PAGE; // field 24 rss in pages

      // VmSwap (kB) — how much of this process has been pushed to swap; absent
      // from status for kernel threads and processes with nothing swapped out.
      let swap = 0;
      const sm = statusRaw.match(/VmSwap:\s+(\d+)/);
      if (sm) swap = parseInt(sm[1], 10) * KB;

      // instantaneous cpu via delta
      let cpu = 0;
      const prev = prevProcCpu.get(pid);
      if (prev) {
        const dTicks = cpuTimeTicks - prev.total;
        const dSec = (now - prev.ts) / 1000;
        if (dSec > 0) cpu = Math.max(0, Math.min(100, (dTicks / CLK_TCK / dSec) * 100));
      }
      prevProcCpu.set(pid, { total: cpuTimeTicks, ts: now });
      live.add(pid);

      const cmdline = cmdRaw.replace(/\0/g, " ").trim() || `[${comm}]`;
      const category = categorize(comm, cmdline);

      const orphaned = ppid === 1 && pid !== 1;
      const hasTty = tty !== 0;

      // ---- staleness scoring ----
      const reasons: string[] = [];
      let score = 0;
      const ageH = ageSec / 3600;
      if (ageH >= 1) {
        const ageScore = Math.min(45, (ageH / 48) * 45);
        score += ageScore;
        reasons.push(ageH >= 24 ? `${Math.round(ageH / 24)}d old` : `${Math.round(ageH)}h old`);
      }
      if (cpu < 1 && rss > 50 * 1024 * 1024 && ageH >= 1) {
        score += 20;
        reasons.push("idle");
      }
      if (orphaned) {
        score += 25;
        reasons.push("orphaned");
      }
      if (!hasTty && (category === "agent" || category === "server")) {
        score += 15;
        reasons.push("detached");
      }
      const managed = isManaged(cmdline);
      if (managed) reasons.push("↻ respawns");
      score = Math.min(100, Math.round(score));

      procs.push({
        pid,
        ppid,
        comm,
        cmdline,
        category,
        rss,
        swap,
        cpu,
        ageSec,
        cpuTimeSec,
        hasTty,
        orphaned,
        staleness: score,
        reasons,
        toolKey: toolKey(comm, cmdline, category),
        protectedProc: false, // filled later
        ports: ports.get(pid) ?? [],
        cwd,
        project: await projectForCwd(cwd),
        managed,
      });
    } catch {
      // pid vanished mid-read or permission denied — skip, never crash
    }
  }

  // cleanup dead pids from cpu cache
  for (const k of prevProcCpu.keys()) if (!live.has(k)) prevProcCpu.delete(k);

  // ---- mark our own process tree as protected ----
  const byPid = new Map(procs.map((p) => [p.pid, p]));
  if (!selfTree) selfTree = new Set<number>();
  selfTree.clear();
  // ancestors of self
  let cur: number | undefined = SELF_PID;
  const guard = new Set<number>();
  while (cur && cur > 1 && !guard.has(cur)) {
    guard.add(cur);
    selfTree.add(cur);
    cur = byPid.get(cur)?.ppid;
  }
  // descendants of self (BFS)
  const childrenOf = new Map<number, number[]>();
  for (const p of procs) {
    if (!childrenOf.has(p.ppid)) childrenOf.set(p.ppid, []);
    childrenOf.get(p.ppid)!.push(p.pid);
  }
  const stack = [SELF_PID];
  while (stack.length) {
    const x = stack.pop()!;
    selfTree.add(x);
    for (const ch of childrenOf.get(x) ?? []) stack.push(ch);
  }
  for (const p of procs) {
    const critical = p.pid === 1 || /(systemd|init|wslservice|dbus)/.test(p.comm);
    p.protectedProc = critical || selfTree.has(p.pid);
  }

  return procs;
}

async function readPorts(): Promise<Map<number, number[]>> {
  // map listening port -> pid via ss; best-effort
  const map = new Map<number, number[]>();
  try {
    const out = execSync("ss -ltnpH 2>/dev/null", { encoding: "utf8" });
    for (const line of out.split("\n")) {
      const portM = line.match(/:(\d+)\s/);
      const pidM = line.match(/pid=(\d+)/);
      if (portM && pidM) {
        const port = parseInt(portM[1], 10);
        const pid = parseInt(pidM[1], 10);
        if (!map.has(pid)) map.set(pid, []);
        if (!map.get(pid)!.includes(port)) map.get(pid)!.push(port);
      }
    }
  } catch {
    /* ss may need privileges; ignore */
  }
  return map;
}

function buildGroups(procs: ProcInfo[]): ProcGroup[] {
  const m = new Map<string, ProcInfo[]>();
  for (const p of procs) {
    if (!m.has(p.toolKey)) m.set(p.toolKey, []);
    m.get(p.toolKey)!.push(p);
  }
  const groups: ProcGroup[] = [];
  for (const [key, list] of m) {
    const rss = list.reduce((a, b) => a + b.rss, 0);
    const cpu = list.reduce((a, b) => a + b.cpu, 0);
    const oldest = Math.max(...list.map((p) => p.ageSec));
    const staleness = Math.max(...list.map((p) => p.staleness));
    const reasons = Array.from(new Set(list.flatMap((p) => p.reasons)));
    const ports = Array.from(new Set(list.flatMap((p) => p.ports)));
    groups.push({
      key,
      label: prettyLabel(key, list[0]),
      category: list[0].category,
      count: list.length,
      rss,
      cpu,
      oldestAgeSec: oldest,
      staleness,
      reasons,
      pids: list.map((p) => p.pid),
      protectedGroup: list.every((p) => p.protectedProc),
      ports,
      managed: list.some((p) => p.managed),
    });
  }
  return groups.sort((a, b) => b.rss - a.rss);
}

function prettyLabel(key: string, sample: ProcInfo): string {
  if (key === "claude") return "claude agents";
  if (key === "chrome") return "Chrome";
  if (key === "playwright-chrome") return "Playwright Chrome";
  if (key === "playwright-mcp") return "Playwright MCP servers";
  if (key.startsWith("devserver:")) return `${key.split(":")[1]} dev server`;
  return sample.comm || key;
}

function computeVerdict(mem: MemorySnapshot, overcommit: number): LaunchVerdict {
  // Honest signal = free RAM + swap pressure, NOT MemAvailable (see PRD §2.1.1)
  const freeGB = mem.free / 1024 ** 3;
  const swapPct = mem.swapTotal > 0 ? (mem.swapUsed / mem.swapTotal) * 100 : 0;
  const usedPct = (mem.used / mem.ceiling) * 100;

  let state: HealthState = "good";
  if (freeGB < 0.8 || usedPct > 92 || swapPct > 70) state = "crit";
  else if (freeGB < 2 || usedPct > 80 || swapPct > 40) state = "warn";

  const headline =
    state === "good" ? "Safe to launch" : state === "warn" ? "Tight — launch with care" : "Will likely fail";
  const detail =
    state === "good"
      ? `${freeGB.toFixed(1)} GB free, swap ${swapPct.toFixed(0)}%`
      : state === "warn"
        ? `Only ${freeGB.toFixed(1)} GB free; swap at ${swapPct.toFixed(0)}% — consider cleanup`
        : `${freeGB.toFixed(1)} GB free, swap ${swapPct.toFixed(0)}% — clean up before launching`;
  return { state, headline, detail };
}

export async function collect(): Promise<Snapshot> {
  const ports = await readPorts();
  const [meminfo, uptimeSec, load, overcommitMode] = await Promise.all([
    readMeminfo(),
    readUptime(),
    readLoad(),
    readOvercommit(),
  ]);
  const cores = (() => {
    try {
      return parseInt(execSync("nproc").toString().trim(), 10);
    } catch {
      return load ? 1 : 1;
    }
  })();

  const memTotal = meminfo["MemTotal"] ?? 0;
  const { ceiling, source } = await readWslCeiling(memTotal);
  const swapTotal = meminfo["SwapTotal"] ?? 0;
  const swapUsed = swapTotal - (meminfo["SwapFree"] ?? 0);
  const memory: MemorySnapshot = {
    total: memTotal,
    free: meminfo["MemFree"] ?? 0,
    available: meminfo["MemAvailable"] ?? 0,
    used: memTotal - (meminfo["MemAvailable"] ?? meminfo["MemFree"] ?? 0),
    ceiling,
    ceilingSource: source,
    swapTotal,
    swapUsed,
    committedAS: meminfo["Committed_AS"] ?? 0,
    commitLimit: meminfo["CommitLimit"] ?? 0,
  };

  const [cpu, disks, processes] = await Promise.all([
    readCpu(cores, load),
    readDisks(),
    readProcs(uptimeSec, ports),
  ]);

  const groups = buildGroups(processes);
  // Cleanup candidates = real, killable consumers. Exclude the monitor's own
  // tree (protected), interactive shells, and system processes; surface dev
  // servers / browsers / agents and anything genuinely stale, biggest first.
  const SHELLS = /^(-?bash|-?sh|-?zsh|fish|login|tmux|ssh)$/;
  const ALWAYS_SHOW = new Set(["server", "browser", "agent"]);
  const cleanup = groups
    .filter(
      (g) =>
        !g.protectedGroup &&
        !SHELLS.test(g.key) &&
        g.category !== "system" &&
        g.rss > 120 * 1024 * 1024 &&
        (ALWAYS_SHOW.has(g.category) || g.staleness >= 30 || g.reasons.includes("orphaned"))
    )
    .sort((a, b) => b.rss - a.rss)
    .slice(0, 6);

  const verdict = computeVerdict(memory, overcommitMode);
  const health = verdict.state;

  return {
    ts: Date.now(),
    uptimeSec,
    overcommitMode,
    memory,
    cpu,
    disks,
    processes: processes.sort((a, b) => b.rss - a.rss),
    groups,
    cleanup,
    verdict,
    health,
  };
}

import { promises as fs } from "fs";

const SELF_PID = process.pid;

/** Build the set of PIDs that must never be killed: PID 1, critical
 *  system procs, and this server's own ancestor + descendant tree. */
async function protectedSet(): Promise<Set<number>> {
  const safe = new Set<number>([1, SELF_PID]);
  const ppidOf = new Map<number, number>();
  const commOf = new Map<number, string>();
  const childrenOf = new Map<number, number[]>();

  let pids: number[] = [];
  try {
    pids = (await fs.readdir("/proc")).filter((d) => /^\d+$/.test(d)).map(Number);
  } catch {
    return safe;
  }

  for (const pid of pids) {
    try {
      const stat = await fs.readFile(`/proc/${pid}/stat`, "utf8");
      const close = stat.lastIndexOf(")");
      const comm = stat.slice(stat.indexOf("(") + 1, close);
      const ppid = parseInt(stat.slice(close + 2).split(" ")[1], 10);
      ppidOf.set(pid, ppid);
      commOf.set(pid, comm);
      if (!childrenOf.has(ppid)) childrenOf.set(ppid, []);
      childrenOf.get(ppid)!.push(pid);
    } catch {
      /* vanished */
    }
  }

  // critical comms
  for (const [pid, comm] of commOf) {
    if (/(systemd|init|wslservice|dbus|wsl)/.test(comm)) safe.add(pid);
  }

  // ancestors of self
  let cur: number | undefined = SELF_PID;
  const seen = new Set<number>();
  while (cur && cur > 1 && !seen.has(cur)) {
    seen.add(cur);
    safe.add(cur);
    cur = ppidOf.get(cur);
  }
  // descendants of self
  const stack = [SELF_PID];
  while (stack.length) {
    const x = stack.pop()!;
    safe.add(x);
    for (const c of childrenOf.get(x) ?? []) stack.push(c);
  }

  return safe;
}

export interface KillResult {
  pid: number;
  ok: boolean;
  reason: string;
}

export async function killPids(pids: number[], signal: "SIGTERM" | "SIGKILL" = "SIGTERM"): Promise<KillResult[]> {
  const safe = await protectedSet();
  const results: KillResult[] = [];
  for (const pid of pids) {
    if (!Number.isInteger(pid) || pid <= 1) {
      results.push({ pid, ok: false, reason: "invalid pid" });
      continue;
    }
    if (safe.has(pid)) {
      results.push({ pid, ok: false, reason: "protected (system or monitor's own tree)" });
      continue;
    }
    try {
      process.kill(pid, signal);
      results.push({ pid, ok: true, reason: `sent ${signal}` });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      results.push({ pid, ok: false, reason: msg });
    }
  }
  return results;
}

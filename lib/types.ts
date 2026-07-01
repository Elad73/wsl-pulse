export type HealthState = "good" | "warn" | "crit";

export type Category =
  | "agent"
  | "server"
  | "browser"
  | "runtime"
  | "db"
  | "system"
  | "other";

export interface MemorySnapshot {
  total: number; // bytes
  free: number;
  available: number;
  used: number;
  ceiling: number; // WSL2 configured ceiling (bytes), or total if unknown
  ceilingSource: "wslconfig" | "memtotal";
  swapTotal: number;
  swapUsed: number;
  committedAS: number;
  commitLimit: number;
}

export interface CpuSnapshot {
  overall: number; // 0..100
  perCore: number[]; // 0..100 each
  cores: number;
  load1: number;
  load5: number;
  load15: number;
}

export interface DiskSnapshot {
  mount: string;
  filesystem: string;
  total: number;
  used: number;
  usePct: number;
}

export interface ProcInfo {
  pid: number;
  ppid: number;
  comm: string;
  cmdline: string;
  category: Category;
  rss: number; // bytes (resident)
  swap: number; // bytes resident in swap (VmSwap)
  cpu: number; // 0..100 instantaneous
  ageSec: number;
  cpuTimeSec: number; // cumulative cpu seconds
  hasTty: boolean;
  orphaned: boolean;
  staleness: number; // 0..100
  reasons: string[];
  toolKey: string; // grouping key by tool
  protectedProc: boolean; // own session / critical -> cannot kill
  ports: number[];
  cwd: string; // working dir (which project the process runs in)
  project: string; // friendly project label derived from cwd
  managed: boolean; // auto-respawned by a parent (e.g. MCP servers) -> killing is futile while owner lives
}

export interface ProcGroup {
  key: string;
  label: string;
  category: Category;
  count: number;
  rss: number;
  cpu: number;
  oldestAgeSec: number;
  staleness: number;
  reasons: string[];
  pids: number[];
  protectedGroup: boolean;
  ports: number[];
  managed: boolean; // any member is auto-respawned -> the group will reappear after a kill
}

export interface LaunchVerdict {
  state: HealthState;
  headline: string;
  detail: string;
}

export interface Snapshot {
  ts: number;
  uptimeSec: number;
  overcommitMode: number;
  memory: MemorySnapshot;
  cpu: CpuSnapshot;
  disks: DiskSnapshot[];
  processes: ProcInfo[];
  groups: ProcGroup[];
  cleanup: ProcGroup[];
  verdict: LaunchVerdict;
  health: HealthState;
}

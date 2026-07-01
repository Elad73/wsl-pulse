# WSL Pulse

> A highly visual, real-time observability dashboard for **WSL2** — see what's eating your
> memory, which processes are stale, and kill them in one click before a new CLI fails to launch.

![WSL Pulse dashboard](./docs/screenshot.png)

WSL Pulse was born from a recurring, concrete failure: new CLIs and tools refusing to start
inside WSL because memory had been silently exhausted by **stale agents, forgotten dev servers,
and orphaned browser fleets**. Windows Task Manager only shows one opaque `vmmem` blob; `htop`
is text-dense and has no notion of "stale" or of WSL's real memory ceiling. WSL Pulse turns that
forensic `ps | sort | kill` investigation into a 5-second glance and a guard-railed button.

> **This is an example project.** It's intentionally small, dependency-light, and readable — a
> worked example of building a live system dashboard: streaming real `/proc` data over SSE,
> hand-built SVG data-viz (no chart library), and performing guard-railed system actions safely.

---

## Quickstart

```bash
npm install
npm run dev        # http://localhost:4750
npm run stop       # stop the dev server
```

Runs entirely on `localhost`, reads only your own processes, makes no network calls, and needs
no root. (Designed for and tested on WSL2; it will also run on plain Linux, where the WSL
"ceiling" simply falls back to total RAM.)

---

## What it shows

- **Launch-readiness verdict** — the one question you actually ask: *"can I safely start another
  tool right now?"* Keyed off **free RAM + swap**, deliberately **not** `MemAvailable` (see the
  design note below).
- **Memory vs the real WSL2 ceiling** — read from `.wslconfig`, not just raw Linux totals.
- **Swap, CPU (with a per-core heat strip), and disk** gauges with short trend sparklines.
- **Process treemap** — area = resident memory, color = category, processes grouped by tool.
- **Cleanup candidates** — stale / orphaned / dev-server processes with reclaim estimates and a
  one-click, confirm-gated kill (SIGTERM → SIGKILL escalation).
- **Drill-down** — click any treemap cell or cleanup row to inspect its processes: the **project**
  each runs in (resolved from `/proc/<pid>/cwd` → git repo root), cmdline, RSS, CPU, age, and a
  per-process kill, with a "by project" breakdown. Auto-respawning processes (e.g. MCP servers)
  are marked `↻ respawns`.
- **Per-widget drill-in** — every gauge is clickable. **Memory / Swap / CPU** open a ranked list
  of the top consumers (per-process kill included); **Disk** opens a filesystem breakdown with the
  biggest directories (bounded, cached `du`) and flags reclaimable caches (`node_modules`, `.next`,
  `.npm`).
- **Kill-safety badges** — one clear verdict per process/group: 🟢 *safe to kill*, 🟡 *respawns if
  killed*, 🔵 *protected*, ⚪ *killable · in use* — so it's obvious what can be reclaimed.
- **Capacity planner** — a guarded panel to raise/lower the WSL `memory` / `swap` / `processors`
  ceilings against live host limits, with trade-off warnings. Backs up and writes `.wslconfig`;
  **never restarts WSL for you** (the `wsl --shutdown` apply step is copy-only). Validation fails
  closed against host RAM / free-C: / core caps.
- **Activity log** — every kill and stream event is recorded to `logs/wsl-pulse.log` and viewable
  in an in-app panel.

---

## A design note worth stealing: `MemAvailable` lies under pressure

The most important lesson baked into this project. During a real outage that motivated it, a new
CLI would not launch — yet `MemAvailable` read a comfortable **14 GB**. It counts reclaimable
page cache the kernel won't surrender fast enough to satisfy a `fork()` burst under swap pressure.
The honest signal was **low `MemFree` + high `SwapUsed`**.

So WSL Pulse drives its health verdict off free RAM + swap, and shows `MemAvailable` only as a
secondary figure. A dashboard that trusted `MemAvailable` would have shown a confident green light
during an actual outage. See [`lib/collector.ts`](./lib/collector.ts) → `computeVerdict`.

---

## How it works

| Piece | File | Responsibility |
|---|---|---|
| **Collector** | [`lib/collector.ts`](./lib/collector.ts) | Reads live `/proc` (`meminfo`, per-pid `stat`/`status`/`cmdline`/`cwd`), `.wslconfig`, `ss` (ports), `df` (disk). Derives categories, staleness scores, tool groups, per-process project (git repo root), and the launch verdict. |
| **Kill bridge** | [`lib/kill.ts`](./lib/kill.ts) | SIGTERM→SIGKILL escalation with hard guardrails: never kills PID 1, critical system processes, or the dashboard's own server tree. |
| **Logger** | [`lib/logger.ts`](./lib/logger.ts) | Structured JSON logging to `logs/wsl-pulse.log` + an in-memory ring (kills, stream lifecycle, errors). |
| **API** | `app/api/{stream,snapshot,kill,logs,disk,capacity}/route.ts` | `GET /api/stream` (SSE, 2 s) · `GET /api/snapshot` · `POST /api/kill` · `GET /api/logs` · `GET /api/disk` (bounded, cached `du`) · `GET/POST /api/capacity` (host limits; backup-and-write `.wslconfig`). |
| **Visuals** | `components/{Gauge,Treemap,Sparkline,CpuStrip,CleanupPanel,ProcessDrawer,ResourceDrawer,DiskDrawer,CapacityPanel,LogPanel}.tsx` | Hand-built SVG + framer-motion. No chart library, so the visual language is fully controlled. |
| **Page** | `app/page.tsx` | Dashboard assembly; live data via the `useSnapshot` SSE hook. |

**Stack:** Next.js 15 · React 19 · TypeScript · Tailwind · framer-motion · `d3-hierarchy`/`d3-scale`/`d3-interpolate` (math only).

### Why hand-built SVG instead of a chart library?
For a product whose entire value is being visual, owning the rendering primitives is the point.
The gauges are a single animated SVG arc; the treemap is a `d3-hierarchy` squarified layout drawn
as animated `<rect>`s. It's less code than wrestling a chart library into a custom look.

---

## Safety

- **Localhost-only**, no auth surface, no outbound network, no telemetry.
- The kill action is **manual and confirm-gated** — it never auto-kills.
- Guardrails are re-validated server-side at kill time (not just hidden in the UI): PID 1,
  system processes, and the monitor's own process tree are refused.

---

## Project docs

- [`docs/PRD.md`](./docs/PRD.md) — the full product spec, including the field-learnings log of the
  real incidents that shaped it.
- [`docs/STATUS.md`](./docs/STATUS.md) — current build state and backlog.

## License

[MIT](./LICENSE).

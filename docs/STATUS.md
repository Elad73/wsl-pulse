# STATUS — WSL Pulse

| | |
|---|---|
| **Phase** | MVP + drill-down/logging/kill (PR #1) + per-widget drill-ins, capacity planner, kill-safety badges |
| **Last updated** | 2026-07-02 |
| **Run** | `npm run dev` → http://localhost:4750 |
| **Stack** | Next.js 15 · React 19 · TypeScript · Tailwind · framer-motion · d3 (utils) |
| **Merged** | PR #1 (2026-06-30): drill-down + structured logging + project-detection fix + reliable kill |

## What works (verified against live /proc)

- ✅ Collector reads real `/proc` (meminfo, per-pid stat/status/cmdline), `.wslconfig`, `ss`, `df`.
- ✅ WSL ceiling read from `.wslconfig` (picks the profile closest to MemTotal — handles
  multiple/stale profiles). Currently reads **20 GB (wslconfig)**.
- ✅ Launch-readiness verdict from **free RAM + swap** (the L1 correction) — proven: showed
  "will likely fail" at 0.2 GB free while MemAvailable read 14 GB.
- ✅ Gauges (memory/swap/CPU/disk), per-core CPU strip, sparklines.
- ✅ Process treemap (area=RSS, color=category, tool-grouped) with hover detail.
- ✅ Cleanup panel: stale/orphaned/dev-server detection, reclaim estimate, confirm + kill.
- ✅ Kill guardrails verified: refuses PID 1, system procs, and the monitor's own server tree.
- ✅ SSE live stream at 2s; auto-reconnect.

## Architecture map

- `lib/collector.ts` — metrics + derivation (the core)
- `lib/kill.ts` — guard-railed termination
- `lib/types.ts` `lib/format.ts` `lib/colors.ts` `lib/useSnapshot.ts`
- `app/api/{stream,snapshot,kill}/route.ts` — API (nodejs runtime)
- `components/{Gauge,Sparkline,CpuStrip,Treemap,CleanupPanel}.tsx`
- `app/page.tsx` — dashboard assembly

## Added 2026-06-30 (second session)

- ✅ **Process drill-down** — click any treemap cell or cleanup row to open a side drawer
  listing the member processes with **project (from `/proc/<pid>/cwd`)**, full cmdline, RSS,
  CPU%, age, staleness chips, and a per-process kill. Includes a "by project" breakdown
  (e.g. claude agents split across `project-a` / `project-b` / `project-c`). `lib/collector.ts`
  now reads `cwd` + derives `project`; UI in `components/ProcessDrawer.tsx`.
- ✅ **Structured logging** — `lib/logger.ts` writes JSON lines to `logs/wsl-pulse.log` and an
  in-memory ring. Kill requests/results, stream open/close, and errors are logged. Surfaced in
  the UI via the **Activity log** panel (`components/LogPanel.tsx`, `GET /api/logs`).
- ✅ **Project detection fixed** — `project` now resolves the real git repo root (walk up from
  cwd for `.git`, basename fallback), correct for nested layouts and monorepo subdirs. The
  earlier folder-allowlist heuristic mislabeled deeply-nested projects.
- ✅ **Reliable + honest kill** — `lib/kill.ts` now escalates SIGTERM → SIGKILL (verify with a
  grace period, force-kill survivors). MCP node servers are relabeled **"Playwright MCP servers"**
  (were mislabeled "Playwright Chrome") and carry a `managed` flag + `↻ respawns` chip, since
  they auto-restart while their owner session lives. Both kill paths log to console + show a toast.
- ✅ **SSE controller race fixed** — `app/api/stream/route.ts` guards every enqueue, stops the
  interval on disconnect, and never overlaps a slow `collect()` (previously threw
  `Controller is already closed`).

## ⚠️ Operational pitfall learned (caused a "broken UI" incident)

**Never run `npm run build` while `npm run dev` is running.** The production build overwrites the
dev server's `.next/` directory, corrupting its in-memory webpack state → the server keeps
listening but serves 404s for all CSS/JS chunks (unstyled page) and 500s on lazily-compiled
routes (`MODULE_NOT_FOUND`). Fix: stop dev, `rm -rf .next`, restart. To verify a prod build,
stop the dev server first.

## Added 2026-07-02 (third session)

- ✅ **Per-widget drill-in** — every gauge tile (Memory/Swap/CPU/Disk) is clickable.
  Memory/Swap/CPU open a `ResourceDrawer` (`components/ResourceDrawer.tsx`) listing the top
  consumers ranked by that metric, each with a per-process kill + share bar. Disk opens a
  `DiskDrawer` (`components/DiskDrawer.tsx`) with per-filesystem bars + biggest directories
  (bounded, cached `du`); disk isn't a process so no kill — it flags reclaimable caches
  (node_modules/.next/.npm).
- ✅ **Per-process swap** — collector reads `VmSwap` from `/proc/<pid>/status`
  (`ProcInfo.swap`); powers the Swap drill-in.
- ✅ **Capacity planner** — `components/CapacityPanel.tsx` + `app/api/capacity/route.ts`.
  Reads host limits (physical RAM via `powershell.exe`, cores via `nproc`, C: via `df`),
  sliders for memory/swap/processors with live trade-off coloring, generates `.wslconfig`,
  and writes it **after backing up**. **Never runs `wsl --shutdown`** — apply is copy-only.
  Validation **fails closed** and enforces host hard-caps + a 4 GB Windows reserve (K-PIT-007).
- ✅ **Kill-safety badges** — `killSafety()` in `lib/colors.ts` gives one verdict per
  process/group: green "✓ safe to kill", amber "respawns if killed", blue "protected", slate
  "killable · in use". Shown in the Cleanup panel + every drawer; reason chips recolored from
  alarming red to neutral (they're evidence *for* reclaiming, not danger).
- ✅ **Activity log fixed** — `logger.recent()` now reads the log file, not the per-route
  in-memory ring: Next.js bundles each API route separately, so the ring the write routes
  mutated was never the one `/api/logs` read (K-PIT-006). Panel was always empty despite a
  populated `logs/wsl-pulse.log`.
- ✅ **Readability** — `text-base-500` (`#3a4456`, a background shade) was used for ~19
  secondary labels at ~1.6:1 contrast; lifted to `#7c8aa3`. Drawer overlays reduced
  `bg-black/50 → /20` so the page stays readable behind side panels.

### New pitfalls (this session → knowledge base)
`K-PIT-006` cross-route module isolation · `K-PIT-007` fail-open validation · `K-PIT-008`
`execSync` freezes SSE · `K-PIT-009` WSL→Windows interop is slow/flaky/shell-mangled.

## Next candidates (from PRD M3/P1)

- [ ] Session-lineage grouping in the UI (collector tracks trees; UI groups by tool only so far).
- [ ] Open-ports / dev-server panel (data is collected; not yet surfaced as its own view).
- [ ] Settings panel: thresholds + refresh interval.
- [ ] Snapshot export (copy state as JSON/text for bug reports).
- [ ] Footprint pass: confirm the monitor stays out of its own top-consumers (NFR).
- [ ] Consider a confirm step on the drawer's per-process kill (currently immediate).

## Known notes

- Verdict thresholds are heuristic defaults (free<0.8GB/swap>70% = crit) — tune against the
  PRD §16 incident log.
- `ss` port mapping is best-effort (may need privileges for some sockets).
- Kill guardrail protects the **dashboard server's own tree** (verified). Note: when the dev
  server is started detached (`nohup … & disown`) it reparents to init, so the *Claude session*
  that launched it is no longer in that tree and will appear killable in the drawer.

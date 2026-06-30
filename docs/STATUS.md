# STATUS — WSL Pulse

| | |
|---|---|
| **Phase** | MVP built (M1 + M2) — working end-to-end |
| **Last updated** | 2026-06-30 |
| **Run** | `npm run dev` → http://localhost:4750 |
| **Stack** | Next.js 15 · React 19 · TypeScript · Tailwind · framer-motion · d3 (utils) |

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

## ⚠️ Operational pitfall learned (caused a "broken UI" incident)

**Never run `npm run build` while `npm run dev` is running.** The production build overwrites the
dev server's `.next/` directory, corrupting its in-memory webpack state → the server keeps
listening but serves 404s for all CSS/JS chunks (unstyled page) and 500s on lazily-compiled
routes (`MODULE_NOT_FOUND`). Fix: stop dev, `rm -rf .next`, restart. To verify a prod build,
stop the dev server first.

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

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

## Next candidates (from PRD M3/P1)

- [ ] Session-lineage grouping in the UI (collector tracks trees; UI groups by tool only so far).
- [ ] Open-ports / dev-server panel (data is collected; not yet surfaced as its own view).
- [ ] Per-process drill-down (full cmdline, age, cumulative CPU) on treemap click.
- [ ] Settings panel: thresholds + refresh interval.
- [ ] Snapshot export (copy state as JSON/text for bug reports).
- [ ] Footprint pass: confirm the monitor stays out of its own top-consumers (NFR).

## Known notes

- Verdict thresholds are heuristic defaults (free<0.8GB/swap>70% = crit) — tune against the
  PRD §16 incident log.
- `ss` port mapping is best-effort (may need privileges for some sockets).

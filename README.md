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
  one-click, confirm-gated kill.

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
| **Collector** | [`lib/collector.ts`](./lib/collector.ts) | Reads live `/proc` (`meminfo`, per-pid `stat`/`status`/`cmdline`), `.wslconfig`, `ss` (ports), `df` (disk). Derives categories, staleness scores, tool groups, and the launch verdict. |
| **Kill bridge** | [`lib/kill.ts`](./lib/kill.ts) | SIGTERM→SIGKILL with hard guardrails: never kills PID 1, critical system processes, or the dashboard's own server tree. |
| **API** | `app/api/{stream,snapshot,kill}/route.ts` | `GET /api/stream` (SSE, 2 s) · `GET /api/snapshot` · `POST /api/kill`. |
| **Visuals** | `components/{Gauge,Treemap,Sparkline,CpuStrip,CleanupPanel}.tsx` | Hand-built SVG + framer-motion. No chart library, so the visual language is fully controlled. |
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

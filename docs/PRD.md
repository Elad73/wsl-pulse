# PRD — **WSL Pulse**
### A highly visual, real-time observability dashboard for WSL2

| Field | Value |
|---|---|
| **Product name (working)** | WSL Pulse |
| **Author** | Senior PM (IT / DevOps / Performance) |
| **Status** | ✅ **READY FOR DEVELOPMENT** |
| **Version** | 1.1 |
| **Last updated** | 2026-06-30 |
| **Changelog** | v1.1 — matured from a 2nd live incident (2026-06-30): corrected the headline-metric definition, promoted launch-readiness to P0, added session-lineage grouping, self-tree kill guardrail, and dev-server category. See §16. |
| **Target distro** | WSL2 (kernel `5.x-microsoft-standard-WSL2`), Ubuntu-class |
| **Related docs** | `docs/STATUS.md` (to be created at kickoff) |

---

## 1. Summary

WSL Pulse is a lightweight, self-hosted web dashboard that makes the **invisible state of a WSL2 instance visible**. It answers, at a glance, the questions a developer actually asks when something breaks: *"Why is my memory full? What is eating it? Which of these processes are stale and safe to kill? How close am I to the limit?"*

The product is born from a recurring, concrete failure: the inability to start a new CLI/tool inside WSL because memory was silently exhausted — repeatedly traced to **stale, long-lived processes** (orphaned agents, dev servers, language runtimes) accumulating until the instance hit its ceiling. WSL Pulse turns that 20-minute forensic investigation into a 5-second glance and a one-click kill.

---

## 2. Problem Statement

### 2.1 The pain (validated, reproducible)
WSL2 runs as a managed VM with a hard memory ceiling (set in `.wslconfig`, default ~50% of host RAM). Unlike a normal Linux box, when this ceiling is hit the symptoms are **opaque**: commands fail to fork, tools refuse to start, the instance feels "stuck" — but standard terminals give no ambient warning before the wall is hit.

A live snapshot of the author's own instance, taken while writing this PRD, demonstrates the problem exactly:

```
MemTotal: 20.4 GB   MemFree: 3.3 GB   SwapTotal: 8 GB   SwapFree: 4.4 GB (≈3.6 GB swapped)
Top consumers:
  claude (pid 79035)  928 MB   — agent, started 18:27
  claude (pid 90709)  877 MB   — agent
  next-server          844 MB   — dev server, orphaned
  claude (pid 16407)  436 MB   — agent, started YESTERDAY (208 min CPU)
  claude (pid 82478)  375 MB   — agent, 2 days old
  claude (pid  8169)  355 MB   — agent, 3 days old
Load average: 6.06   Uptime: 3 days 23 hours
```

Five+ stale `claude` agents and an orphaned `next-server`, several **days old**, collectively consuming gigabytes and forcing ~3.6 GB into swap. None of this is surfaced anywhere; the user only discovers it forensically, *after* a new tool fails to launch.

### 2.1.1 Second validated incident (2026-06-30) — the "MemAvailable lied" case
The failure recurred during this very project. A new CLI would not launch. Investigation found:

```
MemTotal 20 GB | MemFree 1.2 GB | MemAvailable 14.8 GB (!) | SwapUsed 3.8 GB | overcommit_memory=1
Holding the memory:
  a forgotten `next dev` dev server .......................... ~1.0 GB
  Playwright automation-Chrome fleet (orphaned) .............. ~0.8 GB
  3 stale `claude` agent sessions (31h / 2d / 4d old) ........ ~1.3 GB
After targeted cleanup:  free 1.2→3.5 GB, swap used 3.8→1.4 GB  →  CLI launches again.
```

**The critical product insight from this incident:** `MemAvailable` read a comfortable **14.8 GB** while the machine could not launch a CLI — because it counts reclaimable page cache that the kernel won't surrender fast enough to satisfy a fork burst under swap pressure. A dashboard keying its health verdict off `MemAvailable` would have shown a confident **green during an actual outage.** The honest failure signal was **low `MemFree` + high `SwapUsed`**. This single observation reshapes the metric model (§6) and is the most important learning in v1.1.

### 2.2 Why existing tools don't solve it
- **`htop` / `top` / `btop`**: powerful but text-dense, require an attached terminal, no WSL-ceiling awareness, no notion of "stale", no persistence/history, no glance-ability.
- **Windows Task Manager**: shows a single opaque `vmmem`/`vmmemWSL` blob — zero visibility into *what inside* WSL is responsible.
- **Grafana/Prometheus**: massively over-engineered for a single-developer laptop; high setup cost defeats the "simple" goal.

### 2.3 The gap
There is no **simple, always-available, glance-able** view that (a) shows WSL2 resource usage *relative to its real ceiling*, (b) attributes consumption to specific processes/tools, and (c) flags the stale long-lived offenders that cause the exact failure described above.

---

## 3. Goals & Non-Goals

### 3.1 Goals (what success looks like)
- **G1 — Glance-ability:** A user can judge overall WSL health (memory/CPU/disk headroom) in **under 5 seconds** without reading numbers, via color and shape alone.
- **G2 — Attribution:** Clearly show *which* applications/tools/servers consume what (memory, CPU, disk, age), grouped intelligently (e.g. all `claude` agents together).
- **G3 — Stale detection:** Automatically surface long-lived / idle / orphaned processes that are prime candidates for cleanup, with confidence signals.
- **G4 — Action:** Allow safe, one-click termination of a flagged process (with guardrails), closing the loop from *insight → fix*.
- **G5 — Ceiling awareness:** Always show usage against the *actual* WSL2 limits (from `.wslconfig`), not just raw Linux totals — the number that actually matters.
- **G6 — Zero-friction:** One command to run; no external services, no cloud, no auth setup for v1.

### 3.2 Non-Goals (explicitly out of scope for v1)
- ❌ Managing/monitoring **multiple distros** simultaneously (v1 = the distro it runs in).
- ❌ Windows-host-side metrics beyond what's needed for the WSL ceiling (no full host monitoring).
- ❌ Historical long-term time-series storage / dashboards à la Grafana (v1 keeps a short rolling in-memory window only).
- ❌ Alerting to external channels (email/Slack/push) — v1 is in-app visual only.
- ❌ Container/Docker-Desktop-internal introspection (treated as a normal process group in v1).
- ❌ Multi-user / remote-access / authentication hardening.

---

## 4. Target Users & Personas

| Persona | Description | Primary need |
|---|---|---|
| **Primary — "The WSL Power Dev"** | Runs agents, dev servers, language runtimes, AI CLIs inside WSL all day. Hits memory walls. Technical but doesn't want to babysit `htop`. | Ambient awareness + fast cleanup |
| Secondary — "The DevOps Tinkerer" | Cares about *why* and *trends*; wants to understand resource behavior over a session. | Attribution + short-term history |
| Tertiary — "The Frustrated Returnee" | Just hit "cannot allocate memory" and needs to know what to kill, **now**. | Stale list + kill button |

**Environment assumptions:** single developer, single machine, WSL2, browser available on the same host (`localhost`).

---

## 5. Product Principles

1. **Visual first, numbers second.** Color, fill, and motion communicate state before any digit is read.
2. **The ceiling is the truth.** Every resource is shown against its real WSL2 limit, not abstract Linux totals.
3. **Attribution over aggregation.** "78% memory" is useless; "*these 5 stale agents* are 78% of memory" is actionable.
4. **Insight must lead to action.** Every problem the dashboard surfaces has an obvious next step in the UI.
5. **Stay out of the way.** Lightweight footprint — the monitor must never be a top consumer itself.

---

## 6. Metrics Taxonomy (grounded in real WSL2 data sources)

All metrics below were verified as available in the target environment. This grounds the build — no guessing about data availability.

> ⚠️ **Headline-metric correction (from §2.1.1):** The health verdict MUST be driven by **`MemFree` + `SwapUsed` (and swap trend)**, NOT `MemAvailable`. Field evidence proved `MemAvailable` stays high (counts reclaimable cache) during a real launch-failure outage. `MemAvailable` may be shown as a *secondary* informational figure, never as the primary green/amber/red driver.

### 6.1 System-level metrics
| Metric | Source | Notes |
|---|---|---|
| **Free memory (`MemFree`)** | `/proc/meminfo` | **Primary** pressure signal — the number that tracks real launch-failure |
| Swap used / total / trend | `/proc/meminfo` (`SwapTotal`/`SwapFree`) | **Co-primary** signal — rising swap = pressure even when RAM looks fine |
| Available memory (`MemAvailable`) | `/proc/meminfo` | Secondary/informational only — known to mislead under fork-burst pressure |
| Overcommit mode & commit ratio | `/proc/sys/vm/overcommit_memory`, `overcommit_ratio`; `Committed_AS`/`CommitLimit` | Determines *whether* fork can be refused by policy (mode 2) vs pure physical pressure (mode 0/1). Surface the mode so the verdict logic is correct per machine |
| **WSL memory ceiling** | `.wslconfig` (`memory=`) at `/mnt/c/Users/<user>/.wslconfig`; fallback = `MemTotal` | The number that actually matters (G5) |
| Swap used / total | `/proc/meminfo` (`SwapTotal`/`SwapFree`) | High swap = early warning of pressure |
| CPU utilization (overall + per-core) | `/proc/stat` (delta sampling) | `nproc` for core count |
| Load average (1/5/15m) | `/proc/loadavg` | Read against core count for context |
| Disk usage — Linux rootfs | `df` on `/` (`/dev/sdX`) | The VHDX that silently grows |
| Disk usage — Windows mounts | `df` on `/mnt/c` | Read-only awareness |
| Uptime | `/proc/uptime` or `uptime` | Frames "how stale can things be" |
| Cgroup memory pressure | `/sys/fs/cgroup/memory/*` | Secondary signal (cgroup v1 confirmed present) |

### 6.2 Process-level metrics (the heart of the product)
| Metric | Source | Use |
|---|---|---|
| PID, command, full args | `/proc/<pid>/{stat,cmdline,status}` or `ps` | Identity & grouping |
| RSS (resident memory) | `/proc/<pid>/status` (`VmRSS`) | True memory footprint (not VSZ) |
| %CPU (delta sampling) | `/proc/<pid>/stat` | Active vs idle |
| Start time / age | `/proc/<pid>/stat` btime delta | **Core staleness signal** |
| Cumulative CPU time | `/proc/<pid>/stat` (utime+stime) | "208 min CPU" = workhorse vs idle |
| Parent PID / orphan status | `/proc/<pid>/stat` (ppid==1 → reparented) | **Orphan detection** |
| TTY / session attachment | `/proc/<pid>/stat` | Detached = candidate stale |
| Open ports (servers) | `/proc/net/tcp` ↔ inode→pid map, or `ss` | Identify "servers" listening |

### 6.3 Derived / intelligence metrics (product differentiation)
- **Launch-readiness verdict (PROMOTED TO P0):** a single green/amber/red "can you safely start another tool right now?" answer, computed from `MemFree` + `SwapUsed` + overcommit mode. Field-validated as the question the user actually asks — see §2.1.1.
- **Process grouping (two dimensions):** (a) by **tool** — collapse N processes of the same command (all `claude`, all `chrome --type=*`); and (b) by **session lineage / process tree** — group a `claude` session *with the playwright-mcp + Chrome fleet it spawned*, since the real cleanup required killing the owner and its descendants together. Both groupings expandable, with summed footprint.
- **Staleness score (0–100):** weighted blend of age, idle-CPU ratio, orphan status, TTY-detachment, and "old relative to uptime". Drives the cleanup list.
- **Category classification:** `Agent / Dev Server / Runtime / Browser / Database / System / Other`, inferred from cmdline patterns.
- **Pressure trend:** rolling short window (e.g. last 5–10 min) of memory/swap to show direction (rising/stable/falling) via sparkline.
- **Headroom-to-launch:** estimated "can you safely start another tool right now?" green/amber/red verdict.

---

## 7. Functional Requirements

### 7.1 Must-have (P0 — v1 ships without these = not shippable)
- **FR-1** Live system overview: memory (vs ceiling), swap, CPU (overall + per-core), load, disk (rootfs + mounts), uptime — auto-refreshing.
- **FR-2** Memory shown **against the real WSL ceiling** with a clear headroom indicator and color state — health verdict driven by **`MemFree` + `SwapUsed`**, not `MemAvailable` (§6.1 correction). Thresholds configurable.
- **FR-2b** **Launch-readiness verdict (P0, promoted from P1/FR-13):** a prominent "✅ safe to launch / ⚠️ tight / ⛔ will fail" widget — the single answer the user opens the app for (§2.1.1).
- **FR-3** Process table/visualization sortable by memory, CPU, age; with category and group columns.
- **FR-4** **Process grouping (two dimensions)** — (a) same-tool collapse, and (b) **session-lineage / process-tree** grouping that ties an owner session to the children it spawned (e.g. a `claude` session + its playwright-mcp + Chrome fleet), so a group kill reclaims the whole tree. Expandable, summed.
- **FR-5** **Stale / cleanup panel** — top offenders by staleness score, with the *why* (age, orphaned, idle, detached) shown as chips, and the estimated memory reclaimed per kill.
- **FR-6** **Kill action** — terminate a process or whole tree, SIGTERM-first with optional SIGKILL escalation, confirm dialog + guardrails. **Guardrails MUST: (i) block PID 1 / critical system processes; (ii) auto-detect and protect the dashboard's *own* session tree** (validated need — a broad `pkill` during cleanup signalled the live session itself, §16-L4). Show exactly what will die and the reclaim estimate before confirming.
- **FR-7** Auto-refresh at a configurable interval (default ~2–3s for system, slower for full process scan), with manual refresh.
- **FR-8** Single-command launch (`npm run dev` / a documented one-liner); binds to `localhost`.

### 7.2 Should-have (P1 — strong v1.x candidates)
- **FR-9** Short rolling history sparklines for memory/swap/CPU (in-memory, last N minutes).
- **FR-10** Per-core CPU heat strip.
- **FR-11** Open-ports view: which servers are listening on which ports (maps to the "orphaned dev server" pain). Dev servers (`next dev`, `vite`, etc.) are a **first-class flagged category** — a forgotten `next dev` was the #1 consumer in the §2.1.1 incident — shown with their port and "no attached TTY → orphaned" signal.
- **FR-12** Search/filter processes by name, category, or port.
- **FR-13** ~~"Headroom-to-launch" verdict widget~~ → **PROMOTED to P0 as FR-2b.**
- **FR-14** Disk growth awareness for the VHDX rootfs with a warning band.

### 7.3 Could-have (P2 — backlog / future)
- **FR-15** Configurable visual thresholds & refresh in a settings panel.
- **FR-16** Snapshot export (copy current state as text/JSON for sharing in a bug report).
- **FR-17** Notifications when crossing red threshold (in-app toast only for v1 scope).
- **FR-18** Multi-distro awareness.
- **FR-19** Persisted history across restarts (SQLite).

---

## 8. UX & Visual Design Direction

> The product's entire reason for existing is to be **highly visual**. Visual design is a P0 requirement, not polish.

### 8.1 Layout (desktop-first, but responsive — mobile reachable from phone on same network)
A single-screen **"mission control"** dashboard, no navigation required for the core loop:

```
┌─────────────────────────────────────────────────────────────────┐
│  WSL PULSE          ● healthy   uptime 3d 23h   ⟳ live (2s)       │
├──────────────┬──────────────┬──────────────┬─────────────────────┤
│  MEMORY      │   SWAP       │   CPU        │   DISK (rootfs)      │
│  ◖ radial    │  ▮ bar       │ ◖ radial +   │  ▮ bar vs VHDX cap  │
│  17.2/20 GB  │  3.6/8 GB    │  per-core    │  150/251 GB         │
│  vs ceiling  │  ⚠ swapping  │  load 6.06   │                     │
├──────────────┴──────────────┴──────────────┴─────────────────────┤
│  ⚠ CLEANUP CANDIDATES (stale)                                     │
│   ▸ claude  ×5 agents   2.9 GB   oldest 3d   2 orphaned  [Kill▾]  │
│   ▸ next-server         844 MB   orphaned, no TTY         [Kill]  │
├───────────────────────────────────────────────────────────────────┤
│  ALL PROCESSES   [search] [sort: mem ▾] [category ▾]              │
│   treemap OR sortable table (toggle)                              │
└───────────────────────────────────────────────────────────────────┘
```

### 8.2 Signature visualizations
- **Radial gauges** for memory & CPU — fill + color encode state pre-attentively (the "5-second glance", G1).
- **Treemap** of process memory — area = footprint, color = category, instantly shows "what's eating the box". This is the hero visual.
- **Staleness chips** — small colored tags ("3d old", "orphaned", "idle", "detached") that explain *why* something is flagged.
- **Sparklines** for trend direction.
- **Color language:** green = healthy headroom, amber = pressure building, red = near ceiling. Consistent across every widget.

### 8.3 Interaction principles
- Hover/tap a process → detail popover (full cmdline, ports, age, cumulative CPU).
- Click a group → expand to members.
- Kill → confirm modal that names exactly what will die and shows reclaimed memory estimate.
- Everything updates in place (no jarring full reloads); smooth transitions reinforce "live".

### 8.4 Design system
Adopt the existing **pastel-spring / dispatch-design** language used across the user's personal dashboards (project consistency), adapted for an operational/situational-awareness surface: calm by default, assertive (red, motion) only when something genuinely needs attention.

---

## 9. Non-Functional Requirements

| Category | Requirement |
|---|---|
| **Footprint** | The monitor itself must stay lean (target < ~100 MB RSS). It must never appear in its own top-consumers list as a problem. |
| **Performance** | System metrics refresh ≤ 3s; full process scan ≤ ~1s for typical (~1k procs). No UI jank during refresh. |
| **Privacy/Security** | Localhost-only bind by default. Kill action requires explicit confirm. No data leaves the machine. No cloud calls. |
| **Reliability** | Graceful handling of races (PID gone mid-read), permission-denied `/proc` reads, missing `.wslconfig`. Never crash on a transient read failure. |
| **Portability** | Works on standard WSL2 Ubuntu without root for read metrics. Kill uses the user's own permissions (no privilege escalation). |
| **Accessibility** | Color is never the *only* signal — pair with icon/label (colorblind-safe). |
| **Mobile** | Responsive layout usable from a phone on the same LAN (per user's mobile-first guideline). |

---

## 10. Proposed Technical Architecture (informative, not binding)

- **Backend / collector:** Node.js service reading `/proc`, `/sys/fs/cgroup`, `df`, `ss`, and `.wslconfig`. Polls on an interval, exposes a small JSON API + a stream (SSE/WebSocket) for live push. Holds a short rolling window in memory.
- **Frontend:** Next.js (consistent with the user's existing stack — `next-server` already in their toolchain) + a charting layer for radial gauges / treemap / sparklines.
- **No external datastore in v1** (in-memory rolling window). SQLite is the P2 upgrade path for persistence.
- **Kill bridge:** backend endpoint that signals (`SIGTERM`, then optional `SIGKILL`) with a guardrail allowlist/denylist.
- **Packaging:** single `npm run dev` (and a documented prod start). Optional pm2 service if the user wants it always-on (consistent with their daily-logger pattern) — left as a deploy choice, not a v1 requirement.

> Stack is a recommendation aligned to the user's existing environment; final choice is an engineering decision at kickoff.

---

## 11. Success Metrics (how we know it worked)

| Metric | Target |
|---|---|
| **Time-to-diagnose** a memory issue | From ~minutes (forensic `ps`) → **< 10 seconds** |
| **Glance comprehension** | User correctly judges health state in **< 5s** (G1) |
| **Cleanup loop** | Detect stale → kill, in **≤ 2 clicks** |
| **Failed tool launches** due to silent memory exhaustion | Trend to ~zero (early-warning works) |
| **Monitor footprint** | Stays out of its own top-10 consumers |
| **Adoption** | Becomes an always-open tab / always-on service for the primary user |

---

## 12. Milestones / Phased Delivery

| Phase | Scope | Outcome |
|---|---|---|
| **M0 — Spike** | Verify all `/proc` + `.wslconfig` reads, prove the collector | Data layer trusted |
| **M1 — Core glance (P0)** | FR-1,2,**2b**,3,7,8 + radial gauges + launch-readiness verdict + process table | Live system + the "can I launch?" answer |
| **M2 — Attribution & action (P0)** | FR-4 (incl. session-lineage),5,6 (incl. self-tree guardrail) + treemap + staleness + kill | The full insight→action loop ships |
| **M3 — Intelligence (P1)** | FR-9,10,11,12,14 + sparklines + ports + dev-server flagging | Trends + listening servers |
| **M4 — Polish (P2)** | FR-15–19 settings, export, persistence | Configurability & history |

**MVP = M1 + M2.** That alone solves the originating pain.

---

## 13. Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| `.wslconfig` absent/unparseable → wrong ceiling | Core value (G5) wrong | Fallback to `MemTotal`; show "ceiling source" so user trusts the number |
| Killing the wrong/critical process | Data loss / instability | Hard guardrails (deny PID 1/system/self), explicit confirm naming the target, SIGTERM-first |
| Staleness heuristic produces false positives | User loses trust | Always show *why* (the signals); never auto-kill; user decides |
| `/proc` read races (PID vanishes) | Crashes/noise | Defensive reads, skip-on-error, never crash on a single bad read |
| Monitor itself becomes a resource hog | Ironic failure of NFR | Lean collector, throttled scans, self-exclusion guardrail, footprint budget |
| Scope creep toward Grafana | Misses "simple" goal | Non-Goals fence (§3.2); in-memory window only for v1 |

---

## 14. Open Questions → Resolved (decisions for "ready")

These were the genuine forks; resolved with defaults so the spec is buildable. Flagged for user override.

1. **Tech stack?** → **Decision:** Next.js + Node collector (matches existing environment). *Override at kickoff if preferred.*
2. **Always-on service or run-on-demand?** → **Decision:** Run-on-demand (`npm run dev`) for v1; pm2 always-on offered as optional deploy, not required.
3. **History persistence?** → **Decision:** In-memory rolling window for v1; SQLite deferred to P2.
4. **Notifications?** → **Decision:** In-app visual/toast only for v1; external channels out of scope.
5. **Multi-distro?** → **Decision:** Single (current) distro for v1.
6. **Kill aggressiveness?** → **Decision:** SIGTERM with optional escalate-to-SIGKILL, guardrailed, manual-only (no auto-kill ever).

> If the user disagrees with any default above, it's a one-line change — none alter the architecture.

---

## 15. Definition of "Ready" — checklist

- [x] Problem validated with real, reproducible data from the target environment
- [x] Goals & non-goals explicit and bounded
- [x] Personas & primary use case defined
- [x] Every metric traced to a verified data source (no fictional data)
- [x] Functional requirements prioritized (P0/P1/P2)
- [x] Visual/UX direction specified (the product's core value)
- [x] Non-functional requirements set
- [x] Architecture proposed & aligned to existing stack
- [x] Success metrics quantified
- [x] Phased plan with a clear MVP
- [x] Risks identified with mitigations
- [x] Open questions resolved with overridable defaults

### 🟢 STATUS: READY FOR DEVELOPMENT — MVP = M1 + M2.

---

## 16. Field Learnings Log (incident-driven maturation)

The product is being shaped by real outages on the target machine. Each entry is a learning that changed the spec — this is what "matured by evidence, not assumption" looks like.

| ID | Incident | Learning | Spec change |
|---|---|---|---|
| **L1** | 2026-06-30 launch failure with `MemAvailable` = 14.8 GB | `MemAvailable` is misleading under fork-burst pressure; health must key off `MemFree` + `SwapUsed`. | §6.1 headline-metric correction; FR-2 rewritten |
| **L2** | User's actual question was "what do I kill to launch?" — not "what's my usage?" | The launch-readiness verdict is THE primary feature, not a nice-to-have. | FR-13 → promoted to **P0 / FR-2b**; added to M1 |
| **L3** | Cleanup required killing a `claude` session *together with* the playwright-mcp + Chrome fleet it spawned | Tool-name grouping is insufficient; need process-tree/session-lineage grouping. | FR-4 gains a 2nd (lineage) dimension; §6.3 updated |
| **L4** | A broad `pkill` during cleanup signalled the live session's own tool chain (aborted the script) | The kill action must auto-detect and protect the dashboard's *own* process tree. | FR-6 guardrail (ii) added; §13 risk reinforced |
| **L5** | The single biggest consumer (~1 GB) was a forgotten `next dev -p 3089` | Orphaned dev servers deserve a first-class, port-annotated category. | FR-11 expanded; dev-server category in §6.3 |
| **L6** | `overcommit_memory=1` meant fork failure was pure physical pressure, not a commit-limit refusal | Verdict logic must read the overcommit mode — behavior differs per machine config. | §6.1 adds overcommit mode as a tracked metric |

**Quantified proof the concept works** (manual reproduction of what the app will automate, 2026-06-30):
diagnose → identify owners → kill tree → **free RAM 1.2 → 3.5 GB, swap 3.8 → 1.4 GB, CLI launches again** — the entire loop the product compresses into a glance + a click.

> **Process note:** future incidents should be appended here as L7, L8… Each real outage is free product research; the staleness heuristic, category taxonomy, and verdict thresholds should be tuned against this log.

import { killPids } from "@/lib/kill";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const pids: number[] = Array.isArray(body?.pids) ? body.pids.map(Number).filter(Boolean) : [];
    const signal = body?.signal === "SIGKILL" ? "SIGKILL" : "SIGTERM";
    const label: string = typeof body?.label === "string" ? body.label : "";
    if (!pids.length) {
      log.warn("kill.rejected", { reason: "no pids" });
      return Response.json({ error: "no pids" }, { status: 400 });
    }
    log.info("kill.requested", { label, pids, signal });
    const results = await killPids(pids, signal);
    const killed = results.filter((r) => r.ok).map((r) => r.pid);
    const refused = results.filter((r) => !r.ok);
    log.info("kill.result", {
      label,
      killed,
      refused: refused.map((r) => ({ pid: r.pid, reason: r.reason })),
    });
    return Response.json({ results });
  } catch (e) {
    log.error("kill.error", { error: String(e) });
    return Response.json({ error: String(e) }, { status: 500 });
  }
}

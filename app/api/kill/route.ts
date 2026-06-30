import { killPids } from "@/lib/kill";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const pids: number[] = Array.isArray(body?.pids) ? body.pids.map(Number).filter(Boolean) : [];
    const signal = body?.signal === "SIGKILL" ? "SIGKILL" : "SIGTERM";
    if (!pids.length) return Response.json({ error: "no pids" }, { status: 400 });
    const results = await killPids(pids, signal);
    return Response.json({ results });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}

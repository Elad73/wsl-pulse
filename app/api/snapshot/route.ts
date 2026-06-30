import { collect } from "@/lib/collector";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snap = await collect();
    return Response.json(snap);
  } catch (e) {
    log.error("snapshot.error", { error: String(e) });
    return Response.json({ error: String(e) }, { status: 500 });
  }
}

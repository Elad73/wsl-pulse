import { collect } from "@/lib/collector";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const snap = await collect();
    return Response.json(snap);
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}

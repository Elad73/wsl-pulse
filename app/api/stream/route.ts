import { collect } from "@/lib/collector";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const encoder = new TextEncoder();
  let interval: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      const send = async () => {
        if (closed) return;
        try {
          const snap = await collect();
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(snap)}\n\n`));
        } catch (e) {
          if (!closed)
            controller.enqueue(
              encoder.encode(`event: error\ndata: ${JSON.stringify({ error: String(e) })}\n\n`)
            );
        }
      };
      await collect().catch(() => {}); // prime cpu deltas
      await send();
      interval = setInterval(send, 2000);
    },
    cancel() {
      closed = true;
      if (interval) clearInterval(interval);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}

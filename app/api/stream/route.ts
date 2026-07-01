import { collect } from "@/lib/collector";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const encoder = new TextEncoder();
  let interval: ReturnType<typeof setInterval> | null = null;
  let closed = false;
  let inFlight = false;
  let frames = 0;

  const stop = () => {
    if (closed) return;
    closed = true;
    if (interval) clearInterval(interval);
    interval = null;
  };

  const stream = new ReadableStream({
    async start(controller) {
      log.info("stream.open");

      const safeEnqueue = (chunk: string): boolean => {
        if (closed) return false;
        try {
          controller.enqueue(encoder.encode(chunk));
          return true;
        } catch {
          // client disconnected; runtime closed the controller out from under us
          stop();
          log.info("stream.close", { frames });
          return false;
        }
      };

      const send = async () => {
        if (closed || inFlight) return; // never overlap a slow collect
        inFlight = true;
        try {
          const snap = await collect();
          if (safeEnqueue(`data: ${JSON.stringify(snap)}\n\n`)) frames++;
        } catch (e) {
          log.error("stream.collect_error", { error: String(e) });
          safeEnqueue(`event: error\ndata: ${JSON.stringify({ error: String(e) })}\n\n`);
        } finally {
          inFlight = false;
        }
      };

      await collect().catch(() => {}); // prime cpu deltas
      await send();
      interval = setInterval(send, 2000);
    },
    cancel() {
      stop();
      log.info("stream.close", { frames });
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

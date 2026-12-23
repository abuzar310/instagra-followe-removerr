import { followJob } from "@/lib/jobs";

export const dynamic = "force-dynamic";

/** GET: live updates of the current job, starting with everything so far. */
export async function GET(req: Request) {
  const encoder = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (text: string) => {
        try { controller.enqueue(encoder.encode(text)); } catch { stop(); }
      };
      send("retry: 2000\n\n");
      const unfollow = followJob(req.headers.get("last-event-id"), (event) =>
        send(`id: ${event.job}:${event.seq}\ndata: ${JSON.stringify(event)}\n\n`));
      const heartbeat = setInterval(() => send(": still here\n\n"), 20_000);
      stop = () => {
        clearInterval(heartbeat);
        unfollow();
        try { controller.close(); } catch {}
      };
      req.signal.addEventListener("abort", stop);
    },
    cancel: () => stop(),
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" },
  });
}

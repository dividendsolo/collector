import { READ_INTERVALS } from "@/lib/intervals";
import { subscribe } from "@/lib/server/board";
import { openStream } from "@/lib/server/lifecycle";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route((req) => {
  const enc = new TextEncoder();
  let stop = () => {};
  const stream = new ReadableStream({
    start(ctrl) {
      const send = (text: string) => {
        try {
          ctrl.enqueue(enc.encode(text));
        } catch {
          stop();
        }
      };
      const off = subscribe((v) => send(`event: board\ndata: ${JSON.stringify(v)}\n\n`));
      const ping = setInterval(() => send(": ping\n\n"), READ_INTERVALS.eventsPing);
      send("retry: 3000\n\n");
      const end = () => {
        stop();
        try {
          ctrl.close();
        } catch {}
      };
      const unlist = openStream(() => {
        send("event: restarting\ndata: {}\n\n");
        end();
      });
      stop = () => {
        off();
        clearInterval(ping);
        unlist();
        stop = () => {};
      };
      req.signal.addEventListener("abort", end);
    },
    cancel() {
      stop();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "X-Accel-Buffering": "no",
    },
  });
});

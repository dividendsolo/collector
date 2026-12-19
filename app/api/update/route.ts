import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { startUpdate, updateView } from "@/lib/update";

export const dynamic = "force-dynamic";

export const GET = route(() => updateView());

export const POST = route(
  async (req: Request) => {
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return new Response("Not found", { status: 404 });
    const started = await startUpdate();
    return started.ok ? json({ started: true, why: started.why }) : json({ started: false, why: started.why }, 409);
  },
  { phone: true },
);

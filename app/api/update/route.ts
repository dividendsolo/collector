import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";
import { startUpdate, updateView } from "@/lib/update";

export const dynamic = "force-dynamic";

export const GET = route(() => updateView());

export const POST = write(
  async () => {
    const started = await startUpdate();
    return started.ok ? json({ started: true, why: started.why }) : json({ started: false, why: started.why }, 409);
  },
  { json: true, phone: true },
);

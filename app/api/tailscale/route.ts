import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { restartSshJobs, startTailscale } from "@/lib/server/tailscale";
import { isRead } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const POST = route(
  async () => {
    const r = await startTailscale();
    if (!r.ok) return json(r, 500);
    const local = snapshot
      .peek()
      ?.machines.filter(isRead)
      .find((m: any) => m.local);
    await restartSshJobs(local?.jobs || []);
    snapshot.get({ force: true }).catch(() => {});
    return json(r);
  },
  { phone: true },
);

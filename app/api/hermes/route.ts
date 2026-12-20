import { startGateway } from "@/lib/server/hermes";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const POST = write(
  async () => {
    const r = await startGateway();
    if (!r.ok) return json(r, 500);
    snapshot.get({ force: true }).catch(() => {});
    return json(r);
  },
  { phone: true },
);

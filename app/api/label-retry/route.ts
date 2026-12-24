import { canRetry, retryLabels, startCrew } from "@/lib/server/label-failures";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";
import { isRead } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const POST = write(
  async () => {
    const snap = await snapshot.get({ force: true });
    const here = snap.machines.filter(isRead).find((m) => m.local);
    const r = await retryLabels((here?.label_failures ?? []).filter(canRetry), () =>
      startCrew(here?.jobs ?? [], here?.crew?.waiting_profile),
    );
    snapshot.get({ force: true }).catch(() => {});
    return json(r, r.ok ? 200 : 502);
  },
  { phone: true },
);

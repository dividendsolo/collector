import { config } from "@/lib/server/config";
import { canRetry, retryLabels, startCrew, startCrewRemote } from "@/lib/server/label-failures";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";
import { isRead } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const POST = write(
  async (req) => {
    const wanted = new URL(req.url).searchParams.get("machine") || "";
    const snap = await snapshot.get({ force: true });
    const read = snap.machines.filter(isRead);
    const target = wanted ? read.find((m) => m.name === wanted) : read.find((m) => m.local);
    if (wanted && !target) return json({ ok: false, why: `no machine named ${wanted}` }, 400);
    const remote = Boolean(target && !target.local);
    let ssh = "";
    if (remote && target) {
      ssh = (config().machines || []).find((m) => m.name === target.name)?.ssh ?? "";
      if (!ssh) return json({ ok: false, why: `no ssh target for ${target.name}` }, 502);
    }
    const failures = (target?.label_failures ?? []).filter(canRetry);
    const r = remote
      ? await retryLabels(
          failures,
          () => startCrewRemote(ssh, target?.crew?.waiting_profile),
          undefined,
          undefined,
          ssh,
        )
      : await retryLabels(failures, () => startCrew(target?.jobs ?? [], target?.crew?.waiting_profile));
    snapshot.get({ force: true }).catch(() => {});
    return json(r, r.ok ? 200 : 502);
  },
  { phone: true },
);

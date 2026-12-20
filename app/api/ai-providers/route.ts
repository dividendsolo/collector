import { z } from "zod";
import { type ChainMachine, removalRefusal } from "@/lib/providers";
import { ai, hideProvider, readableProviders, readerFor, shownSlugs, showProvider } from "@/lib/server/ai";
import { modelCatalog } from "@/lib/server/catalog";
import {
  addFallback,
  answerWritten,
  fallbackTargets,
  type MachineWrite,
  machinesWithProfiles,
  planFor,
  removeFallbacks,
  reorderFallbacks,
} from "@/lib/server/fallbacks";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const PROVIDER = /^[a-z0-9][a-z0-9._-]*$/;
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._/-]*$/;
const PROFILE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const GET = route(async () => {
  const [providers, machines, snap] = await Promise.all([modelCatalog(), machinesWithProfiles(), snapshot.get()]);
  const shown = new Set(shownSlugs((snap.machines ?? []) as ChainMachine[]));
  const showable = readableProviders().filter((slug) => !shown.has(slug));
  return { providers, machines, showable };
});

const answer = (action: string, provider: string, machines: MachineWrite[]) => {
  const failed = machines.filter((m) => !m.ok);
  if (failed.length)
    return json(
      { ok: false, action, provider, why: failed.map((m) => `${m.machine}: ${m.why}`).join("; "), machines },
      502,
    );
  return json({ ok: true, action, provider, machines });
};

const providerWrite = z.object({
  action: z.string().optional(),
  provider: z.string().optional(),
  model: z.string().optional(),
  machine: z.string().optional(),
  profile: z.string().optional(),
  order: z.array(z.unknown()).optional(),
});

export const POST = write(
  async (body) => {
    const action = body.action ?? "";
    const provider = body.provider?.trim() ?? "";
    const model = body.model?.trim() ?? "";

    if (action === "order") {
      const target = body.machine?.trim() ?? "";
      const profile = body.profile?.trim() ?? "";
      const order = (body.order ?? []).filter((name): name is string => typeof name === "string");
      if (!PROFILE.test(profile)) return json({ ok: false, why: "Name a Hermes profile." }, 400);
      if (!order.length || !order.every((name: string) => PROVIDER.test(name)))
        return json({ ok: false, why: "Name the fallback providers in their new order." }, 400);
      const machine = fallbackTargets().find((m) => m.name === target);
      if (!machine) return json({ ok: false, why: `No machine named ${target || "that"} in config.json.` }, 400);
      const result = await reorderFallbacks(machine, profile, order);
      await answerWritten();
      if (!result.ok)
        return json({ ok: false, action, why: `${result.machine}: ${result.why}`, machines: [result] }, 502);
      return json({ ok: true, action, machines: [result] });
    }

    if (!PROVIDER.test(provider)) return json({ ok: false, why: "Name a provider from the list." }, 400);

    if (action === "show") {
      if (!readerFor(provider))
        return json({ ok: false, why: `${provider} has no spend reader, so the panel cannot show it.` }, 400);
      showProvider(provider);
      await ai.get({ force: true, wait: true }).catch(() => {});
      return json({ ok: true, action, provider });
    }

    if (action === "hide") {
      hideProvider(provider);
      await ai.get({ force: true, wait: true }).catch(() => {});
      return json({ ok: true, action, provider });
    }

    if (action === "remove") {
      const plan = await planFor(provider);
      const why = removalRefusal(plan, provider);
      if (why) return json({ ok: false, why }, 400);
      const machines = await removeFallbacks(plan.providers);
      await answerWritten();
      return answer("remove", provider, machines);
    }

    if (action === "add") {
      if (!MODEL.test(model)) return json({ ok: false, why: "Name a model from the list." }, 400);
      const machines = await addFallback(provider, model);
      await answerWritten();
      return answer("add", provider, machines);
    }

    return json({ ok: false, why: "Say whether to show, hide, add or remove a provider." }, 400);
  },
  { body: providerWrite, phone: true },
);

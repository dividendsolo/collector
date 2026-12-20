import { z } from "zod";
import { cardStartOf } from "@/lib/card-start";
import { ready, ticketsView, workView } from "@/lib/server/board";
import { startCardPane } from "@/lib/server/card-start";
import { config } from "@/lib/server/config";
import { openFixes } from "@/lib/server/debug-fix";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";
import { isRead } from "@/lib/snapshot";
import { crewCards } from "@/lib/work";

export const dynamic = "force-dynamic";

const startWrite = z.object({ repo: z.string().optional(), number: z.unknown().optional() });

export const POST = write(
  async (body) => {
    const repo = body.repo ?? "";
    const number = Number(body.number);
    if (!/^[\w.-]+$/.test(repo) || !Number.isInteger(number) || number < 1)
      return json({ ok: false, why: "a start needs a card's repo and number" }, 400);
    await ready();
    const card = workView().cards.find((c) => c.repo === repo && c.number === number);
    if (!card) return json({ ok: false, why: "that card is not open work now" }, 409);
    if (ticketsView().each.includes(card.lane))
      return json({ ok: false, why: "that card waits on you, so On deck has no start for it" }, 409);
    const start = cardStartOf(config().card_start);
    if (!start) return json({ ok: false, why: "card_start in config.json is not a valid action" }, 409);
    const opens = await openFixes();
    if (opens[`card/${repo}#${number}`])
      return json({ ok: false, why: "a session is already working on that card" }, 409);
    const snap = await snapshot.get();
    if (crewCards(snap.machines.filter(isRead)).has(`${repo}#${number}`))
      return json({ ok: false, why: "a foreman is already working on that card" }, 409);
    const r = await startCardPane({ ...card, repo, number }, start);
    return json(r, r.ok ? 200 : 500);
  },
  { body: startWrite, phone: true },
);

import { z } from "zod";
import { HANDLED_BY_PAGE, isAgent, isCardRow, isInboxId, isNote, keyOf, leaseMinutes } from "@/lib/inbox";
import { claimInboxRow, inboxView, setInboxHandled } from "@/lib/server/inbox";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async () => inboxView());

const inboxWrite = z.object({
  machine: z.string().optional(),
  id: z.unknown().optional(),
  agent: z.unknown().optional(),
  claim: z.unknown().optional(),
  minutes: z.unknown().optional(),
  handled: z.unknown().optional(),
  note: z.unknown().optional(),
});

export const POST = write(
  async (input) => {
    const machine = input.machine ?? "";
    const id = input.id;
    if (!machine || !isInboxId(id)) return json({ why: "a row is a machine and one message id" }, 400);
    if (isCardRow({ machine }))
      return json({ why: "a message on a card is handled by a message-read comment, not from this page" }, 400);
    const agent = input.agent;
    if (agent !== undefined && !isAgent(agent)) {
      return json({ why: "an agent is plain text, 64 characters at most" }, 400);
    }
    const key = keyOf({ machine, id });
    if (input.claim === true) {
      if (agent === undefined) return json({ why: "a lease names the agent" }, 400);
      const minutes = leaseMinutes(input.minutes);
      if (minutes === null) return json({ why: "minutes is a number of minutes, 1 at least" }, 400);
      await claimInboxRow(key, agent, minutes);
      return json(await inboxView());
    }
    if (typeof input.handled !== "boolean") return json({ why: "a write claims the row or sets handled" }, 400);
    const note = input.note;
    if (note !== undefined && !isNote(note)) {
      return json({ why: "a note is plain text, 500 characters at most" }, 400);
    }
    await setInboxHandled(key, {
      handled: input.handled,
      by: agent ?? HANDLED_BY_PAGE,
      note: typeof note === "string" ? note : "",
    });
    return json(await inboxView());
  },
  { body: inboxWrite, phone: "anyone" },
);

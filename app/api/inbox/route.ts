import { HANDLED_BY_PAGE, isAgent, isCardRow, isInboxId, isNote, keyOf, leaseMinutes } from "@/lib/inbox";
import { claimInboxRow, InboxConflict, inboxView, setInboxHandled } from "@/lib/server/inbox";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { StateFileError } from "@/lib/server/state-file";

export const dynamic = "force-dynamic";

async function body(req: Request): Promise<Record<string, unknown>> {
  try {
    const raw = await req.json();
    return raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const GET = route(async () => inboxView());

async function answer(write: () => Promise<unknown>) {
  try {
    await write();
  } catch (e) {
    if (e instanceof StateFileError || e instanceof InboxConflict) return json({ why: e.message }, 409);
    throw e;
  }
  return json(await inboxView());
}

export const POST = route(
  async (req: Request) => {
    const input = await body(req);
    const machine = typeof input.machine === "string" ? input.machine : "";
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
      return answer(() => claimInboxRow(key, agent, minutes));
    }
    if (typeof input.handled !== "boolean") return json({ why: "a write claims the row or sets handled" }, 400);
    const note = input.note;
    if (note !== undefined && !isNote(note)) {
      return json({ why: "a note is plain text, 500 characters at most" }, 400);
    }
    return answer(() =>
      setInboxHandled(key, {
        handled: input.handled as boolean,
        by: agent ?? HANDLED_BY_PAGE,
        note: typeof note === "string" ? note : "",
      }),
    );
  },
  { phone: "anyone" },
);

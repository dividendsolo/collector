import { z } from "zod";
import { isBriefFile, keyOf } from "@/lib/briefs";
import { briefsView, isItem, setBriefState, setItemDone } from "@/lib/server/briefs";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async () => briefsView());

const briefWrite = z.object({
  machine: z.string().optional(),
  file: z.unknown().optional(),
  item: z.unknown().optional(),
  done: z.unknown().optional(),
  read: z.boolean().optional(),
  archived: z.boolean().optional(),
});

type Tick = { item?: unknown; done?: unknown };

async function tickItem(machine: string, file: string, input: Tick) {
  if (!isItem(input.item) || typeof input.done !== "boolean")
    return json({ why: "a tick is an item number from 0 and done true or false" }, 400);
  const state = await setItemDone(keyOf({ machine, file }), input.item, input.done);
  return json({ done: state.done[keyOf({ machine, file })] || [] });
}

export const POST = write(
  async (input) => {
    const machine = input.machine ?? "";
    const file = input.file;
    if (!machine || !isBriefFile(file)) return json({ why: "a brief is a machine and one .md file name" }, 400);
    if ("item" in input) return tickItem(machine, file, input);
    const change = {
      ...(typeof input.read === "boolean" ? { read: input.read } : {}),
      ...(typeof input.archived === "boolean" ? { archived: input.archived } : {}),
    };
    if (!("read" in change) && !("archived" in change)) return json({ why: "a write sets read or archived" }, 400);
    await setBriefState(keyOf({ machine, file }), change);
    return json(await briefsView());
  },
  {
    body: briefWrite,
    phone: (_req, body) => {
      const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      return !("item" in input) && typeof input.archived === "boolean";
    },
  },
);

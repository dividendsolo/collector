import { isBriefFile, keyOf } from "@/lib/briefs";
import { BriefsStoreError, briefsView, isItem, setBriefState, setItemDone } from "@/lib/server/briefs";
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

export const GET = route(async () => briefsView());

const writeFailure = (e: unknown) => {
  if (e instanceof StateFileError) return json({ why: e.message }, 409);
  if (e instanceof BriefsStoreError) return json({ why: e.message }, e.status ?? 502);
  return null;
};

async function tickItem(machine: string, file: string, input: Record<string, unknown>) {
  if (!isItem(input.item) || typeof input.done !== "boolean")
    return json({ why: "a tick is an item number from 0 and done true or false" }, 400);
  try {
    const state = await setItemDone(keyOf({ machine, file }), input.item, input.done);
    return json({ done: state.done[keyOf({ machine, file })] || [] });
  } catch (e) {
    const failure = writeFailure(e);
    if (failure) return failure;
    throw e;
  }
}

export const POST = route(
  async (req: Request) => {
    const input = await body(req);
    const machine = typeof input.machine === "string" ? input.machine : "";
    const file = input.file;
    if (!machine || !isBriefFile(file)) return json({ why: "a brief is a machine and one .md file name" }, 400);
    if ("item" in input) return tickItem(machine, file, input);
    const change = {
      ...(typeof input.read === "boolean" ? { read: input.read } : {}),
      ...(typeof input.archived === "boolean" ? { archived: input.archived } : {}),
    };
    if (!("read" in change) && !("archived" in change)) return json({ why: "a write sets read or archived" }, 400);
    try {
      await setBriefState(keyOf({ machine, file }), change);
    } catch (e) {
      const failure = writeFailure(e);
      if (failure) return failure;
      throw e;
    }
    return json(await briefsView());
  },
  {
    phone: (_req, body) => {
      const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
      return !("item" in input) && typeof input.archived === "boolean";
    },
  },
);

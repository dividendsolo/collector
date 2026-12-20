import { z } from "zod";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";
import { saveSetting, settingsView } from "@/lib/server/settings";

export const dynamic = "force-dynamic";

export const GET = route(async () => ({ answers: settingsView() }));

const settingsWrite = z.object({ id: z.unknown().optional(), value: z.unknown().optional() });

export const POST = write(
  async (body) => {
    if (typeof body.id !== "string") return json({ why: "Name the answer to save." }, 400);
    saveSetting(body.id, body.value);
    return json({ answers: settingsView() });
  },
  { body: settingsWrite, json: true, phone: true },
);

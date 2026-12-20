import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { SettingsError, saveSetting, settingsView } from "@/lib/server/settings";
import { StateFileError } from "@/lib/server/state-file";

export const dynamic = "force-dynamic";

export const GET = route(async () => ({ answers: settingsView() }));

export const POST = route(
  async (req: Request) => {
    if (!req.headers.get("content-type")?.startsWith("application/json"))
      return new Response("Not found", { status: 404 });
    let body: { id?: unknown; value?: unknown };
    try {
      body = await req.json();
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (typeof body?.id !== "string") return json({ why: "Name the answer to save." }, 400);
    try {
      saveSetting(body.id, body.value);
    } catch (e) {
      if (e instanceof SettingsError) return json({ why: e.message }, 400);
      if (e instanceof StateFileError) return json({ why: e.message }, 409);
      throw e;
    }
    return json({ answers: settingsView() });
  },
  { phone: true },
);

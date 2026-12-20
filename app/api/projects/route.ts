import { projects, saveProjects } from "@/lib/server/projects";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { StateFileError } from "@/lib/server/state-file";

export const dynamic = "force-dynamic";
export const GET = route(async () => projects());

export const POST = route(
  async (req: Request) => {
    if (req.headers.get("content-type") !== "application/json") return new Response("Not found", { status: 404 });
    let repos: unknown;
    try {
      repos = (await req.json()).repos;
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    if (!Array.isArray(repos)) return new Response("Bad request", { status: 400 });
    try {
      saveProjects(repos);
    } catch (e) {
      if (e instanceof StateFileError) return json({ why: e.message }, 409);
      throw e;
    }
    return json(await projects(true));
  },
  { phone: true },
);

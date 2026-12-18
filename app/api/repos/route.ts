import { config, projectRepos } from "@/lib/server/config";
import { allRepos } from "@/lib/server/projects";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async (req) => ({
  repos: await allRepos.get({ force: new URL(req.url).searchParams.has("fresh"), wait: true }),
  chosen: projectRepos(config()),
}));

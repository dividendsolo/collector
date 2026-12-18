import { githubRepos } from "@/lib/server/github-repos";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";
export const GET = route(async () => ({ repos: await githubRepos() }));

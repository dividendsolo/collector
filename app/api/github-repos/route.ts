import { githubRepos } from "@/lib/server/github-repos";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";
export const GET = async (req: Request) => guard(req) ?? json({ repos: await githubRepos() });

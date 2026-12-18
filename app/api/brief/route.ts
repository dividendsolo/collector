import { isBriefFile } from "@/lib/briefs";
import { briefBody } from "@/lib/server/briefs";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const machine = q.get("machine") || "";
  const file = q.get("file") || "";
  if (!machine || !isBriefFile(file)) return json({ why: "a brief is a machine and one .md file name" }, 400);
  const { brief, why } = await briefBody(machine, file);
  return brief ? json({ brief }) : json({ why }, 404);
});

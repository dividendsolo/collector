import { readReview } from "@/lib/server/arch-reviews";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const read = await readReview(q.get("machine") || "", q.get("repo") || "", q.get("day") || "");
  if (!("html" in read)) return json({ why: read.why }, read.status);
  return new Response(read.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "sandbox allow-scripts",
      "x-content-type-options": "nosniff",
    },
  });
});

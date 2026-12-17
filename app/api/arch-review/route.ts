import { readReview } from "@/lib/server/arch-reviews";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
  const q = new URL(req.url).searchParams;
  const read = await readReview(q.get("machine") || "", q.get("repo") || "", q.get("day") || "");
  if (!("html" in read)) return json({ why: read.why }, read.status);
  return new Response(read.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": "sandbox allow-scripts",
      "x-content-type-options": "nosniff",
    },
  });
}

import { SHORT_REPO } from "@/lib/card-store";
import { COMMENT_TYPES, readStoreAttachment } from "@/lib/server/card-store";
import { refusalResponse } from "@/lib/server/refusal";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";

export const dynamic = "force-dynamic";

const fail = (error: unknown) => refusalResponse(error) ?? json({ why: String(error) }, 500);

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const repo = q.get("repo") || "";
  const n = q.get("n") || "";
  const id = q.get("id") || "";
  if (!SHORT_REPO.test(repo) || !/^\d+$/.test(n) || !/^\d+$/.test(id))
    return json({ why: "name the card as a repo, a number and an attachment id" }, 400);
  try {
    const found = await readStoreAttachment(repo, Number(n), Number(id));
    if (!found) return json({ why: `no image ${id} on ${repo}#${n}` }, 404);
    const type = Object.values(COMMENT_TYPES).includes(found.type) ? found.type : "application/octet-stream";
    return new Response(new Uint8Array(found.bytes), {
      headers: {
        "Content-Type": type,
        "Content-Length": String(found.bytes.length),
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return fail(error);
  }
});

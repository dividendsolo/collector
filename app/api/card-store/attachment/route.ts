import { SHORT_REPO } from "@/lib/card-store";
import { CardStoreError, COMMENT_TYPES, readStoreAttachment } from "@/lib/server/card-store";
import { guard } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

const statusOf = (code: number | null) => (code && code >= 400 && code < 600 ? code : 502);

const fail = (error: unknown) =>
  error instanceof CardStoreError
    ? json({ why: error.message }, statusOf(error.code))
    : json({ why: String(error) }, 500);

export async function GET(req: Request) {
  const refusal = guard(req);
  if (refusal) return refusal;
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
        "content-type": type,
        "content-length": String(found.bytes.length),
        "cache-control": "private, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (error) {
    return fail(error);
  }
}

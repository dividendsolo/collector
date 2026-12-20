import { z } from "zod";
import { closesCard } from "@/lib/card-move";
import { checkCardWrite, SHORT_REPO } from "@/lib/card-store";
import { COMMENT_MAX_BYTES, readStoreCardFor, writeStoreCard, writeStoreCommentFor } from "@/lib/server/card-store";
import { config } from "@/lib/server/config";
import { caller } from "@/lib/server/guard";
import { refusalResponse } from "@/lib/server/refusal";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";
import { statusSets } from "@/lib/statuses";

export const dynamic = "force-dynamic";

const fail = (error: unknown) => refusalResponse(error) ?? json({ why: String(error) }, 500);

export const GET = route(async (req) => {
  const q = new URL(req.url).searchParams;
  const repo = q.get("repo") || "";
  const n = q.get("n") || "";
  if (!SHORT_REPO.test(repo) || !/^\d+$/.test(n)) return new Response("Bad request", { status: 400 });
  try {
    return json((await readStoreCardFor(repo, Number(n))) ?? { card: null, events: [] });
  } catch (error) {
    return fail(error);
  }
});

export const POST = route(
  async (req: Request) => {
    const form = await req.formData().catch(() => null);
    if (!form) return json({ why: "a comment comes as a form" }, 400);
    const repo = String(form.get("repo") ?? "");
    const n = String(form.get("n") ?? "");
    const body = String(form.get("body") ?? "");
    if (!SHORT_REPO.test(repo) || !/^\d+$/.test(n)) return json({ why: "name the card as a repo and a number" }, 400);
    const upload = form.get("file");
    if (upload instanceof File && upload.size > COMMENT_MAX_BYTES)
      return json({ why: `an attachment is at most ${COMMENT_MAX_BYTES / (1024 * 1024)} MB` }, 400);
    const file =
      upload instanceof File && upload.size > 0
        ? { name: upload.name, type: upload.type, bytes: Buffer.from(await upload.arrayBuffer()) }
        : undefined;
    try {
      await writeStoreCommentFor(repo, Number(n), body, file);
      return json(await readStoreCardFor(repo, Number(n)));
    } catch (error) {
      return fail(error);
    }
  },
  { phone: "anyone" },
);

const cardWrite = z.object({
  repo: z.string().optional(),
  number: z.number().optional(),
  status: z.string().optional(),
  priority: z.string().optional(),
  type: z.string().optional(),
  area: z.string().optional(),
});

export const PATCH = write(
  async (body, req) => {
    const checked = checkCardWrite(body);
    if (!checked.ok) return json({ why: checked.why }, 400);
    const { status } = checked.write;
    if (caller(req) === "phone" && status && closesCard(status, statusSets(config()).done))
      return json({ why: "closing a card stays on the Mac" }, 403);
    try {
      return json(await writeStoreCard(checked.write));
    } catch (error) {
      return fail(error);
    }
  },
  { body: cardWrite, phone: "anyone" },
);

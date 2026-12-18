import { closesCard } from "@/lib/card-move";
import { checkCardWrite, SHORT_REPO } from "@/lib/card-store";
import {
  CardStoreError,
  COMMENT_MAX_BYTES,
  readStoreCardFor,
  writeStoreCard,
  writeStoreCommentFor,
} from "@/lib/server/card-store";
import { config } from "@/lib/server/config";
import { caller } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { statusSets } from "@/lib/statuses";

export const dynamic = "force-dynamic";

const statusOf = (code: number | null) => (code && code >= 400 && code < 600 ? code : 502);

const fail = (error: unknown) =>
  error instanceof CardStoreError
    ? json({ why: error.message }, statusOf(error.code))
    : json({ why: String(error) }, 500);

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

export const PATCH = route(
  async (req: Request) => {
    const checked = checkCardWrite(await req.json().catch(() => null));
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
  { phone: "anyone" },
);

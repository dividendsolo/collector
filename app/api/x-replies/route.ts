import { z } from "zod";
import { isBriefFile } from "@/lib/briefs";
import { briefBody } from "@/lib/server/briefs";
import { config, machinesOf } from "@/lib/server/config";
import { isXReply } from "@/lib/server/open-url";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";
import { recordReply, replyPostId, sentReply } from "@/lib/server/x-replies";

export const dynamic = "force-dynamic";

const replied = z.object({ machine: z.string(), file: z.string(), url: z.string() });

const notSaved = (why: string, status: number) => json({ why: `Your reply was not recorded: ${why}` }, status);

export const POST = write(
  async ({ machine, file, url }) => {
    const id = isXReply(url) ? replyPostId(url) : null;
    if (!id || !isBriefFile(file)) return notSaved("this is not a reply link in a brief", 400);
    const target = machinesOf(config()).find((m) => m.name === machine);
    if (!target) return notSaved(`config.json has no machine named ${machine}`, 404);
    const { brief, why } = await briefBody(machine, file);
    if (!brief) return notSaved(why || "the brief could not be read", 502);
    const row = sentReply(String(brief.body ?? ""), id);
    if (!row) return notSaved("the brief has no lead for this post", 404);
    const error = await recordReply(target, id, row);
    return error ? notSaved(`${machine} did not save it: ${error}`, 502) : json({ ok: true });
  },
  { body: replied, phone: "anyone" },
);

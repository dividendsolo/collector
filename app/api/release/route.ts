import { z } from "zod";
import { poll } from "@/lib/server/board";
import { expandHome } from "@/lib/server/paths";
import { json } from "@/lib/server/respond";
import { write } from "@/lib/server/route";
import { runText } from "@/lib/server/run";
import { AGENT_STACK_STATUSES } from "@/lib/statuses";

export const dynamic = "force-dynamic";

const releaseWrite = z.object({
  repo: z.unknown().optional(),
  number: z.unknown().optional(),
  from: z.unknown().optional(),
});

export const POST = write(
  async (body) => {
    const { repo, number, from } = body;
    if (typeof repo !== "string" || !/^[\w.-]+$/.test(repo) || repo.includes(".."))
      return json({ ok: false, why: "bad repo" }, 400);
    if (typeof number !== "number" || !Number.isInteger(number) || number < 1)
      return json({ ok: false, why: "bad number" }, 400);
    if (typeof from !== "string" || !AGENT_STACK_STATUSES.waiting.includes(from))
      return json({ ok: false, why: "not a waiting lane" }, 400);
    const r = await runText(
      [expandHome("~/.local/bin/status"), "set", `${repo}#${number}`, "ready-for-agent", "--expect", from],
      { timeout: 30 },
    );
    if (!r.ok) return json({ ok: false, why: (r.error || r.stdout || "status failed").trim().slice(0, 200) }, 409);
    await poll("release").catch(() => {});
    return json({ ok: true });
  },
  { body: releaseWrite, phone: true },
);

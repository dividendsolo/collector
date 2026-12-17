import { isBriefFile, walkKey, walkPrompt, walkSkill } from "@/lib/briefs";
import { dateTime } from "@/lib/clock";
import { config } from "@/lib/server/config";
import { openFixes, openFixPane } from "@/lib/server/debug-fix";
import { guard, refusePhone } from "@/lib/server/guard";
import { json } from "@/lib/server/respond";

export const dynamic = "force-dynamic";

const MACHINE = /^[\w.-]+$/;

export async function POST(req: Request) {
  const refusal = guard(req) ?? refusePhone(req);
  if (refusal) return refusal;
  const body = (await req.json().catch(() => ({}))) as { brief?: unknown; machine?: unknown; file?: unknown };
  const skill = walkSkill(typeof body.brief === "string" ? body.brief : null, config().briefs);
  const machine = typeof body.machine === "string" ? body.machine : "";
  if (!skill || !MACHINE.test(machine) || !isBriefFile(body.file))
    return json({ ok: false, why: "a walk is a watch brief, its machine and its .md file" }, 400);
  const file = body.file;
  const key = walkKey(machine, file);
  if ((await openFixes())[key]) return json({ ok: false, why: "this brief's walk is already open in tmux" }, 409);
  const sent = file.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})(\d{2})Z/);
  const day = sent
    ? dateTime(
        `${sent[1]}-${sent[2]}-${sent[3]}T${sent[4]}:${sent[5]}:${sent[6]}Z`,
        { month: "short", day: "numeric" },
        "UTC",
      )
    : file;
  const r = await openFixPane(key, walkPrompt(skill, machine, file), `${body.brief} · ${day}`);
  return json(r, r.ok ? 200 : 409);
}

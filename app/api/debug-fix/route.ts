import { homedir } from "node:os";
import { fullRepo, type PrioritySourceRow, p0Rows, TRIAGE_LANE } from "@/lib/priority";
import { ticketsView } from "@/lib/server/board";
import { config, foremanDirOf } from "@/lib/server/config";
import {
  closeFixPane,
  leftoverKey,
  leftoverPrompt,
  mainChecksPrompt,
  mainKey,
  openDebugSession,
  openFixes,
  openFixPane,
  TRIAGE_KEY,
  triageKey,
  triagePrompt,
  unblockKey,
  unblockPrompt,
} from "@/lib/server/debug-fix";
import { withSteps } from "@/lib/server/fix-step";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { route } from "@/lib/server/route";
import { runText } from "@/lib/server/run";
import { brokenStep } from "@/lib/server/warnings";
import { isRead } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const POST = route(
  async (req: Request) => {
    const body = await req.json().catch(() => null);
    if (body?.triage) {
      const t = ticketsView();
      const card = t.tickets.find(
        (x: any) =>
          t.each.includes(x.lane) &&
          x.lane === TRIAGE_LANE &&
          fullRepo(x) === body.triage.repo &&
          Number(x.number) === body.triage.number,
      );
      if (!card) return json({ ok: false, why: "that card is not in needs-triage now" }, 409);
      const fixes = await openFixes();
      const open = Object.entries(fixes).find(([k]) => k === TRIAGE_KEY || k.startsWith(`${TRIAGE_KEY}/`))?.[1];
      if (open)
        return json(
          {
            ok: false,
            why: `a triage session is already open${open.card ? ` for ${open.card.repo}#${open.card.number}` : ""}`,
          },
          409,
        );
      const ref = { repo: fullRepo(card), number: Number(card.number) };
      const r = await openFixPane(triageKey(ref), triagePrompt(ref), `triage ${ref.repo}#${ref.number}`);
      return json(r, r.ok ? 200 : 500);
    }
    if (body?.unblock) {
      const t = ticketsView();
      const waiting = t.tickets.filter((x: any) => t.each.includes(x.lane));
      const unblockOf = (row: PrioritySourceRow | undefined) =>
        row?.act?.kind === "debug" && "unblock" in row.act.debug ? row.act.debug.unblock : null;
      const row = p0Rows(waiting).find((r) => {
        const u = unblockOf(r);
        return u !== null && u.repo === body.unblock.repo && u.number === body.unblock.number;
      });
      const card = row && waiting.find((x: any) => x.url === row.url);
      const unblock = unblockOf(row);
      if (!unblock || !card) return json({ ok: false, why: "that card is not a P0 waiting on you now" }, 409);
      const r = await openFixPane(
        unblockKey(unblock),
        unblockPrompt(unblock),
        `unblock ${unblock.repo}#${unblock.number}`,
      );
      return json(r, r.ok ? 200 : 500);
    }
    if (body?.leftover) {
      const snap = await snapshot.get();
      const m = snap.machines.filter(isRead).find((x: any) => x.name === body.leftover.machine);
      const r0 = (m?.running || []).find(
        (x: any) => x.type === "leftover" && x.repo === body.leftover.repo && x.card === body.leftover.card,
      );
      if (!m || !r0 || typeof r0.repo !== "string" || typeof r0.card !== "number")
        return json({ ok: false, why: "nothing is left behind there now" }, 409);
      const ssh = (config().machines || []).find((x: any) => x.name === m.name)?.ssh ?? null;
      const key = leftoverKey({ machine: m.name, repo: r0.repo, card: r0.card });
      const prompt = leftoverPrompt(
        { machine: m.name, ssh, local: Boolean(m.local) },
        { repo: r0.repo, card: r0.card, name: r0.name, port: r0.port, seconds: r0.seconds },
      );
      const r = await openFixPane(key, prompt, `leftover ${r0.repo}#${r0.card} · ${m.name}`);
      return json(r, r.ok ? 200 : 500);
    }
    if (body?.fixMain) {
      const snap = await snapshot.get();
      const m = snap.machines.filter(isRead).find((x: any) => x.name === body.fixMain.machine);
      const b = (m?.host_broken || []).find((x: any) => x.repo === body.fixMain.repo);
      if (!m || !b) return json({ ok: false, why: "main passes there now: nothing to fix" }, 409);
      const foremanDir = foremanDirOf(config());
      if (!foremanDir) return json({ ok: false, why: "no foreman_dir set" }, 409);
      const ssh = (config().machines || []).find((x: any) => x.name === m.name)?.ssh ?? null;
      const prompt = mainChecksPrompt(
        { machine: m.name, ssh, local: Boolean(m.local) },
        { repo: b.repo, ...brokenStep(b.line), error: b.error },
        foremanDir,
      );
      const r = await openFixPane(mainKey({ machine: m.name, repo: b.repo }), prompt, `${b.repo} main · ${m.name}`);
      return json(r, r.ok ? 200 : 500);
    }
    const machine = typeof body?.machine === "string" ? body.machine : "";
    const id = typeof body?.id === "string" ? body.id : "";
    const snap = await snapshot.get();
    const m = snap.machines.filter(isRead).find((x: any) => x.name === machine);
    const j = (m?.jobs || []).find((x: any) => x.id === id);
    if (!m || !j || !j.id || !j.name) return json({ ok: false, why: `no job ${id} on ${machine}` }, 404);
    if (!j.last_status || j.last_status.startsWith("ok"))
      return json({ ok: false, why: `${j.name}'s last run did not fail` }, 409);
    const ssh = (config().machines || []).find((x: any) => x.name === machine)?.ssh ?? null;
    const r = await openDebugSession({ machine, ssh, local: Boolean(m.local) }, { ...j, id: j.id, name: j.name });
    return json(r, r.ok ? 200 : 500);
  },
  { phone: true },
);

export const GET = route(async () => ({ fixes: withSteps(await openFixes(), homedir()) }));

export const DELETE = route(
  async (req: Request) => {
    const body = await req.json().catch(() => null);
    const key = typeof body?.key === "string" ? body.key : "";
    if (!key) return json({ ok: false, why: "no session named" }, 400);
    const pane = typeof body?.pane === "string" ? body.pane : undefined;
    const r = await closeFixPane(key, runText, pane);
    return r.ok ? json({ ok: true }) : json(r, 409);
  },
  { phone: true },
);

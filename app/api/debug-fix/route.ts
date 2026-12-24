import { homedir } from "node:os";
import { z } from "zod";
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
import { canRetry, labelFailureKey, labelFailurePrompt } from "@/lib/server/label-failures";
import { snapshot } from "@/lib/server/machines";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";
import { runText } from "@/lib/server/run";
import { cardTitle, fixTitle, labelsTitle, leftoverTitle } from "@/lib/server/thread-title";
import { brokenStep, whatFails } from "@/lib/server/warnings";
import { isRead } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

const cardRef = z.object({ repo: z.string().optional(), number: z.number().optional() });

const fixWrite = z.object({
  triage: cardRef.optional(),
  unblock: cardRef.optional(),
  leftover: z
    .object({
      machine: z.string().optional(),
      repo: z.string().optional(),
      card: z.number().optional(),
    })
    .optional(),
  fixMain: z.object({ machine: z.string().optional(), repo: z.string().optional() }).optional(),
  labels: z.object({ machine: z.string().optional() }).optional(),
  machine: z.string().optional(),
  id: z.string().optional(),
});

export const POST = write(
  async (body) => {
    const triage = body.triage;
    if (triage) {
      const t = ticketsView();
      const card = t.tickets.find(
        (x: any) =>
          t.each.includes(x.lane) &&
          x.lane === TRIAGE_LANE &&
          fullRepo(x) === triage.repo &&
          Number(x.number) === triage.number,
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
      const r = await openFixPane(
        triageKey(ref),
        triagePrompt(ref),
        `triage ${ref.repo}#${ref.number}`,
        cardTitle(ref, "triage"),
      );
      return json(r, r.ok ? 200 : 500);
    }
    const unblockRef = body.unblock;
    if (unblockRef) {
      const t = ticketsView();
      const waiting = t.tickets.filter((x: any) => t.each.includes(x.lane));
      const unblockOf = (row: PrioritySourceRow | undefined) =>
        row?.act?.kind === "debug" && "unblock" in row.act.debug ? row.act.debug.unblock : null;
      const row = p0Rows(waiting).find((r) => {
        const u = unblockOf(r);
        return u !== null && u.repo === unblockRef.repo && u.number === unblockRef.number;
      });
      const card = row && waiting.find((x: any) => x.url === row.url);
      const unblock = unblockOf(row);
      if (!unblock || !card) return json({ ok: false, why: "that card is not a P0 waiting on you now" }, 409);
      const r = await openFixPane(
        unblockKey(unblock),
        unblockPrompt(unblock),
        `unblock ${unblock.repo}#${unblock.number}`,
        cardTitle(unblock, "unblock"),
      );
      return json(r, r.ok ? 200 : 500);
    }
    const leftoverRef = body.leftover;
    if (leftoverRef) {
      const snap = await snapshot.get();
      const m = snap.machines.filter(isRead).find((x: any) => x.name === leftoverRef.machine);
      const r0 = (m?.running || []).find(
        (x: any) => x.type === "leftover" && x.repo === leftoverRef.repo && x.card === leftoverRef.card,
      );
      if (!m || !r0 || typeof r0.repo !== "string" || typeof r0.card !== "number")
        return json({ ok: false, why: "nothing is left behind there now" }, 409);
      const ssh = (config().machines || []).find((x: any) => x.name === m.name)?.ssh ?? null;
      const key = leftoverKey({ machine: m.name, repo: r0.repo, card: r0.card });
      const prompt = leftoverPrompt(
        { machine: m.name, ssh, local: Boolean(m.local) },
        { repo: r0.repo, card: r0.card, name: r0.name, port: r0.port, seconds: r0.seconds },
      );
      const r = await openFixPane(
        key,
        prompt,
        `leftover ${r0.repo}#${r0.card} · ${m.name}`,
        leftoverTitle({ repo: r0.repo, number: r0.card }),
      );
      return json(r, r.ok ? 200 : 500);
    }
    const labelsRef = body.labels;
    if (labelsRef) {
      const snap = await snapshot.get();
      const m = snap.machines.filter(isRead).find((x) => x.name === labelsRef.machine);
      const broken = m?.label_failures.filter((f) => !m.local || !canRetry(f)) ?? [];
      if (!m || !broken.length) return json({ ok: false, why: "every label is saved now: nothing to fix" }, 409);
      const r = await openFixPane(
        labelFailureKey(m.name),
        labelFailurePrompt(m.name, broken),
        `labels · ${m.name}`,
        labelsTitle(broken),
      );
      return json(r, r.ok ? 200 : 500);
    }
    const fixMainRef = body.fixMain;
    if (fixMainRef) {
      const snap = await snapshot.get();
      const m = snap.machines.filter(isRead).find((x: any) => x.name === fixMainRef.machine);
      const b = (m?.host_broken || []).find((x: any) => x.repo === fixMainRef.repo);
      if (!m || !b) return json({ ok: false, why: "main passes there now: nothing to fix" }, 409);
      const foremanDir = foremanDirOf(config());
      if (!foremanDir) return json({ ok: false, why: "no foreman_dir set" }, 409);
      const ssh = (config().machines || []).find((x: any) => x.name === m.name)?.ssh ?? null;
      const prompt = mainChecksPrompt(
        { machine: m.name, ssh, local: Boolean(m.local) },
        { repo: b.repo, ...brokenStep(b.line), error: b.error },
        foremanDir,
      );
      const r = await openFixPane(
        mainKey({ machine: m.name, repo: b.repo }),
        prompt,
        `${b.repo} main · ${m.name}`,
        fixTitle(b.repo, whatFails(b)),
      );
      return json(r, r.ok ? 200 : 500);
    }
    const machine = body.machine ?? "";
    const id = body.id ?? "";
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
  { body: fixWrite, phone: true },
);

export const GET = route(async () => ({ fixes: withSteps(await openFixes(), homedir()) }));

export const DELETE = write(
  async (body) => {
    const key = body.key ?? "";
    if (!key) return json({ ok: false, why: "no session named" }, 400);
    const r = await closeFixPane(key, runText, body.pane);
    return r.ok ? json({ ok: true }) : json(r, 409);
  },
  { body: z.object({ key: z.string().optional(), pane: z.string().optional() }), phone: true },
);

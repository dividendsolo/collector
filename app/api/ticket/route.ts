import { z } from "zod";
import { typeLabel } from "@/lib/card-store";
import { poll, readStatusRepos } from "@/lib/server/board";
import { cardStoreFailure, cardUrl, createStoreCard, storeRepoSet } from "@/lib/server/card-store";
import { ghCli } from "@/lib/server/gh";
import { expandHome } from "@/lib/server/paths";
import { json } from "@/lib/server/respond";
import { route, write } from "@/lib/server/route";
import { runText } from "@/lib/server/run";
import {
  cardFailed,
  checkTicket,
  issueNumber,
  notMoved,
  notRanked,
  type TicketDraft,
  type TicketTarget,
} from "@/lib/ticket";

export const dynamic = "force-dynamic";

const STATUS = () => expandHome("~/.local/bin/status");
const said = (r: { error: string | null; stdout: string }, fallback: string) =>
  (r.error || r.stdout || fallback).trim().slice(0, 300);

export const GET = route(async () => {
  const repos = (await readStatusRepos()) || [];
  const held = await storeRepoSet().catch(() => null);
  return { repos, storeRepos: [...(held ?? [])] };
});

const ticketWrite = z.object({
  repo: z.unknown().optional(),
  title: z.unknown().optional(),
  body: z.unknown().optional(),
  type: z.unknown().optional(),
  priority: z.unknown().optional(),
  status: z.unknown().optional(),
  area: z.unknown().optional(),
});

export const POST = write(
  async (input) => {
    const roster = (await readStatusRepos()) || [];
    const picked = await targetOf(input, roster);
    if (!picked.ok) return json({ ok: false, why: cardFailed("store", picked.why) }, 502);
    const check = checkTicket(input, roster, picked.target);
    if (!check.ok) return json({ ok: false, why: check.why }, 400);
    return picked.target === "store" ? madeInStore(check.ticket) : madeOnGitHub(check.ticket);
  },
  { body: ticketWrite, phone: true },
);

type Picked = { ok: true; target: TicketTarget } | { ok: false; why: string };

async function targetOf(body: unknown, roster: string[]): Promise<Picked> {
  const repo = (body as { repo?: unknown } | null)?.repo;
  if (typeof repo !== "string" || !roster.includes(repo)) return { ok: true, target: "github" };
  try {
    const store = await storeRepoSet();
    return { ok: true, target: store?.has(repo) ? "store" : "github" };
  } catch (error) {
    return { ok: false, why: cardStoreFailure(error).why };
  }
}

async function madeInStore(t: TicketDraft) {
  try {
    const card = await createStoreCard({
      repo: t.repo,
      title: t.title,
      body: t.body,
      status: t.status,
      priority: t.priority,
      type: t.type,
      area: t.area,
    });
    await poll("new-ticket").catch(() => {});
    return json({ ok: true, url: cardUrl(t.repo, card.number), number: card.number });
  } catch (error) {
    const failed = cardStoreFailure(error);
    return json({ ok: false, why: cardFailed("store", failed.why) }, failed.code);
  }
}

async function madeOnGitHub(t: TicketDraft) {
  const made = await ghCli(
    ["issue", "create", "-R", t.repo, "--title", t.title, "--label", typeLabel(t.type), "--body-file", "-"],
    { timeout: 30, input: t.body },
  );
  const madeOut = { error: made.ok ? null : made.error, stdout: made.ok ? made.data : "" };
  const url = madeOut.stdout.trim().split("\n").pop() || "";
  const number = issueNumber(url);
  if (!made.ok || !number)
    return json({ ok: false, why: cardFailed("github", said(madeOut, "gh gave no issue URL")) }, 502);

  const card = `${t.repo}#${number}`;
  const why = await moveCard(card, t.status, t.priority);
  await poll("new-ticket").catch(() => {});
  if (!why) return json({ ok: true, url, number });
  return json({ ok: false, url, number, why }, 502);
}

async function moveCard(card: string, status: string, priority: string): Promise<string | null> {
  const moved = await runText([STATUS(), "set", card, status], { timeout: 30 });
  if (!moved.ok) return notMoved(card, said(moved, "status set failed"));
  if (priority === "none") return null;
  const ranked = await runText([STATUS(), "priority", card, priority], { timeout: 30 });
  if (!ranked.ok) return notRanked(card, said(ranked, "status priority failed"));
  return null;
}

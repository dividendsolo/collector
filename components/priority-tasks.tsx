"use client";

import { useState } from "react";
import { clockDateTime, clockTime, dateTime } from "@/lib/clock";
import { ago } from "@/lib/format";
import { cardRowId, jumpHref } from "@/lib/jump";
import { TRANSITION_EMPTY } from "@/lib/motion";
import {
  type AcknowledgedRow,
  blockerView,
  type PriorityAction,
  type PriorityRow,
  type PrioritySourceRow,
  priorityRows,
} from "@/lib/priority";
import type { ProposalsRead } from "@/lib/server/proposals";
import { setAck, useAcks, useAckTimes } from "./acks";
import { useBriefs } from "./briefs";
import { useApi, useLive } from "./data";
import { DebugFix } from "./fixes";
import { Marquee } from "./marquee";
import { RepoMark } from "./repo-mark";
import { useSide } from "./side";
import { BlurText, Icon, PanelHead } from "./ui";
import { withViewTransition } from "./view-transition";
import { useWaiting } from "./waiting";

function AlertAction({ action, done }: { action: Extract<PriorityAction, { kind: "post" }>; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const click = async () => {
    setBusy(true);
    setWhy("");
    try {
      const r = await fetch(action.post, { method: "POST" });
      const body = await r.json().catch(() => ({}));
      if (r.ok) done();
      else setWhy(body.why || `failed (${r.status})`);
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <span className="act">
      {why ? <span className="why priority-tasks-why">{why}</span> : null}
      {action.icon ? (
        <button
          className="btn priority-tasks-btn icon-btn priority-tasks-icon-btn"
          type="button"
          onClick={click}
          disabled={busy}
          data-tip={action.tip ?? ""}
          data-tip-title={action.label}
          aria-label={action.label}
        >
          <Icon name={action.icon} />
        </button>
      ) : (
        <button className="btn priority-tasks-btn" type="button" onClick={click} disabled={busy}>
          {busy ? (action.busy ?? "Starting…") : action.label}
        </button>
      )}
    </span>
  );
}

function LoginAction({ login }: { login: { machine: string; provider: string; label: string } }) {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [link, setLink] = useState("");
  const [reused, setReused] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const { tick } = useLive();
  const click = async () => {
    setBusy(true);
    setWhy("");
    try {
      const r = await fetch("/api/model-login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(login),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok && body.link) {
        setLink(body.link);
        window.open(body.link, "_blank", "noopener,noreferrer");
      } else if (r.ok && body.reused) {
        setReused(true);
        tick();
      } else if (r.ok && body.signedIn) {
        setSignedIn(true);
        tick();
      } else {
        setWhy(body.why || `failed (${r.status})`);
      }
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <span className="act">
      {why ? <span className="why priority-tasks-why">{why}</span> : null}
      {link ? (
        <a className="btn priority-tasks-btn" href={link} target="_blank" rel="noreferrer">
          Approve in Nous (10 min)
        </a>
      ) : signedIn ? (
        <span className="text-muted-foreground">Signed in</span>
      ) : reused ? (
        <span className="why priority-tasks-why">
          Reused the login already on {login.machine} — no approval was needed. If agents still fall back, run hermes
          auth logout {login.provider} there and sign in again.
        </span>
      ) : (
        <button className="btn priority-tasks-btn" type="button" onClick={click} disabled={busy}>
          {busy ? "Starting…" : login.label}
        </button>
      )}
    </span>
  );
}

function CardJump({
  repo,
  number,
  page,
  tip = true,
  pr,
  href,
  ask,
}: {
  repo: string;
  number: number;
  page?: boolean;
  tip?: boolean;
  pr?: boolean;
  href?: string;
  ask?: string;
}) {
  const short = repo.split("/").pop();
  return (
    <a
      className={tip && !pr ? "plain card-jump card-tip priority-tasks-card-tip" : "plain card-jump"}
      href={pr ? href : page ? `#/card/${short}/${number}` : jumpHref("dashboard", cardRowId(repo, number))}
      aria-label={`${pr ? "PR " : ""}${repo}#${number}`}
      data-repo={short}
      data-card={number}
      {...(pr ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      {...(ask ? { "data-tip-ask": ask } : {})}
    >
      <RepoMark repo={repo} />
      {pr ? `PR #${number}` : `#${number}`}
    </a>
  );
}

type RowPaint = { text?: string; reason?: { text?: string } | null } & Pick<
  PrioritySourceRow,
  "card" | "parts" | "blockers" | "chained" | "cardRef" | "lane" | "queue" | "jump" | "filter" | "href" | "url" | "tip"
>;

export function PriorityRowText({ x }: { x: RowPaint }) {
  const text = x.text ?? "";
  const parts = x.parts;
  const cardRef = parts?.cardRef ?? x.cardRef;
  if (cardRef) {
    const fact = parts?.fact ?? text;
    const after = parts?.factAfter === true;
    return (
      <span className="chain">
        {after ? null : <span>{fact}</span>}
        <CardJump repo={cardRef.repo} number={cardRef.number} />
        {cardRef.lane ? <span className="sub">{cardRef.lane}</span> : null}
        {after ? <span>{fact}</span> : null}
      </span>
    );
  }
  const card = parts?.subject ?? x.card;
  if (card) {
    const blockers: { repo: string; number: number; lane: string; pr?: boolean; url?: string }[] =
      parts?.blockers ?? x.blockers ?? [];
    const { grouped, shown, earlier, more, singleChain } = parts?.blockersView ?? blockerView(blockers, x.chained);
    return (
      <span className="chain">
        <CardJump repo={card.repo} number={card.number} tip={!singleChain} ask={x.reason?.text || x.tip?.text} />
        {blockers.length ? null : (
          <span className="sub">
            {x.lane}
            {x.queue ? ` · #${x.queue} in the queue` : ""}
          </span>
        )}
        {grouped ? (
          <span className="chain-link chain-group">
            <span className="chain-arrow" role="img" aria-label="blocked by">
              →
            </span>
            <span>(</span>
            <span className="chain-members">
              {shown.map((r, i) => (
                <span key={`${r.repo}#${r.number}`} className="chain-member">
                  <CardJump repo={r.repo} number={r.number} page pr={r.pr} href={r.url} />
                  {r.lane && r.lane !== "blocked" ? <span className="sub">{r.lane}</span> : null}
                  {i < shown.length - 1 || more ? <span className="chain-comma">,</span> : null}
                </span>
              ))}
              {more ? <span className="chain-more">+{more}</span> : null}
            </span>
            <span>)</span>
          </span>
        ) : (
          <>
            {earlier ? (
              <span className="chain-link chain-faded" key={`${earlier.repo}#${earlier.number}`}>
                <span className="chain-arrow" role="img" aria-label="blocked by">
                  →
                </span>
                <CardJump
                  repo={earlier.repo}
                  number={earlier.number}
                  page
                  tip={false}
                  pr={earlier.pr}
                  href={earlier.url}
                />
              </span>
            ) : null}
            {shown.map((r, i) => (
              <span key={`${r.repo}#${r.number}`} className="chain-link">
                <span className="chain-arrow" role="img" aria-label="blocked by">
                  →
                </span>
                <CardJump
                  repo={r.repo}
                  number={r.number}
                  page
                  tip={!singleChain && i === shown.length - 1}
                  pr={r.pr}
                  href={r.url}
                />
                {i === shown.length - 1 && r.lane && r.lane !== "blocked" ? (
                  <span className="sub">{r.lane}</span>
                ) : null}
              </span>
            ))}
          </>
        )}
      </span>
    );
  }
  if (x.jump)
    return (
      <a className="plain row-link" href={`${jumpHref("dashboard", x.jump)}&${WAITING_FILTER}=${x.filter}`}>
        {x.text}
      </a>
    );
  if (x.href)
    return (
      <a className="plain row-link" href={x.href}>
        {x.text}
      </a>
    );
  if (x.url)
    return (
      <a className="plain" href={x.url} target="_blank" rel="noopener">
        {x.text}
      </a>
    );
  return <span>{x.text}</span>;
}

const WAITING_FILTER = "lane";

function chainTip(x: PriorityRow): { repo: string; number: number } | null {
  const blockers = x.blockers ?? [];
  if (x.group === "p0" && x.cardRef) return x.cardRef;
  if (!blockers.length || (blockers.length > 1 && !x.chained)) return null;
  const end = blockers[blockers.length - 1];
  return { repo: end.repo, number: end.number };
}

export function rowLabel(x: PriorityRow): string {
  const parts = x.parts;
  if (parts) {
    const end = parts.blockersView?.singleChain ? parts.blockers?.at(-1) : undefined;
    if (end) {
      return `${end.pr ? "PR " : ""}${end.repo}#${end.number}${end.lane && end.lane !== "blocked" ? ` ${end.lane}` : ""}`;
    }
    const ref = parts.cardRef ?? parts.subject;
    const card = ref && !parts.factAfter ? `${ref.repo}#${ref.number}` : "";
    return [parts.factAfter && ref ? `${ref.repo}#${ref.number} ${parts.fact}` : parts.fact, card, x.lane]
      .filter(Boolean)
      .join(" ");
  }
  const end = x.blockers?.at(-1);
  if (end && (x.chained || x.blockers?.length === 1)) {
    return `${end.pr ? "PR " : ""}${end.repo}#${end.number}${end.lane && end.lane !== "blocked" ? ` ${end.lane}` : ""}`;
  }
  const ref = x.cardRef ?? x.card;
  const card = ref ? `${ref.repo}#${ref.number}` : "";
  return [x.text, card, x.lane].filter(Boolean).join(" ");
}

function nextRun(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const day = dateTime(d, { weekday: "short", day: "numeric", month: "short" });
  return `${day}, ${clockTime(d)}`;
}

function Since({ at, tone }: { at?: number; tone?: string }) {
  return at ? (
    <span
      className={tone ? `since priority-tasks-since ${tone}` : "since priority-tasks-since"}
      title={clockDateTime(at * 1000)}
    >
      {ago(at * 1000, Date.now(), { bare: true })}
    </span>
  ) : null;
}

export function RowAction({ action, done }: { action: PriorityAction; done: (post: string) => void }) {
  if (action.kind === "login") return <LoginAction login={action.login} />;
  if (action.kind === "go")
    return (
      <span className="act">
        <a
          className="btn priority-tasks-btn icon-btn priority-tasks-icon-btn"
          href={action.href}
          data-tip=""
          data-tip-title={action.label || "Open settings"}
          aria-label={action.label || "Open settings"}
        >
          <Icon name="arrow" />
        </a>
      </span>
    );
  if (action.kind === "post") return <AlertAction action={action} done={() => done(action.post)} />;
  if (action.kind === "debug")
    return (
      <span className="act">
        <DebugFix debug={action.debug} label={action.label} compact />
      </span>
    );
  return (
    <span className="act">
      <button
        className="btn priority-tasks-btn icon-btn priority-tasks-icon-btn"
        type="button"
        data-tip=""
        data-tip-title="Acknowledge"
        aria-label="Acknowledge"
        onClick={() => withViewTransition(() => setAck(action.key, true))}
      >
        <Icon name="check" />
      </button>
    </span>
  );
}

export interface PriorityTasksPanelProps {
  rows: PriorityRow[];
  acknowledged: AcknowledgedRow[];
  ready: boolean;
  onDone?: (post: string) => void;
}

export function PriorityTasksPanel({ rows, acknowledged, ready, onDone = () => {} }: PriorityTasksPanelProps) {
  const hot = rows.some((x) => x.level === "error");
  return (
    <section className="panel" id="attention">
      <PanelHead icon="alert" title="Priority tasks">
        <span className={`count${rows.length && hot ? " hot" : ""}`}>{rows.length}</span>
      </PanelHead>
      <div className="alerts priority-tasks-alerts">
        {!ready ? (
          <div className="alert priority-tasks-alert skel-row">
            <span className="skel w2" />
          </div>
        ) : rows.length ? (
          rows.map((x, i) => {
            const tipCard = chainTip(x);
            return (
              <div
                className={`alert priority-tasks-alert ${x.level}${x.kind ? ` kind-${x.kind}` : ""}${x.href ? " row-go" : ""}`}
                key={x.view}
                style={{ viewTransitionName: x.view }}
                onClick={(e) => {
                  if (x.href && !(e.target as HTMLElement).closest("a,button")) location.hash = x.href;
                }}
              >
                <span className="n">{i + 1}</span>
                {x.group === "stale" ? null : <Icon name="alert" />}
                <span
                  className={
                    x.tip ? "row-copy row-tip" : tipCard ? "row-copy card-tip priority-tasks-card-tip" : "row-copy"
                  }
                  {...(x.tip
                    ? {
                        "data-tip": x.tip.text,
                        "data-tip-title": x.tip.title,
                        "data-tip-facts": JSON.stringify(x.tip.facts),
                        tabIndex: 0,
                      }
                    : tipCard
                      ? { "data-repo": tipCard.repo.split("/").pop(), "data-card": tipCard.number }
                      : {})}
                >
                  <Marquee label={rowLabel(x)} tip={!tipCard && !x.tip}>
                    <PriorityRowText x={x} />
                  </Marquee>
                </span>
                <span className="kind-col priority-tasks-kind-col" aria-hidden="true" />
                {x.aside ? (
                  <span className="aside">
                    <BlurText text={x.aside} />
                  </span>
                ) : null}
                <Since at={x.since} tone={x.tone} />
                {x.action ? <RowAction action={x.action} done={onDone} /> : <span className="act" />}
              </div>
            );
          })
        ) : (
          <div className="empty" style={{ viewTransitionName: TRANSITION_EMPTY }}>
            <Icon name="check" />
            Nothing in priority tasks.
            <a className="plain empty-next" href={jumpHref("dashboard", "waiting-panel")}>
              Waiting on you
            </a>
          </div>
        )}
        {ready && acknowledged.length ? <hr className="acked-rule" /> : null}
        {ready
          ? acknowledged.map((x) => (
              <div className="alert priority-tasks-alert acked" key={x.ack.key} style={{ viewTransitionName: x.view }}>
                <span className="n" />
                <Icon name="check" />
                <span>
                  {x.text}
                  <span className="note priority-tasks-note">
                    Acknowledged{x.ack.next ? `. Waiting for the next run, ${nextRun(x.ack.next)}` : ""}.
                  </span>
                </span>
                <Since at={x.since} />
                <span className="act">
                  <button
                    className="btn priority-tasks-btn"
                    type="button"
                    onClick={() => withViewTransition(() => setAck(x.ack.key, false))}
                  >
                    Undo
                  </button>
                </span>
              </div>
            ))
          : null}
      </div>
    </section>
  );
}

export function PriorityTasks() {
  const { state, board } = useLive();
  const [fixed, setFixed] = useState<{ post: string; at: number } | null>(null);
  const shown = fixed && state && state.at > fixed.at ? null : fixed;
  const acks = useAcks();
  const ackTimes = useAckTimes();
  const waiting = useWaiting();
  const { data: briefs } = useBriefs();
  const { data: proposals } = useApi<ProposalsRead>("/api/proposals");
  const mac = useSide() === "mac";
  const { live: w, acknowledged: done } = priorityRows({
    warnings: state?.warnings || [],
    waiting: waiting?.list ?? null,
    proposals: proposals?.proposals ?? null,
    proposalWork: proposals?.work,
    weekCards: board?.work?.loaded ? board.work.cards : null,
    products: board?.work?.products ?? [],
    inbox: briefs?.inbox || [],
    acks,
    ackTimes,
    dismissed: shown ? { post: shown.post } : null,
    mac,
  });
  return (
    <PriorityTasksPanel
      rows={w}
      acknowledged={done}
      ready={Boolean(state)}
      onDone={(post) => setFixed({ post, at: Date.now() / 1000 })}
    />
  );
}

"use client";

import { type ChangeEvent, useEffect, useState } from "react";
import {
  AREA,
  attachmentUrl,
  type CardEvent,
  type CardValues,
  type CardWrite,
  eventText,
  PRIORITY,
  STATUS,
  type StoreCard,
  type StoreComment,
  TYPE,
} from "@/lib/card-store";
import { READ_INTERVALS } from "@/lib/intervals";
import { moveTime } from "@/lib/journey";
import { shortRepo } from "@/lib/repo-icon";
import { AGENT_STACK_STATUSES } from "@/lib/statuses";
import { useApi } from "./data";
import { JourneyPage } from "./journey";
import { Markdown } from "./markdown";
import { RepoCard } from "./repo-mark";
import { useSide } from "./side";
import { PanelHead } from "./ui";

interface Answer {
  card: StoreCard | null;
  events: CardEvent[];
  comments: StoreComment[];
}

const CAN_EDIT = (mac: boolean) =>
  mac ? STATUS : STATUS.filter((status) => !AGENT_STACK_STATUSES.done.includes(status));

function Edit({ card, onSaved }: { card: StoreCard; onSaved: () => Promise<unknown> }) {
  const mac = useSide() === "mac";
  const statuses = CAN_EDIT(mac);
  const [values, setValues] = useState({
    status: card.status,
    priority: card.priority,
    type: card.type,
    area: card.area,
  });
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const pick = (field: keyof typeof values) => (event: ChangeEvent<HTMLSelectElement>) =>
    setValues((current) => ({ ...current, [field]: event.target.value }));
  const changes: CardValues = {};
  if (values.status !== card.status) changes.status = values.status;
  if (values.priority !== card.priority) changes.priority = values.priority;
  if (values.type !== card.type) changes.type = values.type;
  if (values.area !== card.area) changes.area = values.area;
  const changed = Object.keys(changes).length > 0;

  const save = async () => {
    if (!changed || busy) return;
    setBusy(true);
    setWhy("");
    const write: CardWrite = { repo: card.repo, number: card.number, ...changes };
    try {
      const answer = await fetch("/api/card-store", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(write),
      });
      const said = await answer.json().catch(() => ({}));
      if (answer.ok && said.card) await onSaved();
      else setWhy(typeof said.why === "string" ? said.why : `failed (${answer.status})`);
    } catch (error) {
      setWhy((error as Error).message);
    }
    setBusy(false);
  };

  return (
    <form
      className="fields card-edit"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label>
        Status
        <select value={values.status} onChange={pick("status")}>
          {statuses.map((status) => (
            <option key={status} value={status}>
              {status}
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select value={values.priority} onChange={pick("priority")}>
          {PRIORITY.map((priority) => (
            <option key={priority} value={priority}>
              {priority}
            </option>
          ))}
        </select>
      </label>
      <label>
        Type
        <select value={values.type} onChange={pick("type")}>
          {TYPE.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
      </label>
      <label>
        Area
        <select value={values.area} onChange={pick("area")}>
          {AREA.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </select>
      </label>
      <div className="actions">
        <button className="btn primary" type="submit" disabled={busy || !changed}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
      {why ? (
        <p className="err wide" role="alert">
          {why}
        </p>
      ) : null}
    </form>
  );
}

function CommentForm({ repo, number, onSaved }: { repo: string; number: number; onSaved: () => Promise<unknown> }) {
  const [body, setBody] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const empty = body.trim().length === 0 && !file;

  const send = async () => {
    if (empty || busy) return;
    setBusy(true);
    setWhy("");
    const form = new FormData();
    form.set("repo", repo);
    form.set("n", String(number));
    form.set("body", body);
    if (file) form.set("file", file);
    try {
      const answer = await fetch("/api/card-store", { method: "POST", body: form });
      const said = await answer.json().catch(() => ({}));
      if (answer.ok) {
        setBody("");
        setFile(null);
        await onSaved();
      } else setWhy(typeof said.why === "string" ? said.why : `failed (${answer.status})`);
    } catch (error) {
      setWhy((error as Error).message);
    }
    setBusy(false);
  };

  return (
    <form
      className="fields comment-form"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
    >
      <label className="wide">
        Comment
        <textarea
          value={body}
          onChange={(event) => setBody(event.target.value)}
          placeholder="What happened? Markdown works."
        />
      </label>
      <label className="wide">
        Screenshot
        <input
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
        />
      </label>
      <div className="actions wide">
        <button className="btn primary" type="submit" disabled={busy || empty}>
          {busy ? "Sending…" : "Send"}
        </button>
      </div>
      {why ? (
        <p className="err wide" role="alert">
          {why}
        </p>
      ) : null}
    </form>
  );
}

function Comments({
  repo,
  card,
  comments,
  onSaved,
}: {
  repo: string;
  card: StoreCard;
  comments: StoreComment[];
  onSaved: () => Promise<unknown>;
}) {
  return (
    <section className="panel" id="comments-panel">
      <PanelHead icon="brief" title="Comments">
        <span className="count">{comments.length}</span>
        <span className="sub">with their screenshots</span>
      </PanelHead>
      <div className="card-comments">
        {comments.map((comment) => (
          <article className="card-comment" key={comment.id}>
            <header>
              <span className="who">{comment.who}</span>
              <span className="when store-card-when mono">{moveTime(comment.at)}</span>
            </header>
            {comment.body.trim() ? <Markdown text={comment.body} /> : null}
            {comment.attachments.map((file) => (
              <a
                key={file.id}
                href={attachmentUrl(repo, card.number, file.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  src={attachmentUrl(repo, card.number, file.id)}
                  alt={file.name}
                  loading="lazy"
                  width={640}
                  height={360}
                />
              </a>
            ))}
          </article>
        ))}
        {!comments.length ? <p className="sub card-empty">No comments yet.</p> : null}
      </div>
      <CommentForm repo={repo} number={card.number} onSaved={onSaved} />
    </section>
  );
}

function StoreCardPage({
  repo,
  answer,
  onSaved,
}: {
  repo: string;
  answer: Answer & { card: StoreCard };
  onSaved: () => Promise<unknown>;
}) {
  const { card } = answer;
  const history = [...answer.events].reverse();
  return (
    <div className="page journey-page store-card-page">
      <section className="panel">
        <PanelHead icon="list" title="The card">
          <span className="sub">
            <RepoCard repo={card.repo} number={card.number} /> · {card.title}
          </span>
        </PanelHead>
        <dl className="kv">
          <div>
            <dt>Status</dt>
            <dd>
              <span className="pill">{card.status}</span>
            </dd>
          </div>
          <div>
            <dt>Priority</dt>
            <dd>{card.priority}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{card.type}</dd>
          </div>
          <div>
            <dt>Area</dt>
            <dd>{card.area}</dd>
          </div>
          <div>
            <dt>Blocked by</dt>
            <dd>
              {card.blockedBy?.length || card.proposalBlockers?.length ? (
                <>
                  {card.blockedBy?.map((link, i) => (
                    <span key={`${link.repo}#${link.number}`} title={link.title}>
                      {i ? ", " : null}
                      <RepoCard repo={link.repo} number={link.number} />
                    </span>
                  ))}
                  {card.proposalBlockers?.map((p, i) => (
                    <span key={p.id} title={p.title}>
                      {i || card.blockedBy?.length ? ", " : null}
                      {p.client}'s proposal ({p.status})
                    </span>
                  ))}
                </>
              ) : (
                <span className="sub">nothing</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Not before</dt>
            <dd>
              {card.notBefore ? (
                <>
                  <span className="mono">{card.notBefore.at}</span> to {card.notBefore.status}
                  <span className="sub"> · {card.notBefore.reason}</span>
                </>
              ) : (
                <span className="sub">no date</span>
              )}
            </dd>
          </div>
          <div>
            <dt>Changed</dt>
            <dd className="mono">{moveTime(card.updatedAt)}</dd>
          </div>
        </dl>
        {card.body.trim() ? <Markdown text={card.body} /> : <p className="sub card-empty">No description.</p>}
        {card.attachments.length ? (
          <div className="card-files">
            {card.attachments.map((file) => (
              <a
                key={file.id}
                href={attachmentUrl(repo, card.number, file.id)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <img
                  src={attachmentUrl(repo, card.number, file.id)}
                  alt={file.name}
                  loading="lazy"
                  width={640}
                  height={360}
                />
              </a>
            ))}
          </div>
        ) : null}
      </section>

      <section className="panel" id="edit-panel">
        <PanelHead icon="builder" title="Change the card">
          <span className="sub">a status, a priority, a type or an area</span>
        </PanelHead>
        <Edit
          key={[card.status, card.priority, card.type, card.area ?? "", card.updatedAt].join("|")}
          card={card}
          onSaved={onSaved}
        />
      </section>

      <Comments repo={repo} card={card} comments={answer.comments} onSaved={onSaved} />

      <section className="panel">
        <PanelHead icon="clock" title="History">
          <span className="count">{answer.events.length}</span>
          <span className="sub">newest first, from the store's own record</span>
        </PanelHead>
        <div className="wrap">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>What happened</th>
              </tr>
            </thead>
            <tbody>
              {history.map((event, i) => (
                <tr key={`${event.at}-${i}`} className="card-event">
                  <td className="mono">{moveTime(event.at)}</td>
                  <td className="wide">{eventText(event)}</td>
                </tr>
              ))}
              {!history.length ? (
                <tr>
                  <td colSpan={2} className="sub">
                    Nothing has changed this card yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function CardPage({ repo, number }: { repo: string; number: number }) {
  const { data, error, mutate } = useApi<{ card: StoreCard | null; events: CardEvent[]; comments?: StoreComment[] }>(
    `/api/card-store?repo=${encodeURIComponent(repo)}&n=${number}`,
    READ_INTERVALS.apiDefault,
  );
  useEffect(() => {
    const card = data?.card;
    if (!card || typeof window === "undefined") return;
    const next = `#/card/${shortRepo(card.repo)}/${card.number}`;
    if (window.location.hash === next) return;
    window.history.replaceState(null, "", next);
    window.dispatchEvent(new Event("hashchange"));
  }, [data]);
  if (!data && error)
    return (
      <div className="page journey-page">
        <section className="panel">
          <PanelHead icon="alert" title="The card" />
          <p className="sub journey-now">
            Could not read <RepoCard repo={repo} number={number} />: {(error as Error).message}
          </p>
        </section>
      </div>
    );
  if (!data)
    return (
      <div className="page journey-page">
        <section className="panel">
          <PanelHead icon="list" title="The card" />
          <p className="sub journey-now">Reading the card…</p>
        </section>
      </div>
    );
  if (!data.card) return <JourneyPage repo={repo} number={number} />;
  return (
    <StoreCardPage
      repo={repo}
      answer={{ card: data.card, events: data.events, comments: data.comments ?? [] }}
      onSaved={mutate}
    />
  );
}

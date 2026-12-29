"use client";

import { Fragment, type ReactNode, useEffect, useState } from "react";
import { ago } from "@/lib/format";
import { READ_INTERVALS } from "@/lib/intervals";
import { cardRowId } from "@/lib/jump";
import { byKind, kindClass } from "@/lib/kinds";
import { ageTone, fullRepo, TRIAGE_LANE } from "@/lib/priority";
import { AGENT_STACK_ALL, crewUnread, heldBackList, waitingList } from "@/lib/statuses";
import {
  checkTicket,
  newTicket,
  START_PRIORITY,
  TICKET_LISTS,
  type TicketDraft,
  type TicketTarget,
  ticketRequest,
} from "@/lib/ticket";
import { transitionName, transitionOut } from "@/lib/view-transition";
import { waitingTip } from "@/lib/waiting-tip";
import { useApi, useLive } from "./data";
import { useFixes } from "./fixes";
import { KindFilter, useKindFilter } from "./kind-filter";
import { RepoCard } from "./repo-mark";
import { SetUpNote } from "./setup";
import { useSide } from "./side";
import { Icon, PanelHead, Pill, PriorityPill, SkelRows } from "./ui";

const WAITING_FILTER = "lane";

export interface WaitingRow {
  repo?: string;
  number?: number;
  title?: string;
  url: string;
  lane: string;
  priority?: string | null;
  type?: string | null;
  labels?: string[] | null;
  created?: string | null;
  checking?: boolean;
  kind?: string | null;
  reason?: { text?: string | null; url?: string | null } | null;
}

export function useWaiting() {
  const { board } = useLive();
  const d = board?.tickets;
  if (!d?.loaded) return null;
  const list = waitingList(d.tickets, d.each) as WaitingRow[];
  const p0 = list.filter((t) => t.priority === "P0").length;
  const held = (d.each.includes(TRIAGE_LANE) ? heldBackList(d.tickets) : []) as WaitingRow[];
  return { d, list, p0, held };
}

function WaitingStatus({ t, children }: { t: WaitingRow; children: ReactNode }) {
  const tip = waitingTip(t);
  return (
    <td
      className="waiting-status"
      data-tip={tip.text}
      data-tip-title={tip.title}
      data-tip-facts={tip.facts.length ? JSON.stringify(tip.facts) : undefined}
      tabIndex={0}
    >
      {children}
    </td>
  );
}

function ReleasePill({ t, done }: { t: WaitingRow; done: () => void }) {
  const mac = useSide() === "mac";
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const release = async () => {
    setBusy(true);
    setWhy("");
    try {
      const r = await fetch("/api/release", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ repo: t.repo, number: t.number, from: t.lane }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) done();
      else setWhy(body.why || `failed (${r.status})`);
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <span className="release">
      <Pill cls={t.lane === "ready-for-human" ? "human" : "warning"} dot={false}>
        {t.lane}
        {mac ? (
          <button
            type="button"
            className="release-btn"
            onClick={release}
            disabled={busy}
            title="Ready for agent"
            aria-label={`Move ${t.repo}#${t.number} to ready-for-agent`}
          >
            <Icon name="check" />
          </button>
        ) : null}
      </Pill>
      {why ? <span className="why waiting-why">{why}</span> : null}
    </span>
  );
}

function TriagePill({ t }: { t: WaitingRow }) {
  const mac = useSide() === "mac";
  const card = { repo: fullRepo(t), number: Number(t.number) };
  const { data, mutate } = useFixes();
  const open = data?.fixes?.triage;
  const mine = open?.card?.repo === card.repo && open?.card?.number === card.number;
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [setUp, setSetUp] = useState("");
  const click = async () => {
    setBusy(true);
    setWhy("");
    setSetUp("");
    try {
      const r = await fetch("/api/debug-fix", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ triage: card }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) await mutate();
      else {
        setWhy(body.why || `failed (${r.status})`);
        setSetUp(body.setUp || "");
      }
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  const title = !open
    ? "Interactive triage"
    : mine
      ? `Triaging ${card.repo}#${card.number} in tmux pane ${open.pane}`
      : "A triage session is open";
  return (
    <span className="release">
      <Pill cls="warning" dot={false}>
        {mine ? "triaging" : t.lane}
        {mac ? (
          <button
            type="button"
            className="release-btn"
            onClick={click}
            disabled={busy || Boolean(open)}
            title={title}
            aria-label={`Triage ${card.repo}#${card.number} in a session`}
          >
            <Icon name="split" />
          </button>
        ) : null}
      </Pill>
      {why ? (
        setUp ? (
          <SetUpNote text={why} id={setUp} what="the agent" />
        ) : (
          <span className="why waiting-why">{why}</span>
        )
      ) : null}
    </span>
  );
}

export function waitingView({
  each,
  rows,
  held,
  gone,
  lane,
}: {
  each: string[];
  rows: WaitingRow[];
  held: WaitingRow[];
  gone: Set<string>;
  lane: string;
}) {
  const list = rows.filter((t) => !gone.has(t.url));
  const lanes = each.filter((l) => list.some((t) => t.lane === l) || (l === TRIAGE_LANE && held.length > 0));
  const current = lane === "held" && held.length ? "held" : lane !== "all" && !lanes.includes(lane) ? "all" : lane;
  return { list, lanes, current };
}

export interface WaitingPanelProps {
  rows: WaitingRow[] | null;
  held?: WaitingRow[];
  each?: string[];
  counts?: [string, number][];
  p0?: number;
  startLane?: string;
}

export function WaitingPanel({
  rows,
  held = [],
  each = [],
  counts = [],
  p0 = 0,
  startLane = "all",
}: WaitingPanelProps) {
  const [lane, setLane] = useState(startLane);
  useEffect(() => {
    const read = () => {
      const [page, query] = location.hash.split("?");
      if (!query) return;
      const params = new URLSearchParams(query);
      const want = params.get(WAITING_FILTER);
      if (!want) return;
      setLane(want);
      params.delete(WAITING_FILTER);
      const rest = params.toString();
      history.replaceState(null, "", rest ? `${page}?${rest}` : page);
    };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const { list, lanes, current } = waitingView({ each, rows: rows || [], held, gone, lane });
  const [kind, setKind] = useKindFilter();
  const inLane = current === "held" ? held : current === "all" ? list : list.filter((t) => t.lane === current);
  const shown = byKind(inLane, kind);
  return (
    <section className="panel" id="waiting-panel">
      <PanelHead icon="layers" title="Waiting on you">
        <span
          className="count hot"
          hidden={!p0}
          title={`${p0} P0 ${p0 === 1 ? "ticket waits" : "tickets wait"} on you`}
        >
          {p0}
        </span>
        <div className="tools">
          <KindFilter cards={inLane} kind={kind} setKind={setKind} />
          <div className="seg" id="waiting-filter">
            {rows ? (
              <>
                <button type="button" aria-pressed={current === "all"} onClick={() => setLane("all")}>
                  All <span className="sub waiting-sub">{list.length}</span>
                </button>
                {lanes.map((l) => (
                  <Fragment key={l}>
                    <button type="button" aria-pressed={current === l} onClick={() => setLane(l)}>
                      {l} <span className="sub waiting-sub">{list.filter((t) => t.lane === l).length}</span>
                    </button>
                    {l === TRIAGE_LANE && held.length ? (
                      <button
                        type="button"
                        className="held"
                        aria-pressed={current === "held"}
                        aria-label={`${held.length} ${held.length === 1 ? "card" : "cards"} the waiting crew has not read`}
                        title="Cards the waiting crew has not read. They wait on the crew, not on you. Choose to list them."
                        onClick={() => setLane("held")}
                      >
                        not read <span className="sub waiting-sub">{held.length}</span>
                      </button>
                    ) : null}
                  </Fragment>
                ))}
              </>
            ) : null}
          </div>
        </div>
      </PanelHead>
      <div className="wrap waiting-wrap scroll waiting-scroll">
        <table>
          <thead>
            <tr>
              <th>Status</th>
              <th>Ticket</th>
              <th>Type</th>
              <th>Priority</th>
              <th className="num">Opened</th>
            </tr>
          </thead>
          <tbody id="waiting">
            {!rows ? (
              <SkelRows n={4} cols={5} />
            ) : shown.length || (current === "all" && counts.length) ? (
              <>
                {shown.map((t) => (
                  <tr
                    key={t.url}
                    id={cardRowId(fullRepo(t), t.number ?? 0)}
                    className={kindClass(t.kind)}
                    style={{ viewTransitionName: transitionName("wait", fullRepo(t), t.number ?? 0) }}
                  >
                    <WaitingStatus t={t}>
                      {current === "held" ? (
                        <Pill cls="warning" dot={false}>
                          waiting on the crew
                        </Pill>
                      ) : t.lane === TRIAGE_LANE ? (
                        <TriagePill t={t} />
                      ) : (
                        <ReleasePill t={t} done={() => transitionOut(() => setGone((g) => new Set(g).add(t.url)))} />
                      )}
                    </WaitingStatus>
                    <td>
                      <RepoCard repo={fullRepo(t)} number={t.number} />
                    </td>
                    <td>{t.type || "—"}</td>
                    <td>
                      <PriorityPill priority={t.priority} />
                    </td>
                    <td className={`num ${ageTone(t.created)}`.trim()}>{ago(t.created)}</td>
                  </tr>
                ))}
                {current === "all" &&
                  !kind &&
                  counts.map(([l, n]) => (
                    <tr key={l}>
                      <td>
                        <Pill cls="ok" dot={false}>
                          {l}
                        </Pill>
                      </td>
                      <td colSpan={4} style={{ color: "var(--muted)" }}>
                        {n} {n === 1 ? "ticket" : "tickets"} wait for a triage session
                      </td>
                    </tr>
                  ))}
              </>
            ) : (
              <tr>
                <td colSpan={5} className="sub waiting-sub">
                  Nothing waits on you.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <NewTicket />
    </section>
  );
}

export function Waiting({ lane: start = "all" }: { lane?: string }) {
  const w = useWaiting();
  const list: WaitingRow[] = w?.list ?? [];
  const held: WaitingRow[] = w?.held ?? [];
  const counts: [string, number][] = w
    ? (w.d.count
        .map(
          (l: string) => [l, w.d.tickets.filter((t: any) => t.lane === l && !crewUnread(t)).length] as [string, number],
        )
        .filter(([, n]: any) => n) as [string, number][])
    : [];
  return (
    <WaitingPanel
      rows={w ? list : null}
      held={held}
      each={w?.d.each ?? []}
      counts={counts}
      p0={w?.p0 ?? 0}
      startLane={start}
    />
  );
}

function NewTicket() {
  const mac = useSide() === "mac";
  const [open, setOpen] = useState(false);
  const [made, setMade] = useState<{ url: string; number: number } | null>(null);
  if (!mac) return null;
  if (!open)
    return (
      <div className="new-ticket">
        {made ? (
          <a className="plain sub waiting-sub" href={made.url} target="_blank" rel="noopener">
            Created #{made.number}
          </a>
        ) : null}
        <button className="btn ghost" type="button" onClick={() => setOpen(true)}>
          New card
        </button>
      </div>
    );
  return (
    <TicketForm
      onCancel={() => setOpen(false)}
      onMade={(m) => {
        setMade(m);
        setOpen(false);
      }}
    />
  );
}

function TicketForm({
  onCancel,
  onMade,
}: {
  onCancel: () => void;
  onMade: (m: { url: string; number: number }) => void;
}) {
  const { data } = useApi<{ repos: string[]; storeRepos: string[] }>("/api/ticket", READ_INTERVALS.ticket);
  const repos = data?.repos || [];
  const stores = data?.storeRepos || [];
  const [f, setF] = useState<TicketDraft>(newTicket());
  const [why, setWhy] = useState("");
  const [half, setHalf] = useState("");
  const [busy, setBusy] = useState(false);
  const target: TicketTarget = stores.includes(f.repo) ? "store" : "github";
  const lists = TICKET_LISTS[target];
  const set =
    (k: keyof TicketDraft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setF((d) => ({ ...d, [k]: e.target.value }));
  const pickRepo = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const repo = e.target.value;
    const kind: TicketTarget = stores.includes(repo) ? "store" : "github";
    setF((d) => ({ ...d, repo, type: "", area: "", priority: START_PRIORITY[kind] }));
  };
  const save = async () => {
    setWhy("");
    setHalf("");
    const check = checkTicket(f, repos, target);
    if (!check.ok) {
      setWhy(check.why);
      return;
    }
    setBusy(true);
    try {
      const r = await fetch("/api/ticket", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: ticketRequest(f),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) onMade({ url: d.url, number: d.number });
      else {
        setWhy(d.why || `failed (${r.status})`);
        setHalf(d.url || "");
      }
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <form
      className="fields waiting-fields new-ticket-form"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <label>
        Repo
        <select required value={f.repo} onChange={pickRepo}>
          <option value="" disabled>
            {data ? "Choose a repo" : "Reading the roster…"}
          </option>
          {repos.map((r) => (
            <option key={r} value={r}>
              {r.split("/").pop()}
            </option>
          ))}
        </select>
      </label>
      <label className="wide">
        Title
        <input
          required
          maxLength={256}
          value={f.title}
          onChange={set("title")}
          placeholder="What the card aims to achieve"
        />
      </label>
      <label className="wide">
        Body
        <textarea rows={3} value={f.body} onChange={set("body")} />
      </label>
      <label>
        Type
        <select required value={f.type} onChange={set("type")}>
          <option value="" disabled>
            Choose a type
          </option>
          {lists.types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select value={f.priority} onChange={set("priority")}>
          {lists.priorities.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      {lists.areas.length ? (
        <label>
          Area
          <select required value={f.area} onChange={set("area")}>
            <option value="" disabled>
              Choose an area
            </option>
            {lists.areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label>
        Status
        <select value={f.status} onChange={set("status")}>
          {AGENT_STACK_ALL.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>
      {why ? (
        <p className="err wide" role="alert">
          {why}
          {half ? (
            <>
              {" "}
              <a className="plain" href={half} target="_blank" rel="noopener">
                Open the card
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      <div className="wide actions">
        <button className="btn ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" type="submit" disabled={busy || !data}>
          {busy ? "Creating…" : "Create card"}
        </button>
      </div>
    </form>
  );
}

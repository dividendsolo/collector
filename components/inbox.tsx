"use client";

import { useState } from "react";
import { mutate } from "swr";
import { agentRows, forOwner, type InboxMessage, inboxRows, inboxTime, isCardRow } from "@/lib/inbox";
import { webUrl } from "@/lib/links";
import { transitionName, transitionOut } from "@/lib/view-transition";
import { useApi } from "./data";
import { Count, Icon, PanelHead, SkelRows } from "./ui";

interface InboxData {
  at: number;
  owner?: string;
  rows: InboxMessage[];
  messages?: InboxMessage[];
  unhandled: number;
  why?: string;
}

export const useInbox = () => useApi<InboxData>("/api/inbox");

export async function postHandled(machine: string, id: string, handled: boolean) {
  const r = await fetch("/api/inbox", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ machine, id, handled }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false as const, why: (d.why as string) || `HTTP ${r.status}` };
  transitionOut(() => {
    mutate("/api/inbox", d, { revalidate: false });
  });
  return { ok: true as const };
}

const Held = ({ m }: { m: InboxMessage }) => {
  if (m.handled)
    return (
      <span className="sub inbox-sub">
        {isCardRow(m) ? "read by" : "handled by"} {m.by}
        {m.note ? `: ${m.note}` : ""}
      </span>
    );
  if (m.lease) return <span className="sub inbox-sub">being handled by {m.lease.agent}</span>;
  return null;
};

export const InboxRow = ({ m, revealed = false }: { m: InboxMessage; revealed?: boolean }) => {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const card = isCardRow(m);
  const toggle = async () => {
    setBusy(true);
    const r = await postHandled(m.machine, m.id, !m.handled);
    setBusy(false);
    if (!r.ok) setWhy(r.why);
  };
  const href = card ? (m.href ?? undefined) : webUrl(m.href);
  return (
    <tr
      className={`row ${m.handled ? "handled" : "unread"}${card ? " card" : ""}${revealed ? " inbox-revealed" : ""}`}
      style={{ viewTransitionName: transitionName("inbox", `${m.machine}/${m.id}`, 0) }}
    >
      <td className="from" title={m.source || m.machine}>
        {m.source || m.machine}
      </td>
      <td className="to" title={m.to}>
        {m.to}
      </td>
      <td className="wide inbox-wide">
        {href ? (
          <a className="plain" href={href}>
            {m.text}
          </a>
        ) : (
          m.text
        )}
        {m.replyTo ? <span className="sub inbox-sub">answers {m.replyTo}</span> : null}
        <Held m={m} />
        {why ? (
          <span className="err" role="alert">
            {" "}
            {why}
          </span>
        ) : null}
      </td>
      <td className="mono inbox-mono">{inboxTime(m.at)}</td>
      <td className="actions inbox-actions">
        {card ? null : (
          <button className="btn inbox-btn ghost" type="button" disabled={busy || m.lease !== null} onClick={toggle}>
            {m.handled ? "Undo" : "Handled"}
          </button>
        )}
      </td>
    </tr>
  );
};

const SectionHead = ({
  label,
  n,
  open,
  onToggle,
}: {
  label: string;
  n: number;
  open: boolean;
  onToggle: () => void;
}) => (
  <tr>
    <td colSpan={5} className="section-head">
      <button type="button" className="archived-toggle" aria-expanded={open} onClick={onToggle}>
        <Icon name="chev" className="i arch-chev" />
        {label}
        <Count n={n} title={`${n} ${label.toLowerCase()}`} />
      </button>
    </td>
  </tr>
);

const HandledSection = ({
  handled,
  open,
  onToggle,
}: {
  handled: InboxMessage[];
  open: boolean;
  onToggle: () => void;
}) => (
  <>
    <SectionHead label="Handled" n={handled.length} open={open} onToggle={onToggle} />
    {open ? handled.map((m) => <InboxRow m={m} revealed key={`${m.machine}/${m.id}`} />) : null}
  </>
);

const AgentSection = ({
  messages,
  open,
  onToggle,
  revealed = false,
}: {
  messages: InboxMessage[];
  open: boolean;
  onToggle: () => void;
  revealed?: boolean;
}) => (
  <>
    <SectionHead label="Agent messages" n={messages.length} open={open} onToggle={onToggle} />
    {open ? messages.map((m) => <InboxRow m={m} revealed={revealed} key={`${m.machine}/${m.id}`} />) : null}
  </>
);

export function InboxPage() {
  const { data } = useApi<InboxData>("/api/inbox");
  const all: InboxMessage[] = [...(data?.rows || []), ...(data?.messages || [])];
  const mine = inboxRows(all.filter((m) => forOwner(m, data?.owner)));
  const unread = mine.filter((m) => !m.handled);
  const handled = mine.filter((m) => m.handled);
  const agents = agentRows(all);
  const [handledOpen, setHandledOpen] = useState(false);
  const [agentsOpen, setAgentsOpen] = useState(true);
  const [agentsTouched, setAgentsTouched] = useState(false);
  return (
    <div className="page">
      <section className="panel briefs-panel inbox-panel">
        <PanelHead icon="inbox">
          <Count n={data?.unhandled ?? 0} title={`${data?.unhandled ?? 0} unhandled`} />
          <span className="sub inbox-sub">unhandled</span>
        </PanelHead>
        {data?.why ? (
          <p className="err wide inbox-wide" role="alert">
            {data.why}
          </p>
        ) : null}
        <div className="wrap">
          <table className="briefs inbox">
            <thead>
              <tr>
                <th className="from">From</th>
                <th className="to">To</th>
                <th>Message</th>
                <th className="when">When</th>
                <th className="actions inbox-actions" />
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <SkelRows n={3} cols={5} />
              ) : unread.length ? (
                unread.map((m) => <InboxRow m={m} key={`${m.machine}/${m.id}`} />)
              ) : (
                <tr style={{ viewTransitionName: "inbox-empty" }}>
                  <td colSpan={5}>
                    <div className="soon">
                      <b>Nothing unhandled.</b>
                      <span>Every message that came through has been handled.</span>
                    </div>
                  </td>
                </tr>
              )}
              {data && agents.length ? (
                <AgentSection
                  messages={agents}
                  open={agentsOpen}
                  revealed={agentsTouched}
                  onToggle={() => {
                    setAgentsTouched(true);
                    setAgentsOpen((was) => !was);
                  }}
                />
              ) : null}
              {data ? (
                <HandledSection handled={handled} open={handledOpen} onToggle={() => setHandledOpen((was) => !was)} />
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useState } from "react";
import { mutate } from "swr";
import {
  ALL_FILTER,
  type Brief,
  type BriefFilter,
  type BriefFilterOption,
  briefAfter,
  briefFilters,
  filterCounts,
  filterInbox,
  keepFilter,
  savedFilter,
  subjectDay,
} from "@/lib/briefs";
import { clockTimeZone, dateTime } from "@/lib/clock";
import { useApi } from "./data";
import { openedNote } from "./fixes";
import { useSide } from "./side";
import { Count, Icon, PanelHead, SkelRows } from "./ui";
import { WhatChanged } from "./what-changed";

interface BriefsData {
  at: number;
  inbox: Brief[];
  archived: Brief[];
  filters?: BriefFilterOption[];
  why?: string;
}

interface BriefData {
  brief?: Brief & { body: string; done?: number[]; truncated?: boolean };
  why?: string;
}

export const useBriefs = () => useApi<BriefsData>("/api/briefs");

export const briefDay = (sent_at: string | null | undefined, timeZone?: string) =>
  sent_at ? dateTime(sent_at, { month: "short", day: "numeric" }, timeZone ?? clockTimeZone()) : "—";
const day = (sent_at: string | null | undefined) => briefDay(sent_at);

export const briefHead = (head: Pick<Brief, "subject" | "sent_at"> | undefined, timeZone?: string) =>
  !head ? "" : (subjectDay(head.subject) ?? (head.sent_at ? `sent ${briefDay(head.sent_at, timeZone)}` : ""));

export async function postBrief(machine: string, file: string, change: { read?: boolean; archived?: boolean }) {
  const r = await fetch("/api/briefs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ machine, file, ...change }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false as const, why: (d.why as string) || `HTTP ${r.status}` };
  mutate("/api/briefs", d, { revalidate: false });
  return { ok: true as const };
}

export async function tickItem(machine: string, file: string, item: number, done: boolean) {
  const r = await fetch("/api/briefs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ machine, file, item, done }),
  });
  const d = await r.json().catch(() => ({}));
  return r.ok
    ? { ok: true as const, done: (d.done as number[]) || [] }
    : { ok: false as const, why: (d.why as string) || `HTTP ${r.status}` };
}

type KeyLike = {
  key: string;
  repeat?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  target?: unknown;
};

export function briefKey(e: KeyLike): "archive" | "inbox" | null {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return null;
  const tag = (e.target as { tagName?: string } | undefined)?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return null;
  if (e.key === "e" || e.key === "E") return "archive";
  if (e.key === "Escape") return "inbox";
  return null;
}

const href = (b: Brief) => `#/briefs/${encodeURIComponent(b.machine)}/${encodeURIComponent(b.file)}`;

export async function archiveBrief(machine: string, file: string, next: Brief | null) {
  const from = location.hash;
  const r = await postBrief(machine, file, { archived: true });
  if (r.ok && location.hash === from) location.hash = next ? href(next) : "#/briefs";
  return r;
}

export function WalkButton({
  walk,
  brief,
  machine,
  file,
}: {
  walk: boolean | undefined;
  brief: string | null;
  machine: string;
  file: string;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  if (!walk) return null;
  const openWalk = async () => {
    setBusy(true);
    setNote("");
    const r = await fetch("/api/walk-brief", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ brief, machine, file }),
    }).catch((e: Error) => ({ ok: false, json: async () => ({ why: e.message }) }) as const);
    const body = (await r.json().catch(() => ({}))) as { why?: string; pane?: string };
    setBusy(false);
    if (r.ok) setNote(openedNote(body.pane) || "Opened in tmux");
    else alert(body.why || "the brief did not open");
  };
  return (
    <>
      {note ? <span className="open-pane">{note}</span> : null}
      <button
        className="btn primary"
        type="button"
        disabled={busy}
        onClick={openWalk}
        title="Go through this brief with your agent"
      >
        {busy ? "Opening…" : "Open"}
      </button>
    </>
  );
}

export const BriefRow = ({ b, archived = false }: { b: Brief; archived?: boolean }) => (
  <tr
    className={`row ${b.read ? "read" : "unread"}${archived ? " brief-archived" : ""}`}
    onClick={(e) => {
      if (!(e.target as HTMLElement).closest("a")) location.hash = href(b);
    }}
  >
    <td className="name">
      <a className="plain" href={href(b)}>
        {b.brief || b.subject || b.file}
      </a>
    </td>
    <td className="wide">{b.subject || b.file}</td>
    <td className="mono">{day(b.sent_at)}</td>
  </tr>
);

export const ArchivedSection = ({
  archived,
  open,
  onToggle,
}: {
  archived: Brief[];
  open: boolean;
  onToggle: () => void;
}) => (
  <>
    <tr>
      <td colSpan={3} className="section-head">
        <button type="button" className="archived-toggle" aria-expanded={open} onClick={onToggle}>
          <Icon name="chev" className="i arch-chev" />
          Archived
          <Count n={archived.length} title={`${archived.length} archived`} />
        </button>
      </td>
    </tr>
    {!archived.length ? (
      <tr>
        <td colSpan={3} className="sub">
          Nothing archived yet.
        </td>
      </tr>
    ) : null}
    {open ? archived.map((b) => <BriefRow b={b} archived key={`${b.machine}/${b.file}`} />) : null}
  </>
);

export function BriefsPage() {
  const { data } = useApi<BriefsData>("/api/briefs");
  const filters = useMemo(() => data?.filters ?? briefFilters(undefined), [data]);
  const [filter, setFilterState] = useState<BriefFilter>(ALL_FILTER);
  useEffect(() => setFilterState(savedFilter(sessionStorage, filters)), [filters]);
  const setFilter = (f: BriefFilter) => {
    setFilterState(f);
    keepFilter(f, sessionStorage);
  };
  const inbox: Brief[] = filterInbox(data?.inbox || [], filter);
  const counts = filterCounts(data?.inbox || [], filters);
  const archived: Brief[] = data?.archived || [];
  const [open, setOpen] = useState(false);
  return (
    <div className="page">
      <section className="panel briefs-panel">
        <PanelHead icon="doc">
          <Count n={inbox.length} title={`${inbox.length} in the inbox`} />
          <span className="sub">in the inbox</span>
          <div className="tools">
            <div className="seg briefs-seg" role="group" aria-label="Show briefs">
              {filters.map((f) => (
                <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                  {f.label}
                  {data ? <span className="seg-n">{counts[f.key]}</span> : null}
                </button>
              ))}
            </div>
          </div>
        </PanelHead>
        {data?.why ? (
          <p className="err wide" role="alert">
            {data.why}
          </p>
        ) : null}
        <div className="wrap">
          <table className="briefs">
            <thead>
              <tr>
                <th>From</th>
                <th>Subject</th>
                <th>Date</th>
              </tr>
            </thead>
            <tbody>
              {!data ? (
                <SkelRows n={3} cols={4} />
              ) : inbox.length ? (
                inbox.map((b) => <BriefRow b={b} key={`${b.machine}/${b.file}`} />)
              ) : (
                <tr>
                  <td colSpan={3}>
                    <div className="soon">
                      <b>No briefs.</b>
                      <span>Nothing has been written for you yet.</span>
                    </div>
                  </td>
                </tr>
              )}
              {data ? (
                <ArchivedSection archived={archived} open={open} onToggle={() => setOpen((was) => !was)} />
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

const SKEL_LINES = ["h", "l", "l", "m", "", "l", "l", "s", "", "m", "l", "l", "m"];
const BriefSkel = () => (
  <div className="brief-skel" role="status" aria-busy="true" aria-label="Loading the brief">
    {SKEL_LINES.map((w, i) =>
      w ? <span className={`skel briefs-skel ${w}`} key={i} /> : <span className="gap" key={i} />,
    )}
  </div>
);

export function BriefPage({ machine, file }: { machine: string; file: string }) {
  const query = `/api/brief?machine=${encodeURIComponent(machine)}&file=${encodeURIComponent(file)}`;
  const { data, error } = useApi<BriefData>(query);
  const list = useBriefs().data;
  const listed = [...(list?.inbox || []), ...(list?.archived || [])].find(
    (b) => b.machine === machine && b.file === file,
  );
  const brief = data?.brief;
  const head = brief || listed;
  const mac = useSide() === "mac";
  const [archived, setArchived] = useState(false);
  const [done, setDone] = useState<number[] | null>(null);
  const shown = done ?? brief?.done ?? [];
  const onTick = async (item: number, on: boolean) => {
    const before = shown;
    setDone(on ? [...before, item] : before.filter((i) => i !== item));
    const r = await tickItem(machine, file, item, on);
    if (r.ok) setDone(r.done);
    else {
      setDone(before);
      alert(r.why);
    }
  };
  useEffect(() => {
    if (!brief || brief.read) return;
    void postBrief(machine, file, { read: true });
  }, [brief, machine, file]);
  const isArchived = archived || Boolean(brief?.archived);
  const archive = async () => {
    const r = await archiveBrief(
      machine,
      file,
      briefAfter(filterInbox(list?.inbox || [], savedFilter(sessionStorage, list?.filters ?? [])), { machine, file }),
    );
    if (r.ok) setArchived(true);
    else alert(r.why);
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = briefKey(e);
      if (k === "inbox") location.hash = "#/briefs";
      else if (k === "archive" && mac && !isArchived) void archive();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="page">
      <section className="panel briefs-panel brief-panel">
        <PanelHead icon="doc" title={head?.brief || "Brief"}>
          <span className="sub">{briefHead(head)}</span>
          <div className="tools">
            <a className="btn ghost back" href="#/briefs" title="Back to the inbox (Esc)">
              <Icon name="back" />
              Inbox
            </a>
            {mac && head ? (
              <WalkButton key={file} walk={head.walk} brief={head.brief} machine={machine} file={file} />
            ) : null}
            {mac ? (
              <button
                className="btn"
                type="button"
                disabled={isArchived}
                onClick={archive}
                title="Archive and open the next brief (E)"
              >
                {isArchived ? "Archived" : "Archive"}
              </button>
            ) : null}
          </div>
        </PanelHead>
        {data?.why || error ? (
          <p className="err wide" role="alert">
            {data?.why || error?.message}
          </p>
        ) : null}
        {brief?.body ? (
          <WhatChanged
            text={brief.body}
            ticks={{ done: shown, onTick }}
            truncated={brief.truncated}
            machine={machine}
            file={file}
          />
        ) : data || error ? null : (
          <BriefSkel />
        )}
      </section>
    </div>
  );
}

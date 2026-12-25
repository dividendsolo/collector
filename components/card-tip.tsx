"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { tipWarm } from "@/lib/flow";
import { shortRepo } from "@/lib/repo-icon";
import { statusPill } from "@/lib/status-colors";
import { holdText } from "@/lib/work";
import { type LiveBoard, useLive } from "./data";
import { RepoMark } from "./repo-mark";
import { Pill } from "./ui";

const TIP = ".card-tip, [data-tip], [data-tip-items], [data-tip-title], [data-tip-groups]";
type Fact = [label: string, value: string, tone?: string];
type Group = { title: string; tone?: string; items: Fact[] };
type Card = {
  title: string;
  text: string;
  url: string;
  status?: string;
  facts?: Fact[];
  items?: Fact[];
  groups?: Group[];
  tone?: string;
} | null;

function pairsOf(json: string | undefined): Fact[] | undefined {
  if (!json) return undefined;
  try {
    const f = JSON.parse(json);
    return Array.isArray(f)
      ? f.filter((x) => Array.isArray(x) && x.length >= 2 && typeof x[2] !== "object")
      : undefined;
  } catch {
    return undefined;
  }
}
function groupsOf(json: string | undefined): Group[] | undefined {
  if (!json) return undefined;
  try {
    const f = JSON.parse(json);
    if (!Array.isArray(f)) return undefined;
    const groups = f.flatMap((g) => {
      if (!g || typeof g !== "object" || typeof g.title !== "string") return [];
      const items = pairsOf(JSON.stringify(g.items ?? [])) ?? [];
      return [{ title: g.title as string, tone: typeof g.tone === "string" ? g.tone : undefined, items }];
    });
    return groups.length ? groups : undefined;
  } catch {
    return undefined;
  }
}
const TIP_CACHE_MS = 60_000;
export const tipFresh = (at: number, now = Date.now()) => now - at < TIP_CACHE_MS;
const cache = new Map<string, { at: number; card: Promise<Card> }>();

const short = (repo: string) => repo.split("/").pop() || repo;

export function cardStatus(board: LiveBoard | null | undefined, repo?: string, number?: number): string | undefined {
  if (!board || !repo || number == null || Number.isNaN(number)) return undefined;
  const name = short(repo);
  if (board.work?.closed?.some((c) => short(c.repo) === name && c.number === number)) return "closed";
  const open = board.work?.cards?.find((c) => short(c.repo) === name && c.number === number);
  if (open) return open.lane;
  return board.tickets?.tickets?.find((t) => short(t.repo) === name && t.number === number)?.lane;
}

export function statusText(
  board: LiveBoard | null | undefined,
  status?: string,
  repo?: string,
  number?: number,
): string | undefined {
  if (status !== "scheduled" || !repo) return status;
  const card = board?.work?.cards?.find((c) => short(c.repo) === short(repo) && c.number === number);
  return card ? `scheduled · ${holdText(card.hold)}` : status;
}

export function TipTitle({
  title,
  repo,
  status,
  label,
}: {
  title: string;
  repo?: string;
  status?: string | null;
  label?: string;
}) {
  if (!repo)
    return (
      <strong className="tip-title">
        <span className="tip-title-text">{title}</span>
      </strong>
    );
  return (
    <strong className="tip-title">
      <span className="tip-repo">
        <RepoMark repo={repo} />
        <span className="tip-repo-name">{shortRepo(repo)}</span>
        {status ? (
          <Pill cls={statusPill(status)} dot={false}>
            {label ?? status}
          </Pill>
        ) : null}
      </span>
      <span className="tip-title-text">{title}</span>
    </strong>
  );
}

export function CardTip() {
  const tip = useRef<HTMLDivElement>(null);
  const live = useLive();
  const [body, setBody] = useState<{
    key: string;
    card?: Card;
    loading: boolean;
    instant: boolean;
    repo?: string;
    number?: number;
  } | null>(null);
  const forKey = useRef<string | null>(null);
  const anchor = useRef<HTMLElement | null>(null);
  const left = useRef(0);

  useLayoutEffect(() => {
    const el = anchor.current;
    const t = tip.current;
    if (!body || !el || !t) return;
    const r = el.getBoundingClientRect();
    t.style.left = "0px";
    const w = t.offsetWidth;
    const h = t.offsetHeight;
    t.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    const above = r.bottom + 6 + h > innerHeight;
    t.dataset.side = above ? "top" : "bottom";
    t.style.top = `${above ? r.top - h - 6 : r.bottom + 6}px`;
  }, [body]);

  useEffect(() => {
    const show = async (el: HTMLElement, keyed = false) => {
      const key =
        el.dataset.tip || el.dataset.tipTitle || el.dataset.tipFacts || el.dataset.tipItems
          ? `tip:${el.dataset.tipTitle}:${el.dataset.tip}:${el.dataset.tipFacts}:${el.dataset.tipItems}:${el.dataset.tipTone}`
          : `${el.dataset.repo}#${el.dataset.card}`;
      if (forKey.current === key) return;
      forKey.current = key;
      anchor.current = el;
      const instant = keyed || tipWarm(performance.now(), left.current);
      if (el.dataset.tip || el.dataset.tipTitle || el.dataset.tipFacts || el.dataset.tipItems || el.dataset.tipGroups) {
        setBody({
          key,
          instant,
          card: {
            title: el.dataset.tipTitle || "",
            text: el.dataset.tip || "",
            url: "",
            facts: pairsOf(el.dataset.tipFacts),
            items: pairsOf(el.dataset.tipItems),
            groups: groupsOf(el.dataset.tipGroups),
            tone: el.dataset.tipTone,
          },
          loading: false,
        });
        return;
      }
      const hit = cache.get(key);
      if (!hit || !tipFresh(hit.at))
        cache.set(key, {
          at: Date.now(),
          card: fetch(
            `/api/card?repo=${encodeURIComponent(el.dataset.repo || "")}&n=${encodeURIComponent(el.dataset.card || "")}`,
          )
            .then((r) => r.json())
            .catch(() => null),
        });
      const repo = el.dataset.repo;
      const number = el.dataset.card ? Number(el.dataset.card) : undefined;
      setBody({ key, loading: true, instant, repo, number });
      const c = await cache.get(key)?.card;
      if (forKey.current !== key) return;
      if (!c) cache.delete(key);
      const ask = el.dataset.tipAsk;
      const card = c && ask ? { ...c, facts: [...(c.facts ?? []), ["Waiting for you", ask] as [string, string]] } : c;
      setBody({ key, card, loading: false, instant, repo: el.dataset.repo, number });
    };
    const hide = () => {
      forKey.current = null;
      anchor.current = null;
      left.current = performance.now();
      setBody(null);
    };
    const over = (e: Event) => {
      const el = (e.target as HTMLElement).closest?.(TIP) as HTMLElement | null;
      if (el) show(el, e.type === "focusin");
    };
    const out = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest?.(TIP) && !(e.relatedTarget as HTMLElement | null)?.closest?.(TIP)) hide();
    };
    const fout = (e: Event) => {
      if ((e.target as HTMLElement).closest?.(TIP)) hide();
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mouseout", out);
    document.addEventListener("focusin", over);
    document.addEventListener("focusout", fout);
    document.documentElement.addEventListener("mouseleave", hide);
    addEventListener("blur", hide);
    addEventListener("scroll", hide, { passive: true });
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mouseout", out);
      document.removeEventListener("focusin", over);
      document.removeEventListener("focusout", fout);
      document.documentElement.removeEventListener("mouseleave", hide);
      removeEventListener("blur", hide);
      removeEventListener("scroll", hide);
    };
  }, []);

  const status = body?.card ? (cardStatus(live?.board, body.repo, body.number) ?? body.card.status) : undefined;

  return (
    <div
      id="card-tip"
      ref={tip}
      role="tooltip"
      hidden={!body}
      data-instant={body?.instant || undefined}
      className={body?.card?.tone ? `tone-${body.card.tone}` : undefined}
    >
      {body?.loading ? (
        <span>Loading the card…</span>
      ) : body?.card ? (
        <>
          <TipTitle
            title={body.card.title}
            repo={body.repo}
            status={status}
            label={statusText(live?.board, status, body.repo, body.number)}
          />
          {body.card.text ? <span>{body.card.text}</span> : null}
          {body.card.groups?.length
            ? body.card.groups.map((group) => (
                <div key={group.title} className="tip-group" data-tone={group.tone}>
                  <div className="tip-group-title">{group.title}</div>
                  <ol className="tip-items">
                    {group.items.map(([title, detail], i) => (
                      <li key={`${i}-${title}`}>
                        <span className="tip-item-title">{title}</span>
                        {detail ? <span className="tip-item-detail">{detail}</span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              ))
            : null}
          {body.card.items?.length ? (
            <ol className="tip-items">
              {body.card.items.map(([title, detail, tone], i) => (
                <li key={`${i}-${title}`} data-tone={tone || undefined}>
                  <span className="tip-item-title">{title}</span>
                  <span className="tip-item-detail">{detail}</span>
                </li>
              ))}
            </ol>
          ) : null}
          {body.card.facts?.length ? (
            <div className="tip-facts">
              {body.card.facts.map(([label, value], i) => (
                <div key={`${i}-${label}`}>
                  <span className="tip-label">{label}:</span> <span className="tip-value">{value}</span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : body ? (
        <span>Could not read {body.key}.</span>
      ) : null}
    </div>
  );
}

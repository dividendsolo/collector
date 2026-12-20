"use client";

import { useEffect, useState } from "react";
import { type StoreCard, searchRows } from "@/lib/card-store";
import { READ_INTERVALS } from "@/lib/intervals";
import { statusPill } from "@/lib/status-colors";
import { CardRef } from "./card-link";
import { useApi } from "./data";
import { PanelHead, PriorityPill } from "./ui";

const SETTLE_MS = 250;
const LEAST = 2;

const useSettled = (text: string) => {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
};

export function SearchResults({ word, cards, error }: { word: string; cards: StoreCard[]; error?: Error | null }) {
  if (error)
    return (
      <p className="err" role="alert">
        Could not read the card store: {error.message}
      </p>
    );
  if (!cards.length)
    return (
      <p className="sub" id="find-card-none">
        No card matches “{word}”.
      </p>
    );
  return (
    <div className="wrap">
      <table>
        <thead>
          <tr>
            <th>Repo</th>
            <th>Card</th>
            <th>Title</th>
            <th>Status</th>
            <th>Priority</th>
          </tr>
        </thead>
        <tbody>
          {searchRows(cards).map((row) => (
            <tr key={`${row.full}#${row.number}`}>
              <td>{row.repo}</td>
              <td className="mono">
                <CardRef repo={row.full} number={row.number} />
              </td>
              <td className="wide">{row.title}</td>
              <td>
                <span className={`pill ${statusPill(row.status)}`}>{row.status}</span>
              </td>
              <td>
                <PriorityPill priority={row.priority} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FindCard() {
  const [text, setText] = useState("");
  const word = useSettled(text.trim());
  const searching = word.length >= LEAST;
  const { data, error } = useApi<{ cards: StoreCard[] }>(
    searching ? `/api/card-search?q=${encodeURIComponent(word)}` : null,
    READ_INTERVALS.cardSearch,
  );
  return (
    <section className="panel" id="find-card">
      <PanelHead icon="list" title="Find a card">
        <span className="sub">every card's title, description and comments</span>
        <div className="tools">
          <input
            className="search"
            type="search"
            placeholder="Search cards"
            aria-label="Search cards"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            enterKeyHint="search"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
      </PanelHead>
      {searching ? (
        error ? (
          <SearchResults word={word} cards={[]} error={error as Error} />
        ) : data ? (
          <SearchResults word={word} cards={data.cards} />
        ) : (
          <p className="sub">Searching…</p>
        )
      ) : null}
    </section>
  );
}

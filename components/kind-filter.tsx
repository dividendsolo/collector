"use client";

import { useEffect, useState } from "react";
import { kindCounts } from "@/lib/kinds";

const KEY = "collector.kind";
const EVENT = "collector:kind";

export function useKindFilter(): [string | null, (k: string | null) => void] {
  const [kind, setKind] = useState<string | null>(null);
  useEffect(() => {
    const read = () => setKind(localStorage.getItem(KEY));
    read();
    addEventListener(EVENT, read);
    return () => removeEventListener(EVENT, read);
  }, []);
  const set = (k: string | null) => {
    if (k) localStorage.setItem(KEY, k);
    else localStorage.removeItem(KEY);
    dispatchEvent(new Event(EVENT));
  };
  return [kind, set];
}

export function KindFilter({
  cards,
  kind,
  setKind,
}: {
  cards: { kind?: string | null }[];
  kind: string | null;
  setKind: (k: string | null) => void;
}) {
  const counts = kindCounts(cards);
  if (!counts.length) return null;
  return (
    <div className="kinds" role="group" aria-label="Show one kind of card">
      {counts.map((k) => (
        <button
          key={k.key}
          type="button"
          className={`kind-${k.key}`}
          aria-pressed={kind === k.key}
          title={kind === k.key ? "Click to show every kind" : `Show only ${k.name}`}
          onClick={() => setKind(kind === k.key ? null : k.key)}
        >
          <span className="kind-swatch" aria-hidden="true" />
          {k.short} <span className="sub">{k.n}</span>
        </button>
      ))}
    </div>
  );
}

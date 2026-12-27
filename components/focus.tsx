"use client";

import { useState } from "react";
import { clockDateTime } from "@/lib/clock";
import type { Focus } from "@/lib/focus";
import { KINDS } from "@/lib/kinds";
import { repoName } from "@/lib/queue";
import { useApi } from "./data";

interface Roster {
  repos?: string[];
  storeRepos?: string[];
}

export function FocusControl() {
  const { data, mutate } = useApi<Focus>("/api/focus");
  const { data: roster } = useApi<Roster>("/api/ticket");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const kind = data?.kind ?? "";
  const product = data?.product ?? "";
  const products = [
    ...new Set([...(roster?.repos ?? []), ...(roster?.storeRepos ?? [])].map((repo) => repoName(repo))),
  ].sort();
  if (product && !products.includes(product)) products.push(product);
  const hasFocus = Boolean(data?.kind || data?.product);

  const send = async (method: "POST" | "DELETE", body?: { kind: string | null; product: string | null }) => {
    setBusy(true);
    setWhy("");
    try {
      const r = await fetch("/api/focus", {
        method,
        ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      const answer = await r.json().catch(() => ({}));
      if (r.ok) await mutate(answer as Focus, false);
      else setWhy(answer.why || `failed (${r.status})`);
    } catch (e) {
      setWhy((e as Error).message);
    }
    setBusy(false);
  };

  return (
    <section className="focus-bar" aria-label="Focus">
      <span className="focus-title">Focus</span>
      <label>
        Kind
        <select
          aria-label="Focus kind"
          value={kind}
          disabled={busy || !data}
          onChange={(e) => void send("POST", { kind: e.target.value || null, product: data?.product ?? null })}
        >
          <option value="">Any kind</option>
          {KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Product
        <select
          aria-label="Focus product"
          value={product}
          disabled={busy || !data}
          onChange={(e) => void send("POST", { kind: data?.kind ?? null, product: e.target.value || null })}
        >
          <option value="">Any product</option>
          {products.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      {data?.setAt ? (
        <span className="focus-set" title={data.setAt}>
          Set {clockDateTime(data.setAt)}
        </span>
      ) : null}
      {why ? (
        <span className="why" role="alert">
          {why}
        </span>
      ) : null}
      <button
        className="btn focus-btn ghost"
        type="button"
        disabled={busy || !hasFocus}
        onClick={() => void send("DELETE")}
      >
        Clear
      </button>
    </section>
  );
}

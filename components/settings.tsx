"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import type { MoneyAnswer, SettingAnswer, SettingValue } from "@/lib/settings";
import { flash } from "@/lib/toasts";
import { useApi } from "./data";
import { useAskedQuestion } from "./setup";
import { PanelHead, SkelRows } from "./ui";

type Answers = { answers: SettingAnswer[] };

const picked = (value: SettingValue): string[] =>
  Array.isArray(value) ? (value as string[]).filter((one) => typeof one === "string") : [];

type Save = (id: string, value: unknown) => Promise<void>;

export function SettingsPage() {
  const { data, error, mutate } = useApi<Answers>("/api/settings");
  const asked = useAskedQuestion();
  const [saving, setSaving] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(savedTimer.current), []);
  const save: Save = async (id, value) => {
    setSaving(id);
    const question = data?.answers.find((one) => one.id === id)?.question ?? id;
    try {
      const r = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, value }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        flash("error", "Not saved", body.why || `HTTP ${r.status}`);
        return;
      }
      await mutate(body, { revalidate: false });
      flash("good", "Saved", question);
      setSaved(id);
      clearTimeout(savedTimer.current);
      savedTimer.current = setTimeout(() => setSaved((one) => (one === id ? null : one)), 2500);
    } catch (e) {
      flash("error", "Not saved", e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(null);
    }
  };
  return (
    <div className="page settings-page">
      <div className="page-head">
        <p>
          Every answer the install asks, as it stands now. A change saves at once, and the page follows it without a
          reinstall. In a terminal, <code>bun run settings</code> asks the same questions with these answers as the
          defaults.
        </p>
      </div>
      <section className="panel">
        <PanelHead icon="gear" title="Settings" />
        {error ? (
          <p className="err" role="alert">
            {error.message}
          </p>
        ) : null}
        {data ? (
          <div className="settings-list">
            {data.answers.map((answer) => (
              <Row
                key={answer.id}
                answer={answer}
                save={save}
                busy={saving === answer.id}
                saved={saved === answer.id}
                asked={asked === answer.id}
              />
            ))}
          </div>
        ) : (
          <SkelRows n={6} cols={2} />
        )}
      </section>
    </div>
  );
}

function Row({
  answer,
  save,
  busy,
  saved,
  asked,
}: {
  answer: SettingAnswer;
  save: Save;
  busy: boolean;
  saved: boolean;
  asked: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asked) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.current?.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "center" });
  }, [asked]);
  return (
    <div className="settings-row" ref={row} data-hit={asked ? "true" : undefined}>
      <div className="settings-row-head">
        <div className="settings-question-line">
          <span className="settings-question">{answer.question}</span>
          {busy ? <span className="settings-saved">Saving…</span> : null}
          {saved ? (
            <span className="settings-saved" role="status">
              Saved
            </span>
          ) : null}
        </div>
        <span className="settings-shows">{answer.shows}</span>
      </div>
      <Control answer={answer} save={save} busy={busy} />
    </div>
  );
}

function Control({ answer, save, busy }: { answer: SettingAnswer; save: Save; busy: boolean }) {
  switch (answer.kind) {
    case "tick": {
      const on = answer.value === true;
      return (
        <div className="settings-control">
          <button
            type="button"
            className="settings-tick"
            aria-pressed={on}
            aria-label={answer.question}
            disabled={busy}
            onClick={() => save(answer.id, !on)}
          >
            <span className="dot settings-dot" />
            {on ? "On" : "Off"}
          </button>
        </div>
      );
    }
    case "pick":
      return (
        <div className="settings-control">
          <select
            className="settings-select"
            aria-label={answer.question}
            value={typeof answer.value === "string" ? answer.value : ""}
            disabled={busy}
            onChange={(e) => save(answer.id, e.target.value)}
          >
            {(answer.choices ?? []).map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
      );
    case "ticks":
      return <Ticks answer={answer} save={save} busy={busy} />;
    case "money":
      return <Money answer={answer} save={save} busy={busy} />;
    default:
      return <Field answer={answer} save={save} busy={busy} />;
  }
}

function Ticks({ answer, save, busy }: { answer: SettingAnswer; save: Save; busy: boolean }) {
  const on = picked(answer.value);
  return (
    <div className="settings-control">
      {(answer.choices ?? []).map((choice) => {
        const ticked = on.includes(choice.value);
        return (
          <button
            key={choice.value}
            type="button"
            className="check-badge"
            data-tone={ticked ? "ok" : undefined}
            aria-pressed={ticked}
            disabled={busy}
            onClick={() => save(answer.id, ticked ? on.filter((one) => one !== choice.value) : [...on, choice.value])}
          >
            {choice.label}
          </button>
        );
      })}
    </div>
  );
}

function Field({ answer, save, busy }: { answer: SettingAnswer; save: Save; busy: boolean }) {
  const already = typeof answer.value === "string" ? answer.value : picked(answer.value).join("\n");
  const [draft, setDraft] = useState(answer.kind === "secret" ? "" : already);
  const many = answer.kind === "lines";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save(answer.id, many ? draft.split("\n").map((one) => one.trim()) : draft.trim());
  };
  return (
    <form className="settings-field" onSubmit={submit}>
      {many ? (
        <textarea
          aria-label={answer.question}
          rows={Math.min(8, Math.max(2, draft.split("\n").length))}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      ) : (
        <input
          aria-label={answer.question}
          type={answer.kind === "secret" ? "password" : "text"}
          autoComplete="off"
          placeholder={answer.kind === "secret" && answer.value ? "••••••••" : ""}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
      )}
      <button className="btn" type="submit" disabled={busy}>
        Save
      </button>
      {answer.kind === "secret" && answer.value ? (
        <button className="btn ghost" type="button" disabled={busy} onClick={() => save(answer.id, false)}>
          Remove
        </button>
      ) : null}
    </form>
  );
}

function Money({ answer, save, busy }: { answer: SettingAnswer; save: Save; busy: boolean }) {
  const rows = Array.isArray(answer.value) ? (answer.value as MoneyAnswer[]) : [];
  const [adding, setAdding] = useState("");
  const repos = answer.choices ?? [];
  return (
    <div className="settings-money">
      {rows.map((row) => (
        <div className="settings-money-row" key={`${row.repo}-${row.provider}`}>
          <span className="mono settings-mono">{row.repo}</span>
          <select
            className="settings-select"
            aria-label={`${row.repo} takes payments through`}
            value={row.provider}
            disabled={busy}
            onChange={(e) =>
              save(
                answer.id,
                rows.map((one) => (one.repo === row.repo ? { ...one, provider: e.target.value } : one)),
              )
            }
          >
            <option value="stripe">Stripe</option>
            <option value="polar">Polar</option>
          </select>
          <span className="mono settings-mono sub">{row.key}</span>
          <button
            className="btn ghost"
            type="button"
            disabled={busy}
            onClick={() =>
              save(
                answer.id,
                rows.filter((one) => one.repo !== row.repo),
              )
            }
          >
            Remove
          </button>
        </div>
      ))}
      <div className="settings-money-row">
        <select
          className="settings-select"
          aria-label="Add a product that takes payments"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
        >
          <option value="">Add a product…</option>
          {repos
            .filter((repo) => !rows.some((row) => row.repo === repo.value))
            .map((repo) => (
              <option key={repo.value} value={repo.value}>
                {repo.label}
              </option>
            ))}
        </select>
        <button
          className="btn"
          type="button"
          disabled={!adding || busy}
          onClick={async () => {
            await save(answer.id, [...rows, { repo: adding, provider: "stripe" }]);
            setAdding("");
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import { BUDGET_LABELS, BUDGET_RANGES, DECIDER_LABELS, DECIDERS, WORK_KINDS, WORK_LABELS } from "@/lib/proposal-checks";
import { LETTER_MAX } from "@/lib/proposal-letter";
import { PROPOSAL_STATUSES, type Proposal, type ProposalStatus } from "@/lib/proposals";
import { PanelHead } from "./ui";

export const STATUS_PILL: Record<ProposalStatus, [string, string]> = {
  draft: ["", "Draft"],
  waiting: ["warning", "Waiting"],
  pending: ["warning", "Pending"],
  approved: ["ok", "Approved"],
  rejected: ["failed", "Rejected"],
  signed: ["signed", "Signed"],
};

export interface Draft {
  id?: string;
  client: string;
  email: string;
  title: string;
  amount: string;
  currency: string;
  status: ProposalStatus;
  sent_at: string;
  decided_at: string;
  inquiry_at: string;
  notes: string;
  what: string;
  budget: string;
  decides: string;
  live_by: string;
  letter: string;
  repo: string;
  live_url: string;
  stage_url: string;
}

export const BLANK: Draft = {
  client: "",
  email: "",
  title: "",
  amount: "",
  currency: "USD",
  status: "draft",
  sent_at: "",
  decided_at: "",
  inquiry_at: "",
  notes: "",
  what: "",
  budget: "",
  decides: "",
  live_by: "",
  letter: "",
  repo: "",
  live_url: "",
  stage_url: "",
};

export const asDraft = (p: Proposal): Draft => ({
  id: p.id,
  client: p.client,
  email: p.email || "",
  title: p.title,
  amount: String(p.amount),
  currency: p.currency,
  status: p.status,
  sent_at: p.sent_at || "",
  decided_at: p.decided_at || "",
  inquiry_at: p.inquiry_at || "",
  notes: p.notes,
  what: p.what || "",
  budget: p.budget || "",
  decides: p.decides || "",
  live_by: p.live_by || "",
  letter: p.letter ?? "",
  repo: p.repo ?? "",
  live_url: p.live_url ?? "",
  stage_url: p.stage_url ?? "",
});

export function ProposalForm({
  draft,
  onSaved,
  onCancel,
}: {
  draft: Draft;
  onSaved: (d: any) => void;
  onCancel: () => void;
}) {
  const [f, setF] = useState<Draft>(draft);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "start" });
  }, []);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const answer = <T extends string>(value: string, allowed: readonly T[]): T | null =>
    allowed.find((a) => a === value) ?? null;
  const save = async () => {
    setSaving(true);
    setError(null);
    const body = {
      client: f.client,
      email: f.email.trim() || null,
      title: f.title,
      amount: f.amount.trim() === "" ? Number.NaN : Number(f.amount),
      currency: f.currency,
      status: f.status,
      sent_at: f.sent_at || null,
      decided_at: f.decided_at || null,
      inquiry_at: f.inquiry_at || null,
      notes: f.notes,
      what: answer(f.what, WORK_KINDS),
      budget: answer(f.budget, BUDGET_RANGES),
      decides: answer(f.decides, DECIDERS),
      live_by: f.live_by || null,
      letter: f.letter.trim() || null,
      repo: f.repo.trim() || null,
      live_url: f.live_url.trim() || null,
      stage_url: f.stage_url.trim() || null,
    };
    try {
      const r = await fetch("/api/proposals", {
        method: draft.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft.id ? { ...body, id: draft.id } : body),
      });
      const d = await r.json();
      if (!r.ok) {
        setError(d.why || `HTTP ${r.status}`);
        return;
      }
      onSaved(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="panel" id="proposal-form" ref={box}>
      <PanelHead icon="brief" title={draft.id ? "Edit proposal" : "Add proposal"} />
      <form
        className="fields"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <label>
          Client
          <input required maxLength={100} value={f.client} onChange={set("client")} />
        </label>
        <label>
          Client email
          <input type="email" maxLength={200} value={f.email} onChange={set("email")} placeholder="ada@example.com" />
        </label>
        <label>
          Title
          <input required maxLength={100} value={f.title} onChange={set("title")} />
        </label>
        <label>
          Amount
          <input required inputMode="decimal" value={f.amount} onChange={set("amount")} placeholder="5000" />
        </label>
        <label>
          Currency
          <input
            required
            maxLength={3}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={f.currency}
            onChange={set("currency")}
          />
        </label>
        <label>
          Status
          <select value={f.status} onChange={set("status")}>
            {PROPOSAL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_PILL[s][1]}
              </option>
            ))}
          </select>
        </label>
        <label>
          What they want
          <select value={f.what} onChange={set("what")}>
            <option value="">Not stated</option>
            {WORK_KINDS.map((k) => (
              <option key={k} value={k}>
                {WORK_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Budget
          <select value={f.budget} onChange={set("budget")}>
            <option value="">Not stated</option>
            {BUDGET_RANGES.map((b) => (
              <option key={b} value={b}>
                {BUDGET_LABELS[b]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Who decides
          <select value={f.decides} onChange={set("decides")}>
            <option value="">Not stated</option>
            {DECIDERS.map((d) => (
              <option key={d} value={d}>
                {DECIDER_LABELS[d]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Live by
          <input type="date" value={f.live_by} onChange={set("live_by")} />
        </label>
        <label>
          Inquiry received
          <input type="date" value={f.inquiry_at} onChange={set("inquiry_at")} />
        </label>
        <label>
          Sent
          <input type="date" value={f.sent_at} onChange={set("sent_at")} />
        </label>
        <label>
          Decided
          <input type="date" value={f.decided_at} onChange={set("decided_at")} />
        </label>
        <label>
          Repo with the cards
          <input
            maxLength={200}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={f.repo}
            onChange={set("repo")}
            placeholder="acme/website"
          />
        </label>
        <label>
          Production site
          <input
            type="url"
            maxLength={500}
            value={f.live_url}
            onChange={set("live_url")}
            placeholder="https://example.com"
          />
        </label>
        <label>
          Stage site
          <input
            type="url"
            maxLength={500}
            value={f.stage_url}
            onChange={set("stage_url")}
            placeholder="https://stage.example.com"
          />
        </label>
        <label className="wide">
          Notes
          <textarea maxLength={20_000} rows={2} value={f.notes} onChange={set("notes")} />
        </label>
        <label className="wide">
          Proposal email
          <textarea
            className="tall"
            maxLength={LETTER_MAX}
            rows={12}
            value={f.letter}
            onChange={set("letter")}
            placeholder="Draft proposal writes it from the fields above."
          />
        </label>
        {error ? (
          <p className="err wide" role="alert">
            {error}
          </p>
        ) : null}
        <div className="wide pages-actions actions">
          <button className="btn ghost" type="button" onClick={onCancel}>
            Cancel
          </button>
          <button className="btn primary" type="submit" disabled={saving}>
            {saving ? "Saving…" : "Save proposal"}
          </button>
        </div>
      </form>
    </section>
  );
}

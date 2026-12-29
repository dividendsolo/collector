"use client";

import { useState } from "react";
import { money } from "@/lib/format";
import { webUrl } from "@/lib/links";
import { CHECK_QUESTIONS, type Check, checkBadge, checkTone } from "@/lib/proposal-checks";
import { type Decision, decisionEdit } from "@/lib/proposal-decision";
import { mailOf, mailtoHref } from "@/lib/proposal-email";
import { letterFor, senderName } from "@/lib/proposal-letter";
import { finished, type ProposalWork, workText } from "@/lib/proposal-work";
import { PROPOSAL_STATUSES, type Proposal, proposalRowId } from "@/lib/proposals";
import type { ProposalsRead } from "@/lib/server/proposals";
import { transitionName, transitionOut } from "@/lib/view-transition";
import { useApi } from "./data";
import { asDraft, BLANK, type Draft, ProposalForm, STATUS_PILL } from "./proposal-form";
import { useSide } from "./side";
import { Count, Icon, Money, PanelHead } from "./ui";

function ProposalWorkRow({ proposal, work }: { proposal: Proposal; work?: ProposalWork }) {
  const sites = [
    ["Production", webUrl(proposal.live_url)],
    ["Stage", webUrl(proposal.stage_url)],
  ].filter((site): site is [string, string] => Boolean(site[1]));
  if (!work && !sites.length) return null;
  return (
    <div className="proposal-card-meta">
      {work ? (
        <span
          className={finished(work) ? "sub pages-sub proposal-work done pages-done" : "sub pages-sub proposal-work"}
          data-tip={"why" in work ? work.why : (proposal.repo ?? "")}
          data-tip-title={"why" in work ? "Cards not read" : "Cards in"}
        >
          {workText(work)}
        </span>
      ) : null}
      {sites.map(([name, url]) => (
        <a
          className="btn"
          href={url}
          key={name}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`${name} site for ${proposal.title}`}
        >
          {name}
        </a>
      ))}
    </div>
  );
}

export function ProposalsPage() {
  const { data, mutate } = useApi<ProposalsRead>("/api/proposals");
  const [form, setForm] = useState<Draft | null>(null);
  const mac = useSide() === "mac";
  const list: Proposal[] = data?.proposals || [];
  const open: { currency: string; total: number }[] = data?.pipeline || [];
  const checksFor = (p: Proposal): Check[] => data?.checks?.[p.id] || [];
  const saved = (d: any) => {
    mutate(d, { revalidate: false });
    setForm(null);
  };
  const remove = async (p: Proposal) => {
    if (!confirm(`Delete "${p.title}" for ${p.client}?`)) return;
    const r = await fetch(`/api/proposals?id=${encodeURIComponent(p.id)}`, { method: "DELETE" });
    const d = await r.json();
    if (r.ok)
      transitionOut(() => {
        mutate(d, { revalidate: false });
      });
    else alert(d.why || `HTTP ${r.status}`);
  };
  const send = (p: Proposal) => {
    const letter = p.letter?.trim() ? p.letter : letterFor(p, senderName());
    const mail = mailOf({ client: p.client, title: p.title, letter });
    window.location.href = mailtoHref(p.email || "", mail);
  };
  const decide = async (p: Proposal, decision: Decision) => {
    const said =
      decision === "rejected"
        ? prompt(`Why was "${p.title}" for ${p.client} rejected? Leave it empty to save no reason.`)
        : "";
    if (said === null) return;
    const r = await fetch("/api/proposals", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: p.id, ...decisionEdit(p, decision, said) }),
    });
    const d = await r.json();
    if (r.ok)
      transitionOut(() => {
        mutate(d, { revalidate: false });
      });
    else alert(d.why || `HTTP ${r.status}`);
  };
  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="brief">
          <Count n={list.length} />
          <span className="sub pages-sub">kept in {data?.kept ?? "proposals.json beside config.json"}</span>
          {mac ? (
            <div className="tools pages-tools">
              <button className="btn" type="button" onClick={() => setForm(BLANK)}>
                Add proposal
              </button>
            </div>
          ) : null}
        </PanelHead>
        {data?.why ? (
          <p className="err wide" role="alert">
            {data.why}
          </p>
        ) : null}
        <div className="spend-total">
          {!data ? null : open.length ? (
            open.map((c) => (
              <span className="value" key={c.currency}>
                <Money>{money(c.total, c.currency)}</Money>
                <small>open pipeline in {c.currency}</small>
              </span>
            ))
          ) : (
            <span className="sub pages-sub">Nothing open with a client yet.</span>
          )}
        </div>
        <div className="wrap pages-wrap proposals">
          <div className="proposal-lanes">
            {PROPOSAL_STATUSES.map((s) => {
              const items = list.filter((p) => p.status === s);
              return (
                <section className="proposal-lane" data-status={s} key={s}>
                  <header className="proposal-lane-head">
                    <h3
                      {...(s === "waiting"
                        ? { "data-tip": "", "data-tip-title": "Waiting for customer response" }
                        : {})}
                    >
                      {STATUS_PILL[s][1]}
                    </h3>
                    <span className="count">{items.length}</span>
                  </header>
                  <div className="proposal-lane-cards">
                    {!data ? (
                      <span className="skel" />
                    ) : (
                      items.map((p) => {
                        const checks = checksFor(p);
                        return (
                          <article
                            className="proposal-card"
                            id={proposalRowId(p.id)}
                            key={p.id}
                            style={{ viewTransitionName: transitionName("proposal", p.id, 0) }}
                          >
                            <div className="proposal-card-head">
                              <div className="proposal-card-name">
                                <span className="proposal-client">{p.client}</span>
                                {p.email ? <span className="sub pages-sub">{p.email}</span> : null}
                              </div>
                              <span className="proposal-card-amount">
                                <Money>{money(p.amount, p.currency)}</Money>
                              </span>
                            </div>
                            <div className="proposal-card-title">{p.title}</div>
                            {checks.length || p.inquiry_at ? (
                              <div className="proposal-card-meta">
                                {checks.length ? (
                                  <span
                                    className="check-badge"
                                    role="img"
                                    data-tone={checkTone(checks)}
                                    data-tip=""
                                    data-tip-title={`The four checks: ${checkBadge(checks)}`}
                                    data-tip-groups={JSON.stringify(
                                      (
                                        [
                                          ["missing", "Missing"],
                                          ["flagged", "Flagged"],
                                          ["passed", "Passed"],
                                        ] as const
                                      )
                                        .map(([state, title]) => ({
                                          title,
                                          tone: state,
                                          items: checks
                                            .filter((c) => c.state === state)
                                            .map((c) => [
                                              c.reason,
                                              state === "missing" ? `Ask: ${CHECK_QUESTIONS[c.name]}` : "",
                                            ]),
                                        }))
                                        .filter((group) => group.items.length),
                                    )}
                                    aria-label={`The four checks on ${p.title}: ${checkBadge(checks)}`}
                                  >
                                    {checkBadge(checks)}
                                  </span>
                                ) : null}
                                {p.inquiry_at ? (
                                  <span
                                    className="sub pages-sub proposal-inquiry"
                                    data-tip={p.inquiry_at}
                                    data-tip-title="Inquiry received"
                                  >
                                    Inquiry received {p.inquiry_at}
                                  </span>
                                ) : null}
                              </div>
                            ) : null}
                            <ProposalWorkRow proposal={p} work={data.work?.[p.id]} />
                            {p.notes ? (
                              <span className="clamp" data-tip={p.notes} data-tip-title="Notes">
                                {p.notes}
                              </span>
                            ) : null}
                            {p.source || mac ? (
                              <div className="proposal-card-foot">
                                {p.source ? (
                                  <a
                                    className="plain sub pages-sub"
                                    href={`/api/proposals/source?path=${encodeURIComponent(p.source)}`}
                                    target="_blank"
                                    rel="noopener"
                                  >
                                    Full email
                                  </a>
                                ) : null}
                                {mac ? (
                                  <div className="actions pages-actions">
                                    {p.status === "draft" ? (
                                      <button
                                        className="btn icon-btn"
                                        type="button"
                                        data-tip=""
                                        data-tip-title={
                                          p.email ? "Send a proposal as email" : "No email address for this client"
                                        }
                                        aria-label={
                                          p.email
                                            ? `Send proposal for ${p.title} to ${p.email}`
                                            : `No email address to send ${p.title} to`
                                        }
                                        aria-disabled={p.email ? undefined : true}
                                        onClick={() => {
                                          if (p.email) send(p);
                                        }}
                                      >
                                        <Icon name="send" />
                                      </button>
                                    ) : null}
                                    {p.status === "pending" ? (
                                      <>
                                        <button
                                          className="btn"
                                          type="button"
                                          aria-label={`Approve ${p.title}`}
                                          onClick={() => decide(p, "approved")}
                                        >
                                          Approve
                                        </button>
                                        <button
                                          className="btn"
                                          type="button"
                                          aria-label={`Reject ${p.title}`}
                                          onClick={() => decide(p, "rejected")}
                                        >
                                          Reject
                                        </button>
                                      </>
                                    ) : null}
                                    <button
                                      className="btn icon-btn"
                                      type="button"
                                      data-tip=""
                                      data-tip-title="Edit"
                                      aria-label={`Edit ${p.title}`}
                                      onClick={() => setForm(asDraft(p))}
                                    >
                                      <Icon name="pencil" />
                                    </button>
                                    <button
                                      className="btn icon-btn"
                                      type="button"
                                      data-tip=""
                                      data-tip-title="Delete"
                                      aria-label={`Delete ${p.title}`}
                                      onClick={() => remove(p)}
                                    >
                                      <Icon name="trash" />
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </article>
                        );
                      })
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </section>
      {mac && form ? (
        <ProposalForm key={form.id ?? "new"} draft={form} onSaved={saved} onCancel={() => setForm(null)} />
      ) : null}
    </div>
  );
}

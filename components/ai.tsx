"use client";

import { Fragment, useState } from "react";
import { resetText } from "@/lib/format";
import { READ_INTERVALS } from "@/lib/intervals";
import { addQuestion, emptyNote, removalQuestion, removalRefusal } from "@/lib/providers";
import type { Ai } from "@/lib/server/ai";
import { transitionName } from "@/lib/view-transition";
import { useApi, useLive } from "./data";
import { useSide } from "./side";
import { BlurText, BlurToggle, Icon, PanelHead, SkelPlans, SkelRows } from "./ui";
import { withViewTransition } from "./view-transition";

const AI_NAMES: Record<string, string> = {
  anthropic: "Anthropic",
  nous: "Nous",
  minimax: "MiniMax",
  "kimi-coding": "Kimi",
  "xai-oauth": "Grok (xAI)",
};
const aiName = (slug: string) => AI_NAMES[slug] || slug;
const AI_ORDER = ["anthropic", "nous", "kimi-coding", "minimax", "xai-oauth"];
const aiRank = (slug: string) => {
  const i = AI_ORDER.indexOf(slug);
  return i < 0 ? AI_ORDER.length - 1 : i;
};
export const byAiOrder = (a: any, b: any) => aiRank(a.provider) - aiRank(b.provider);

export const useAi = () => useApi<Ai>("/api/ai");

const Provider = ({ a }: { a: any }) =>
  a.link ? (
    <a className="plain" href={a.link} target="_blank" rel="noopener">
      {aiName(a.provider)}
    </a>
  ) : (
    aiName(a.provider)
  );

const Left = ({ a }: { a: any }) =>
  a.left ? (
    <span className={`mono${a.low ? " stuck" : ""}${a.left.startsWith("$") ? " money" : ""}`}>{a.left}</span>
  ) : (
    <span className="sub">—</span>
  );

const post = async (body: unknown) => {
  const r = await fetch("/api/ai-providers", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await r.json().catch(() => ({}))) as { ok?: boolean; why?: string; machines?: any[] };
};

const useCatalog = () =>
  useApi<{ providers: any[]; machines: string[]; showable: string[] }>("/api/ai-providers", READ_INTERVALS.aiProviders);

export const written = (d: { machines?: any[] }) => {
  const machines = d.machines || [];
  const n = (key: string) => machines.reduce((t, m) => t + (m[key]?.length || 0), 0);
  const parts = [`${n("changed")} ${n("changed") === 1 ? "profile" : "profiles"} changed`];
  if (n("skipped")) parts.push(`${n("skipped")} skipped`);
  if (n("errors")) parts.push(`${n("errors")} failed`);
  return `${parts.join(", ")}.`;
};

export function RemoveX({ a, open, onToggle }: { a: any; open: boolean; onToggle: () => void }) {
  const mac = useSide() === "mac";
  if (!mac || !a.removal) return null;
  const name = aiName(a.provider);
  return (
    <button
      className="provider-x"
      type="button"
      aria-expanded={open}
      aria-label={`Remove ${name}`}
      title={`Remove ${name} from the profiles' fallbacks`}
      onClick={onToggle}
    >
      <Icon name="x" />
    </button>
  );
}

export function RemoveConfirm({ a, onClose }: { a: any; onClose: () => void }) {
  const { mutate } = useAi();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [told, setTold] = useState("");
  const plan = a.removal;
  const name = aiName(a.provider);
  const refusal = removalRefusal(plan, name);
  const note = refusal || emptyNote(plan);
  const go = async () => {
    setBusy(true);
    setWhy("");
    const d = await post({ action: "remove", provider: a.provider });
    setBusy(false);
    if (d.ok) {
      setTold(`Removed ${name}: ${written(d)}`);
      await mutate();
      return;
    }
    setWhy(d.why || `Could not remove ${name}.`);
  };
  return (
    <div className="provider-confirm">
      <p className="ask">{removalQuestion(plan, name)}</p>
      {note ? <p className="sub">{note}</p> : null}
      {why ? (
        <p className="err" role="alert">
          {why}
        </p>
      ) : null}
      {told ? <p className="sub told">{told}</p> : null}
      <div className="actions ai-actions">
        <button className="btn ai-btn ghost" type="button" onClick={onClose}>
          {told ? "Close" : "Cancel"}
        </button>
        <button className="btn ai-btn danger ai-danger" type="button" disabled={busy || !!refusal} onClick={go}>
          {busy ? "Removing…" : "Remove"}
        </button>
      </div>
    </div>
  );
}

export function HideX({ a }: { a: any }) {
  const { mutate } = useAi();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const name = aiName(a.provider);
  const hide = async () => {
    setBusy(true);
    setWhy("");
    const d = await post({ action: "hide", provider: a.provider });
    setBusy(false);
    if (d.ok) {
      await mutate();
      return;
    }
    setWhy(d.why || `Could not hide ${name}.`);
  };
  return (
    <>
      <button
        className="provider-x"
        type="button"
        disabled={busy}
        aria-label={`Hide ${name}`}
        title={`Hide ${name} from the AI usage panel (changes no Hermes profile)`}
        onClick={hide}
      >
        <Icon name="x" />
      </button>
      {why ? (
        <span className="err" role="alert">
          {why}
        </span>
      ) : null}
    </>
  );
}

export function AddProviderButton({ onClick }: { onClick: () => void }) {
  if (useSide() !== "mac") return null;
  return (
    <button className="btn ai-btn ghost" type="button" onClick={onClick}>
      Add provider
    </button>
  );
}

export function AddProviderForm({ onClose }: { onClose: () => void }) {
  const { mutate } = useAi();
  const { data, mutate: mutateCatalog } = useCatalog();
  const options: string[] = data?.showable || [];
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [told, setTold] = useState("");
  const go = async () => {
    setBusy(true);
    setWhy("");
    const d = await post({ action: "show", provider: pick });
    setBusy(false);
    if (d.ok) {
      setTold(`Showing ${aiName(pick)}: its spend row is on the panel.`);
      await mutate();
      await mutateCatalog();
      return;
    }
    setWhy(d.why || `Could not show ${aiName(pick)}.`);
  };
  return (
    <form
      className="fields ai-fields provider-show"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <label>
        Provider
        <select
          required
          value={pick}
          disabled={!options.length}
          onChange={(e) => {
            setPick(e.target.value);
            setTold("");
          }}
        >
          <option value="" disabled>
            {!data
              ? "Reading the list…"
              : options.length
                ? "Choose a provider"
                : "Every readable provider is already shown"}
          </option>
          {options.map((slug) => (
            <option key={slug} value={slug}>
              {aiName(slug)}
            </option>
          ))}
        </select>
      </label>
      <p className="sub wide">Adds a spend row to this panel. It changes no Hermes profile.</p>
      {why ? (
        <p className="err wide" role="alert">
          {why}
        </p>
      ) : null}
      {told ? <p className="sub wide told">{told}</p> : null}
      <div className="wide actions ai-actions">
        <button className="btn ai-btn ghost" type="button" onClick={onClose}>
          Close
        </button>
        <button className="btn ai-btn primary" type="submit" disabled={busy || !pick}>
          {busy ? "Adding…" : "Add provider"}
        </button>
      </div>
    </form>
  );
}

export function AddFallbackButton({ onClick }: { onClick: () => void }) {
  if (useSide() !== "mac") return null;
  return (
    <button className="btn ai-btn ghost" type="button" onClick={onClick}>
      Add fallback
    </button>
  );
}

export function AddFallbackForm({ onClose }: { onClose: () => void }) {
  const { mutate } = useAi();
  const { data } = useCatalog();
  const list: any[] = data?.providers || [];
  const machines: string[] = data?.machines || [];
  const none = !!data && !machines.length;
  const [pick, setPick] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [told, setTold] = useState("");
  const models: string[] = list.find((p) => p.provider === pick)?.models || [];
  const go = async () => {
    setBusy(true);
    setWhy("");
    const d = await post({ action: "add", provider: pick, model });
    setBusy(false);
    if (d.ok) {
      setTold(`Added ${pick} / ${model}: ${written(d)}`);
      await mutate();
      return;
    }
    setWhy(d.why || `Could not add ${pick}.`);
  };
  return (
    <form
      className="fields ai-fields provider-fallback"
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
    >
      <label>
        Provider
        <select
          required
          value={pick}
          onChange={(e) => {
            setPick(e.target.value);
            setModel("");
            setTold("");
          }}
        >
          <option value="" disabled>
            {data ? "Choose a provider" : "Reading the list…"}
          </option>
          {list.map((p) => (
            <option key={p.provider} value={p.provider}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Model
        <select required value={model} onChange={(e) => setModel(e.target.value)} disabled={!models.length}>
          <option value="" disabled>
            {pick ? "Choose a model" : "Choose a provider first"}
          </option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      {none ? (
        <p className="sub wide">No Hermes profiles to add a fallback to.</p>
      ) : data ? (
        <p className="sub wide">{addQuestion(pick, model, machines)}</p>
      ) : null}
      {why ? (
        <p className="err wide" role="alert">
          {why}
        </p>
      ) : null}
      {told ? <p className="sub wide told">{told}</p> : null}
      <div className="wide actions ai-actions">
        <button className="btn ai-btn ghost" type="button" onClick={onClose}>
          Close
        </button>
        <button className="btn ai-btn primary" type="submit" disabled={busy || !pick || !model || none}>
          {busy ? "Adding…" : "Add fallback"}
        </button>
      </div>
    </form>
  );
}

export function AiPlan({ a }: { a: any }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="plan">
      <div className="plan-head">
        <span className="name ai-name">
          <Provider a={a} />
        </span>
        <span className="sub">
          {a.plan || ""}
          {a.plan ? " · " : ""}
          {a.profiles} {a.profiles === 1 ? "profile" : "profiles"}
        </span>
        {a.shownOnly ? <HideX a={a} /> : <RemoveX a={a} open={open} onToggle={() => setOpen((v) => !v)} />}
      </div>
      {a.windows?.length || (a.kind === "usage" && !a.note) ? (
        <>
          <div className={`stats ai-stats${a.provider === "nous" ? " four" : ""}`}>
            {(a.windows || []).map((w: any) => (
              <div className="stat ai-stat" key={w.label}>
                <span className="label">
                  <BlurText text={w.label} />
                </span>
                <span className="value">
                  {w.used}%{" "}
                  <small>
                    used{w.resets ? ` · resets ${resetText(w.resets)}` : ""}
                    {w.left ? (
                      <>
                        {" · "}
                        <BlurText text={w.left} />
                      </>
                    ) : null}
                  </small>
                </span>
                <div className={`bar ai-bar ${a.provider}`}>
                  <span style={{ width: `${Math.min(100, w.used)}%` }} />
                </div>
              </div>
            ))}
            {a.kind === "usage" && !a.windows?.length ? (
              <div className="stat ai-stat">
                <span className="label">Balance</span>
                <span className="value">
                  <Left a={a} />
                </span>
                {a.detail ? (
                  <span className="sub">
                    <BlurText text={a.detail} />
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          {a.kind === "usage" && a.windows?.length && a.detail ? (
            <div className="note sub">
              <BlurText text={a.detail} />
            </div>
          ) : null}
        </>
      ) : (
        <div className="note sub">
          <BlurText text={a.note || a.detail || ""} />
        </div>
      )}
      {open ? <RemoveConfirm a={a} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

export function AiPanels() {
  const { data } = useAi();
  const rows: any[] = data?.providers || [];
  const plans = rows.filter((a) => a.kind !== "usage");
  const usage = rows.filter((a) => a.kind === "usage");
  const [adding, setAdding] = useState<"" | "provider" | "fallback">("");
  const [confirming, setConfirming] = useState("");
  return (
    <>
      <div className="pair">
        <section className="panel">
          <PanelHead icon="gauge" title="AI plans">
            <span className="count">{plans.length}</span>
            <span className="sub">subscriptions with usage limits</span>
          </PanelHead>
          <div className="plans">
            {!data ? (
              <SkelPlans />
            ) : plans.length ? (
              plans.map((a) => <AiPlan a={a} key={a.provider} />)
            ) : (
              <div className="note sub">No plan logins in the Hermes profiles.</div>
            )}
          </div>
        </section>
        <section className="panel ai-usage">
          <PanelHead icon="gauge" title="AI usage">
            <span className="count">{usage.length}</span>
            <span className="sub">pay-as-you-go credits</span>
            <div className="tools ai-tools">
              <AddProviderButton onClick={() => setAdding("provider")} />
              <AddFallbackButton onClick={() => setAdding("fallback")} />
              <BlurToggle />
            </div>
          </PanelHead>
          {adding === "provider" ? <AddProviderForm onClose={() => setAdding("")} /> : null}
          {adding === "fallback" ? <AddFallbackForm onClose={() => setAdding("")} /> : null}
          <div className="wrap">
            <table>
              <thead>
                <tr>
                  <th>Provider</th>
                  <th className="num">Profiles</th>
                  <th className="num">Balance</th>
                  <th>Detail</th>
                  <th aria-label="Fallbacks" />
                </tr>
              </thead>
              <tbody>
                {!data ? (
                  <SkelRows n={1} cols={5} />
                ) : usage.length ? (
                  usage.map((a) => (
                    <Fragment key={a.provider}>
                      <tr>
                        <td>
                          <Provider a={a} />
                        </td>
                        <td className="num mono">{a.profiles}</td>
                        <td className="num">
                          <Left a={a} />
                        </td>
                        <td className="wide sub">
                          <BlurText text={a.detail || a.note || ""} />
                        </td>
                        <td className="actions ai-actions">
                          {a.shownOnly ? (
                            <HideX a={a} />
                          ) : (
                            <RemoveX
                              a={a}
                              open={confirming === a.provider}
                              onToggle={() => setConfirming((c) => (c === a.provider ? "" : a.provider))}
                            />
                          )}
                        </td>
                      </tr>
                      {confirming === a.provider ? (
                        <tr className="confirm-row">
                          <td colSpan={5}>
                            <RemoveConfirm a={a} onClose={() => setConfirming("")} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="sub">
                      No pay-as-you-go providers in the Hermes profiles.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <FallbackChains />
    </>
  );
}

const moved = (order: string[], from: number, to: number): string[] => {
  if (from === to || to < 0 || to >= order.length) return order;
  const next = order.slice();
  const [at] = next.splice(from, 1);
  next.splice(to, 0, at);
  return next;
};

function FallbackChain({ machine, profile }: { machine: string; profile: any }) {
  const { mutate } = useAi();
  const live = useLive();
  const chain: string[] = profile.fallbacks || [];
  const [order, setOrder] = useState<string[] | null>(null);
  const [over, setOver] = useState(-1);
  const [from, setFrom] = useState(-1);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const save = async (next: string[]) => {
    if (next.join("\n") === chain.join("\n")) return;
    setBusy(true);
    setWhy("");
    const d = await post({ action: "order", machine, profile: profile.name, order: next });
    if (!d.ok) {
      setBusy(false);
      setOrder(null);
      setWhy(d.why || `Could not reorder ${profile.name}.`);
      return;
    }
    const refusedRows = (d.machines || []).flatMap((m: any) => [...(m.errors || []), ...(m.skipped || [])]);
    if (refusedRows.length) {
      setBusy(false);
      setOrder(null);
      setWhy(refusedRows.map((r: any) => r.why).join("; "));
      return;
    }
    await live?.tick();
    await mutate();
    setOrder(null);
    setBusy(false);
  };
  const shown = order ?? chain;
  return (
    <div className="fallback-chain">
      <div className="sub chain-name">{profile.name}</div>
      <ul aria-label={`${profile.name} fallback chain`}>
        {shown.map((slug, i) => (
          <li
            key={`${slug}-${i}`}
            className={`fallback-item${over === i ? " drag-over" : ""}${from === i ? " dragging" : ""}`}
            tabIndex={0}
            draggable={!busy}
            aria-label={`${aiName(slug)}, position ${i + 1} of ${shown.length}. Drag or use the arrow keys to reorder.`}
            style={{ viewTransitionName: transitionName("fallback", `${machine}-${profile.name}-${slug}`, 0) }}
            onDragStart={(e) => {
              setFrom(i);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", String(i));
            }}
            onDragEnd={() => {
              setFrom(-1);
              setOver(-1);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== i) setOver(i);
            }}
            onDrop={(e) => {
              e.preventDefault();
              const raw = e.dataTransfer.getData("text/plain");
              const start = from >= 0 ? from : Number(raw);
              setFrom(-1);
              setOver(-1);
              if (!Number.isInteger(start) || start < 0) return;
              const next = moved(chain, start, i);
              withViewTransition(() => setOrder(next));
              save(next);
            }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
              e.preventDefault();
              const to = i + (e.key === "ArrowDown" ? 1 : -1);
              if (to < 0 || to >= shown.length || busy) return;
              save(moved(chain, i, to));
            }}
          >
            <span className="grip" aria-hidden="true">
              ⋮⋮
            </span>
            <span className="name ai-name">{aiName(slug)}</span>
          </li>
        ))}
      </ul>
      {why ? (
        <p className="err" role="alert">
          {why}
        </p>
      ) : null}
    </div>
  );
}

export function FallbackChains() {
  const mac = useSide() === "mac";
  const live = useLive();
  const machines: any[] = live?.state?.machines || [];
  if (!mac) return null;
  const groups = machines
    .map((m) => ({
      machine: m.name,
      profiles: (m.profiles || []).filter((p: any) => (p.fallbacks || []).length > 0),
    }))
    .filter((m) => m.profiles.length);
  if (!groups.length) return null;
  return (
    <section className="panel fallback-chains">
      <PanelHead icon="gauge" title="Fallback chains">
        <span className="sub">Drag an entry, or focus it and use the arrow keys</span>
      </PanelHead>
      <div className="fallback-groups">
        {groups.map((m) => (
          <div className="fallback-group" key={m.machine}>
            <h3 className="sub machine-name">{m.machine}</h3>
            {m.profiles.map((p: any) => (
              <FallbackChain machine={m.machine} profile={p} key={`${m.machine}/${p.name}`} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

"use client";

import { useLive } from "./data";
import { GraphqlLimit, JogLimits } from "./pages";
import { PanelHead } from "./ui";

export interface LimitsPanelProps {
  state: any | null;
}

export function LimitsPanelView({ state }: LimitsPanelProps) {
  const g = state?.github;
  return (
    <section className="panel">
      <PanelHead icon="activity" title="Jog and GitHub limits">
        <a className="more" href="#/apis">
          All APIs &rarr;
        </a>
      </PanelHead>
      <div className="stats">
        {state ? <JogLimits j={state.jog} /> : <div className="note sub">Reading Jog&hellip;</div>}
        <GraphqlLimit g={g} />
        {g?.error && !g.refusal ? (
          <div className="stat">
            <span className="label">Hourly (board reads)</span>
            <span className="sub">Could not read: {g.error}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export function LimitsPanel() {
  const { state } = useLive();
  return <LimitsPanelView state={state} />;
}

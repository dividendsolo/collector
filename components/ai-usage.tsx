"use client";

import { useState } from "react";
import { clockDateTime } from "@/lib/clock";
import { fetchedText } from "@/lib/format";
import { AddFallbackButton, AddFallbackForm, AddProviderButton, AddProviderForm, AiPlan, byAiOrder, useAi } from "./ai";
import { SetUpNote } from "./setup";
import { BlurToggle, PanelHead, SkelPlans } from "./ui";

export interface AiUsagePanelProps {
  data: any | null | undefined;
}

export function AiUsagePanel({ data }: AiUsagePanelProps) {
  const rows: any[] = data?.providers || [];
  const plans = rows.filter((a) => a.kind !== "usage");
  const usage = rows.filter((a) => a.kind === "usage");
  const [adding, setAdding] = useState<"" | "provider" | "fallback">("");
  return (
    <section className="panel dashboard-panel">
      <PanelHead icon="gauge" title="AI usage">
        <span className="sub fetched" title={data?.at ? clockDateTime(data.at * 1000) : undefined}>
          {fetchedText(data?.at)}
        </span>
        <AddProviderButton onClick={() => setAdding("provider")} />
        <AddFallbackButton onClick={() => setAdding("fallback")} />
        <BlurToggle />
        <a className="more" href="#/subscriptions">
          All providers &rarr;
        </a>
      </PanelHead>
      {adding === "provider" ? <AddProviderForm onClose={() => setAdding("")} /> : null}
      {adding === "fallback" ? <AddFallbackForm onClose={() => setAdding("")} /> : null}
      <div id="ai-dash" className="plans">
        {!data ? (
          <SkelPlans />
        ) : rows.length ? (
          [...plans, ...usage].sort(byAiOrder).map((a) => <AiPlan a={a} key={a.provider} />)
        ) : (
          <div className="note sub">
            <SetUpNote text="No Hermes profiles found." id="ai" what="AI usage" />
          </div>
        )}
      </div>
    </section>
  );
}

export function AiUsage() {
  const { data } = useAi();
  return <AiUsagePanel data={data} />;
}

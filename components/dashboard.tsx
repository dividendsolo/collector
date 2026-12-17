"use client";

import { AiUsage } from "./ai-usage";
import { BriefsPanel } from "./briefs-panel";
import { CrewPanel } from "./crew";
import { LimitsPanel } from "./limits";
import { PriorityTasks } from "./priority-tasks";
import { CurrentWork } from "./running";
import { ServiceHealth } from "./services";
import { useSide } from "./side";
import { Waiting } from "./waiting";
import { WorkPanel } from "./work-panel";

export { DebugFix, openPaneText, useFixes } from "./fixes";
export { LimitsPanel } from "./limits";
export { PriorityRowText, RowAction } from "./priority-tasks";
export { ServiceHealth } from "./services";
export { useWaiting, Waiting } from "./waiting";
export { WorkPanel } from "./work-panel";

export function Dashboard() {
  const phone = useSide() === "phone";
  return (
    <div className="page">
      <div className="pair">
        <PriorityTasks />
        <CrewPanel />
      </div>
      <div className="pair work-pair">
        <CurrentWork />
        <Waiting />
      </div>
      {phone ? <BriefsPanel /> : null}
      <WorkPanel />
      <LimitsPanel />
      <div className="pair fit-first">
        <AiUsage />
        <ServiceHealth />
      </div>
    </div>
  );
}

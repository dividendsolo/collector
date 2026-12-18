import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AgentsPage } from "@/components/agents";
import { LiveProvider } from "@/components/data";
import { CurrentWork } from "@/components/running";

const tableHeaders = (page: ReactElement) =>
  [...renderToStaticMarkup(createElement(LiveProvider, null, page)).matchAll(/<th(?:\s[^>]*)?>([\s\S]*?)<\/th>/g)].map(
    (m) => m[1],
  );

describe("Current work's columns", () => {
  it("reads Status, Card, Waiting for: the agent columns belong to the Crew panel now", () => {
    expect(tableHeaders(createElement(CurrentWork))).toEqual(["Status", "Card", "Waiting for"]);
  });

  it("keeps every full-width row as wide as the three columns", () => {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const src = readFileSync(require("node:path").join(process.cwd(), "components", "running.tsx"), "utf8") as string;
    const current = src.slice(src.indexOf('id="current-work"'));
    expect(current).not.toMatch(/colSpan=\{7\}|cols=\{7\}/);
    expect(current).toMatch(/cols=\{3\}/);
  });
});

describe("the Agents page's columns", () => {
  it("names the same column Status, in the running table and the agents table, as it did before the card", () => {
    expect(tableHeaders(createElement(AgentsPage))).toEqual([
      "Type",
      "Name / profile",
      "Model",
      "Task",
      "Machine",
      "Card",
      "Running for",
      "Status",
      "Profile",
      "Note",
      "Type",
      "Model",
      "Machine",
      "Cron jobs",
    ]);
  });
});

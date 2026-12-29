import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { YoutubePanel } from "@/components/analytics";
import { JogMinutes } from "@/components/limits";
import { ServiceHealthPanel } from "@/components/services";
import { SetUp, SetUpNote } from "@/components/setup";
import { launchAgent } from "@/lib/server/agents";
import { settingsView } from "@/lib/server/settings";
import { answerAsked, setupHref } from "@/lib/setup";

const components = path.join(process.cwd(), "components");

describe("a panel's setup link", () => {
  it("names the Settings row it points at", () => {
    expect(setupHref("projects")).toBe("#/settings?answer=projects");
    expect(setupHref("service-vercel")).toBe("#/settings?answer=service-vercel");
  });

  it("reads the asked row back out of the page's hash", () => {
    expect(answerAsked("#/settings?answer=hermes")).toBe("hermes");
    expect(answerAsked("#/settings")).toBeNull();
    expect(answerAsked("#/cron?job=a")).toBeNull();
  });

  it("holds up on a hash that is not a real escape", () => {
    expect(answerAsked("#/settings?answer=%")).toBe("%");
  });

  it("renders a button that opens that row", () => {
    const html = renderToStaticMarkup(createElement(SetUp, { id: "ai", what: "AI usage" }));
    expect(html).toContain('href="#/settings?answer=ai"');
    expect(html).toContain("Set up AI usage");
  });

  it("points every panel at an answer the Settings page really asks", () => {
    const asked = new Set(settingsView({}, {}).map((answer) => answer.id));
    const links = fs
      .readdirSync(components)
      .filter((name) => name.endsWith(".tsx"))
      .flatMap((name) => {
        const text = fs.readFileSync(path.join(components, name), "utf8");
        return [...text.matchAll(/<SetUp(?:Note)?\s[^>]*?\bid="([\w-]+)"/g)].map((match) => [name, match[1]] as const);
      });
    expect(links.length).toBeGreaterThan(0);
    for (const [name, id] of links) expect(asked, `${name} points at ${id}`).toContain(id);
    const linked = new Set(links.map(([, id]) => id));
    for (const id of [
      "hermes",
      "crew",
      "ai",
      "sites",
      "projects",
      "vendors",
      "money",
      "service-analytics",
      "service-jog",
      "youtube",
    ])
      expect(linked, `a panel offers ${id}`).toContain(id);
  });
});

describe("a panel whose install answer was skipped", () => {
  it("offers the YouTube channel row instead of a config error", () => {
    const read = { weeks: [], error: "youtube.channel is not in config.json", unset: true as const };
    const html = renderToStaticMarkup(createElement(YoutubePanel, { read }));
    expect(html).toContain('href="#/settings?answer=youtube"');
    expect(html).toContain("<span>No channel chosen yet.</span>");
    expect(html).not.toContain("config.json");
  });

  it("offers the Jog token row instead of a missing-token error", () => {
    const html = renderToStaticMarkup(
      createElement(JogMinutes, { j: { error: "JOG_TOKEN is not in .env", unset: true } }),
    );
    expect(html).toContain('href="#/settings?answer=service-jog"');
    expect(html).toContain("<span>No Jog token yet.</span>");
    expect(html).not.toContain("JOG_TOKEN");
  });

  it("still names a real read error on a set-up panel", () => {
    const html = renderToStaticMarkup(createElement(JogMinutes, { j: { error: "timed out" } }));
    expect(html).toContain("Could not read: timed out");
    expect(html).not.toContain("set-up");
  });
});

describe("an empty panel's setup line", () => {
  it("keeps the sentence in its own element, with the button after it", () => {
    const html = renderToStaticMarkup(
      createElement(SetUpNote, { text: "No foreman on any machine.", id: "crew", what: "the crew" }),
    );
    expect(html).toContain(
      '<span>No foreman on any machine.</span> <a class="btn set-up" href="#/settings?answer=crew">Set up the crew</a>',
    );
  });

  it("leaves the empty Services panel's sentence whole for the reader", () => {
    const html = renderToStaticMarkup(createElement(ServiceHealthPanel, { svc: [] }));
    expect(html).toContain(">No services in config.json yet.<");
  });
});

describe("a launch that needs the agent setting", () => {
  it("names the agent Settings row when no agent CLI is installed", async () => {
    const pathEnv = process.env.PATH;
    const isolated = process.env.COLLECTOR_AGENT_SETTING;
    process.env.PATH = "";
    process.env.COLLECTOR_AGENT_SETTING = path.join(os.tmpdir(), "collector-no-agent-setting.json");
    try {
      const r = await launchAgent("prompt", os.tmpdir(), "test");
      expect(r).toMatchObject({ ok: false, setUp: "agent" });
      expect(r.ok ? "" : r.why).toContain("No agent CLI is installed on this Mac");
    } finally {
      process.env.PATH = pathEnv;
      process.env.COLLECTOR_AGENT_SETTING = isolated;
    }
  });

  it("points at an answer the Settings page really asks", () => {
    const asked = new Set(settingsView({}, {}).map((answer) => answer.id));
    expect(asked).toContain("agent");
    expect(setupHref("agent")).toBe("#/settings?answer=agent");
  });
});

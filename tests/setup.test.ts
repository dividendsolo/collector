import fs from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ServiceHealthPanel } from "@/components/services";
import { SetUp, SetUpNote } from "@/components/setup";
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
        return [...text.matchAll(/<SetUp(?:Note)? id="([\w-]+)"/g)].map((match) => [name, match[1]] as const);
      });
    expect(links.length).toBeGreaterThan(0);
    for (const [name, id] of links) expect(asked, `${name} points at ${id}`).toContain(id);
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

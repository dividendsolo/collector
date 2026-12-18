import { describe, expect, it } from "vitest";
import { debugPrompt, leftoverPrompt, mainChecksPrompt, triagePrompt, unblockPrompt } from "@/lib/server/debug-fix";

const machine = { machine: "buildbox", ssh: "user@buildbox", local: false };
const job = { id: "b07ecfc6da04", name: "cve-watch" };
const card = { repo: "example-org/northwind", number: 497 };
const skills = { triage: "triage", waiting: "waiting", diagnosing: "diagnosing-bugs" };

describe("the fix skills read from config (collector#668)", () => {
  it("opens each prompt with its configured /skill:<name> command", () => {
    expect(triagePrompt(card, skills)).toBe("/skill:triage example-org/northwind#497");
    expect(unblockPrompt(card, skills)).toBe("/skill:waiting example-org/northwind#497");
    expect(
      mainChecksPrompt(machine, { repo: "northwind", step: "", sha: "" }, "~/.hermes/foreman", skills).startsWith(
        "/skill:diagnosing-bugs ",
      ),
    ).toBe(true);
    expect(
      leftoverPrompt(machine, { repo: "northwind", card: 497, name: "bun start" }, skills).startsWith(
        "/skill:diagnosing-bugs ",
      ),
    ).toBe(true);
    expect(debugPrompt(machine, job, skills).startsWith("/skill:diagnosing-bugs ")).toBe(true);
  });

  it("writes plain prompts with no /skill: prefix when the fix_skills key is left out", () => {
    expect(triagePrompt(card, {})).toBe("Triage example-org/northwind#497");
    expect(unblockPrompt(card, {})).toBe("Unblock example-org/northwind#497");
    expect(
      mainChecksPrompt(machine, { repo: "northwind", step: "", sha: "" }, "~/.hermes/foreman", {}).startsWith(
        "northwind's main fails",
      ),
    ).toBe(true);
    expect(
      leftoverPrompt(machine, { repo: "northwind", card: 497, name: "bun start" }, {}).startsWith("A process was left"),
    ).toBe(true);
    expect(debugPrompt(machine, job, {}).startsWith('The cron job "cve-watch"')).toBe(true);
  });
});

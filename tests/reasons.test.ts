import { describe, expect, it } from "vitest";
import { cleanError, IN_THE_HOVER, NO_REASON, plainReason, plainTitle, reasonOr, spokenName } from "@/lib/reasons";

describe("the why of an error row, in plain words", () => {
  it.each([
    ["Your included usage for today is used up", "its AI usage ran out"],
    ["gh: API rate limit already exceeded for user ID 1", "it hit a rate limit"],
    ["ssh: connect to host buildbox port 22: Connection refused", "there was no connection"],
    [
      "Post Watch FAILED - the pull: the X API credits ran out (HTTP 402). Top up at https://console.x.com",
      "the X API credits ran out",
    ],
    ["HTTP 401 Unauthorized", "its login was refused"],
    ["No ANTHROPIC_API_KEY in .env", "its key is missing"],
    ["Hermes gateway is not running", "the Hermes gateway is down"],
    ["Script timed out after 300s", "it timed out"],
    ["interrupted", "it was interrupted partway"],
    ["OSError: [Errno 28] No space left on device", "the disk is full"],
    ["2 failed, 3780 passed", "its tests failed"],
    ["HTTP 502", "the server answered with error 502"],
  ])("reads %j", (raw, why) => {
    expect(plainReason(raw)).toBe(why);
  });

  it("keeps a short plain sentence as it is", () => {
    expect(plainReason("11 screenshots show your machine names.")).toBe("11 screenshots show your machine names");
  });

  it("does not call a script's own count of failures a test failure", () => {
    expect(plainReason("12 sent, 3 failed")).not.toBe("its tests failed");
  });

  it("keeps a specific missing reason instead of a vaguer one", () => {
    expect(plainReason("Chromium isn't installed")).toBe("chromium isn't installed");
    expect(plainReason("Chromium isn't installed")).not.toBe("something it needs is missing");
  });

  it("points to the hover for an error it does not know, and says so when there is none", () => {
    expect(reasonOr("KeyError: 'hits'")).toBe(IN_THE_HOVER);
    expect(reasonOr("")).toBe(NO_REASON);
    expect(reasonOr(null)).toBe(NO_REASON);
    expect(reasonOr("last run exit 1")).toBe(NO_REASON);
  });
});

describe("an error in a hover", () => {
  it.each([
    ["python3 /srv/app/x.py --all failed: KeyError", "a command failed: KeyError"],
    ["open '/srv/app/config.json' failed", "open 'config.json' failed"],
    ["GET https://api.example.com/v1/x?key=1 gave 500", "GET api.example.com gave 500"],
    ["main fails `bun run check --all`", "main fails a command"],
  ])("has no command line, address or path: %j", (raw, clean) => {
    expect(cleanError(raw)).toBe(clean);
  });
});

describe("names and titles", () => {
  it("says a job's slug as words and keeps a written name", () => {
    expect(spokenName("link-building")).toBe("Link building");
    expect(spokenName("seo-checklist")).toBe("SEO checklist");
    expect(spokenName("Illyism Watch")).toBe("Illyism Watch");
  });

  it("drops a command and a commit from a card's title", () => {
    expect(plainTitle("beacon: main fails `uvx --with x pytest -q` (3ab4f6bf)")).toBe("beacon: main fails its checks");
    expect(plainTitle("Make `bun run check` faster")).toBe("Make `bun run check` faster");
    expect(plainTitle("Fix the `Retry` button")).toBe("Fix the `Retry` button");
  });
});

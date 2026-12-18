import { describe, expect, it } from "vitest";
import { runningTag } from "@/components/app";

const run = (wait?: boolean) =>
  ({ type: "agent", wait: wait ? { on: "GitHub", why: "rate limit", until: 1 } : undefined }) as never;

describe("the Agents count in the sidebar", () => {
  it("counts every run in grey while none waits", () => {
    const tag = runningTag([run(), run(), run(), run()]);
    expect(tag.text).toBe("4");
    expect(tag.wait).toBe(false);
  });

  it("counts only the waiting runs in amber, so the number matches its colour", () => {
    const tag = runningTag([run(true), run(), run(), run()]);
    expect(tag.text).toBe("1");
    expect(tag.wait).toBe(true);
  });

  it("shows nothing with no run", () => {
    expect(runningTag([]).text).toBe("");
    expect(runningTag(undefined).text).toBe("");
  });
});

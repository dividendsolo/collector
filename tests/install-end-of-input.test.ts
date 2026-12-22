import { describe, expect, it, vi } from "vitest";
import { frameWorld } from "./install-helpers";
import { timingException } from "./timing-exception";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh stops on end of input (collector#27)", () => {
  it("in a terminal with --cards server and input ending before the address: exits non-zero with a no answer message in under 5 s", () => {
    const started = Date.now();
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "server"],
      "\u0004",
      undefined,
      { tty: true },
    );
    const elapsed = Date.now() - started;
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("no answer");
    expect(elapsed).toBeLessThan(5_000);
  });

  it("fails a frameWorld child that never exits at its time limit, with its stdout and stderr in the message", () => {
    const started = Date.now();
    let message = "";
    try {
      frameWorld(["--container", "no", "--start-at-login", "no"], "", undefined, {
        hang: "bun",
        timeout: 1000 * timingException(2, "time limit", "an installer that never exits has to reach the limit"),
      });
    } catch (error) {
      message = (error as Error).message;
    }
    const elapsed = Date.now() - started;
    expect(message).toContain("waiting for an answer");
    expect(message).toContain("stdout:");
    expect(message).toContain("stderr:");
    expect(elapsed).toBeGreaterThanOrEqual(1_900);
    expect(elapsed).toBeLessThan(10_000);
  });
});

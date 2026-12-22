import { describe, expect, it, vi } from "vitest";
import { frameWorld } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about the user's own scheduled jobs (collector#14)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const withJobs = { scheduled: { launchd: 2, cron: 3 } };

  it("says what it found, asks to monitor it, and saves a no", () => {
    const w = frameWorld(answers, "n\n", undefined, withJobs);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 launchd jobs and 3 crontab lines of your own, not Apple's.");
    expect(w.stdout).toContain("Monitor them, and warn you when a run fails? [Y/n]");
    expect(w.cfg().scheduled).toBe("no");
    expect(w.stdout).toContain("[ ] Monitor 2 launchd jobs and 3 crontab lines of your own: no");
  });

  it("names one launchd job and one crontab line in the singular, and a yes is the empty reply", () => {
    const w = frameWorld(answers, "\n", undefined, { scheduled: { launchd: 1, cron: 1 } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 1 launchd job and 1 crontab line of your own, not Apple's.");
    expect(w.cfg().scheduled).toBe("yes");
    expect(w.stdout).toContain("[x] Monitor 1 launchd job and 1 crontab line of your own: yes");
  });

  it("names only the crontab lines when the user's own launchd folder holds none", () => {
    const w = frameWorld(answers, "n\n", undefined, { scheduled: { launchd: 0, cron: 2 } });
    expect(w.stdout).toContain("Collector found 2 crontab lines of your own, not Apple's.");
    expect(w.cfg().scheduled).toBe("no");
  });

  it("with --scheduled: answers it with no prompt", () => {
    const w = frameWorld([...answers, "--scheduled", "no"], "", undefined, withJobs);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.cfg().scheduled).toBe("no");
  });

  it("on a machine with no scheduled job of its own: no question, and no key", () => {
    const w = frameWorld([...answers, "--scheduled", "yes"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("launchd job");
    expect(w.cfg().scheduled).toBeUndefined();
  });

  it("refuses a --scheduled value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--scheduled", "maybe"], "", undefined, withJobs);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--scheduled needs yes or no");
    expect(w.cfg()).toBeNull();
  });
});

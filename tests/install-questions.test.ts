import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { readableProviders } from "@/lib/server/ai";
import { badConfigValues, machinesOf } from "@/lib/server/config";
import { frameWorld, localCards, read } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about the Hermes cron jobs, profiles and crew (collector#13)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const withHermes = { hermes: { jobs: 12, profiles: 6 }, foreman: true };

  it("says what it found, asks to monitor it, and saves both answers", () => {
    const w = frameWorld(answers, "n\nn\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 12 Hermes cron jobs and 6 profiles.");
    expect(w.stdout).toContain("Monitor them, and warn you when a run fails or a job stops running? [Y/n]");
    expect(w.stdout).toContain("Monitor the crew's build and review agents? [Y/n]");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBe("no");
    expect(w.stdout).toContain("[ ] Monitor 12 Hermes cron jobs and 6 profiles: no");
    expect(w.stdout).toContain("[ ] Monitor the crew's build and review agents: no");
  });

  it("answers yes with an empty reply, and the summary ticks both", () => {
    const w = frameWorld(answers, "\n\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().hermes).toBe("yes");
    expect(w.cfg().crew).toBe("yes");
    expect(w.stdout).toContain("[x] Monitor 12 Hermes cron jobs and 6 profiles: yes");
    expect(w.stdout).toContain("[x] Monitor the crew's build and review agents: yes");
  });

  it("with --hermes and --crew: answers both with no prompt", () => {
    const w = frameWorld([...answers, "--hermes", "no", "--crew", "no"], "", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBe("no");
  });

  it("keeps the answers with the other keys of an existing config", () => {
    const w = frameWorld(
      [...answers, "--hermes", "yes", "--crew", "yes"],
      "",
      '{"machines":[{"name":"laptop"}]}\n',
      withHermes,
    );
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({
      machines: [{ name: "laptop" }],
      container: "no",
      start_at_login: "no",
      github: "no",
      hermes: "yes",
      crew: "yes",
      foreman_dir: "~/.hermes/foreman",
      ...localCards,
    });
  });

  it("on a machine with no Hermes: no question, and no key, even with a flag", () => {
    const w = frameWorld([...answers, "--hermes", "yes", "--crew", "yes"]);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Hermes cron job");
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().hermes).toBeUndefined();
    expect(w.cfg().crew).toBeUndefined();
  });

  it("asks about the crew only when a foreman folder exists", () => {
    const w = frameWorld(answers, "n\n", undefined, { hermes: { jobs: 2, profiles: 1 } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 Hermes cron jobs and 1 profile.");
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().hermes).toBe("no");
    expect(w.cfg().crew).toBeUndefined();
  });

  const PYTHON = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
  const crewOf = (home: string, cfg: Record<string, unknown>) => {
    const bin = fs.mkdtempSync(path.join(os.tmpdir(), "collector-collect-bin-"));
    fs.symlinkSync(PYTHON, path.join(bin, "python3"));
    const remote = { foreman_dir: cfg.foreman_dir, hermes: cfg.hermes, crew: cfg.crew };
    const run = spawnSync(PYTHON, [path.join(process.cwd(), "collect.py"), JSON.stringify(remote)], {
      encoding: "utf8",
      env: { PATH: bin, HOME: home, NODE_ENV: "test" },
    });
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
    return JSON.parse(run.stdout).crew;
  };

  it("a crew yes with no foreman_dir in the config: saves ~/.hermes/foreman, and collect.py reads the crew", () => {
    const w = frameWorld(answers, "\n\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().crew).toBe("yes");
    expect(w.cfg().foreman_dir).toBe("~/.hermes/foreman");
    expect(crewOf(w.home, w.cfg())).not.toBeNull();
  });

  it("a crew no: collect.py shows no crew", () => {
    const w = frameWorld(answers, "\nn\n", undefined, withHermes);
    expect(w.code).toBe(0);
    expect(w.cfg().crew).toBe("no");
    expect(crewOf(w.home, w.cfg())).toBeNull();
  });

  it("asks about the foreman_dir the config names, not ~/.hermes/foreman, and keeps it on a yes", () => {
    const w = frameWorld(answers, "\n\n", '{"foreman_dir":"~/elsewhere/foreman"}\n', {
      hermes: { jobs: 2, profiles: 1 },
      foreman: "elsewhere/foreman",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Monitor the crew's build and review agents? [Y/n]");
    expect(w.cfg().crew).toBe("yes");
    expect(w.cfg().foreman_dir).toBe("~/elsewhere/foreman");
    expect(crewOf(w.home, w.cfg())).not.toBeNull();
  });

  it("a foreman_dir the config names that does not exist: no question, and collect.py shows no crew", () => {
    const w = frameWorld(answers, "\n", '{"foreman_dir":"~/elsewhere/foreman"}\n', withHermes);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("the crew's build and review agents");
    expect(w.cfg().crew).toBeUndefined();
    expect(crewOf(w.home, w.cfg())).toBeNull();
  });

  it("refuses a --hermes or --crew value it does not know, with the help, and changes nothing", () => {
    for (const [flag, value] of [
      ["--hermes", "maybe"],
      ["--crew", "maybe"],
    ]) {
      const w = frameWorld(["--container", "no", flag, value], "", undefined, withHermes);
      expect(w.code).not.toBe(0);
      expect(w.out).toContain("Options:");
      expect(w.out).toContain(`${flag} needs yes or no`);
      expect(w.cfg()).toBeNull();
    }
  });
});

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

describe("install.sh asks about the other machines to watch (collector#15)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const SSH_CONFIG =
    "Host dev\n  HostName dev.example.com\n\nHost vps\n  HostName vps.example.com\n\nHost *\n  ServerAliveInterval 30\n";
  const withHosts = { ssh: { config: SSH_CONFIG, answers: ["dev"] } };

  it("lists the hosts in ~/.ssh/config, tests each, and saves only the one that answers", () => {
    const w = frameWorld(answers, "1,2\n", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 2 hosts in ~/.ssh/config:\n  1. dev\n  2. vps\n");
    expect(w.stdout).toContain(
      "Do you have a VPS, a server or another computer you want Collector to watch? Type the numbers or host names to watch, separated by commas, or press Enter for none:",
    );
    expect(w.ssh).toContain("dev python3");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
    expect(w.stdout).toContain("[x] Watch other machines: dev (vps did not answer)");
  });

  it("names one host in the singular, and a typed name answers the question too", () => {
    const w = frameWorld(answers, "solo\n", undefined, {
      ssh: { config: "Host solo\n  HostName solo.example.com\n", answers: ["solo"] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 1 host in ~/.ssh/config:\n  1. solo\n");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "solo", ssh: "solo" }]);
    expect(w.stdout).toContain("[x] Watch other machines: solo");
  });

  it("with --machines: answers it with no prompt, and saves each host that answers", () => {
    const w = frameWorld([...answers, "--machines", "dev,vps"], "", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Do you have a VPS");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
    expect(w.stdout).toContain("[x] Watch other machines: dev (vps did not answer)");
  });

  it("with --machines none: tests no host, and the summary says no", () => {
    const w = frameWorld([...answers, "--machines", "none"], "", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.cfg().machines).toBeUndefined();
    expect(w.ssh).toBe("");
    expect(w.stdout).toContain("[ ] Watch other machines: no");
  });

  it("keeps this machine's name and a remote entry it never offered, and drops an offered host not picked", () => {
    const existing = `${JSON.stringify({
      machines: [{ name: "laptop" }, { name: "VPS", ssh: "div@203.0.113.5" }, { name: "Old vps", ssh: "vps" }],
      watch: [{ machine: "VPS", label: "backup" }],
    })}\n`;
    const w = frameWorld([...answers, "--machines", "dev"], "", existing, withHosts);
    expect(w.cfg().machines).toEqual([
      { name: "laptop" },
      { name: "VPS", ssh: "div@203.0.113.5" },
      { name: "dev", ssh: "dev" },
    ]);
    expect(w.cfg().watch).toEqual([{ machine: "VPS", label: "backup" }]);
  });

  it("keeps a remote entry it never offered when the user presses Enter", () => {
    const existing = `${JSON.stringify({ machines: [{ name: "laptop" }, { name: "VPS", ssh: "div@203.0.113.5" }] })}\n`;
    const w = frameWorld(answers, "\n", existing, { ssh: { config: "Host dev\n", answers: ["dev"] } });
    expect(w.code).toBe(0);
    expect(w.cfg().machines).toEqual([{ name: "laptop" }, { name: "VPS", ssh: "div@203.0.113.5" }]);
  });

  it("unticks the only remote machine saved, and the save takes it out", () => {
    const existing = `${JSON.stringify({ machines: [{ name: "here" }, { name: "vps", ssh: "vps" }] })}\n`;
    const w = frameWorld(answers, "\n", existing, { ssh: { config: "Host vps\n", answers: ["vps"] } });
    expect(w.code).toBe(0);
    expect(w.cfg().machines).toEqual([{ name: "here" }]);
  });

  it("menu item 8 replaces the answer: 1,2 then 8 and 1 saves only dev", () => {
    const w = frameWorld([], "n\nn\n\n1,2\n8\n1\n\n", undefined, {
      ssh: { config: SSH_CONFIG, answers: ["dev", "vps"] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("[x] Watch other machines: dev and vps");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
  });

  it("menu item 8 tests again a host that did not answer the first time", () => {
    const w = frameWorld([], "n\nn\n\n2\n8\n2\n\n", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.ssh.match(/ vps python3/g)).toHaveLength(2);
  });

  it("saves a config Collector keeps, whose machines the dashboard reads", () => {
    const w = frameWorld([...answers, "--machines", "dev"], "", undefined, withHosts);
    expect(badConfigValues(w.cfg())).toEqual([]);
    expect(machinesOf(w.cfg())).toEqual([{ name: "this machine" }, { name: "dev", ssh: "dev" }]);
  });

  it("says a typed line that is not a host name is not one, and tests no host", () => {
    const w = frameWorld(answers, "dev;rm -rf\n", undefined, withHosts);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("dev;rm is not a host name");
    expect(w.cfg().machines).toBeUndefined();
    expect(w.ssh).toBe("");
  });

  it("on a machine with no host in ~/.ssh/config: still asks, and tests and saves a typed host", () => {
    const w = frameWorld(answers, "div@vps.example.com\n", undefined, {
      ssh: { config: "", answers: ["div@vps.example.com"] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found no host in ~/.ssh/config.");
    expect(w.stdout).toContain(
      "Do you have a VPS, a server or another computer you want Collector to watch? Type the hosts to watch (for example div@vps.example.com), separated by commas, or press Enter for none:",
    );
    expect(w.ssh).toContain("div@vps.example.com python3");
    expect(w.cfg().machines).toEqual([
      { name: "this machine" },
      { name: "div@vps.example.com", ssh: "div@vps.example.com" },
    ]);
  });

  it("on a machine with no host in ~/.ssh/config: Enter watches this machine alone", () => {
    const w = frameWorld(answers, "\n", undefined, { ssh: { config: "", answers: [] } });
    expect(w.code).toBe(0);
    expect(w.ssh).toBe("");
    expect(w.cfg().machines).toBeUndefined();
  });

  it("refuses a --machines value it does not know, with the flag named, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--machines", "-oProxyCommand=x"], "", undefined, withHosts);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--machines needs");
    expect(w.cfg()).toBeNull();
    expect(w.ssh).toBe("");
  });
});

describe("install.sh asks about the AI providers it can read (collector#16)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const claudeAndMinimax = { ai: { found: ["anthropic", "minimax"] } };
  const everyProvider = { ai: { found: ["anthropic", "nous", "minimax", "kimi-coding", "xai-oauth"] } };

  it("lists every provider Collector can read, ticks the ones it found, and saves the ticked ones", () => {
    const w = frameWorld(answers, "\n", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Show usage from your AI providers? Collector reads these, and warns you before a limit:",
    );
    expect(w.stdout).toContain(
      "  1. [x] Claude subscription: Collector reads the Claude Code login in the macOS Keychain",
    );
    expect(w.stdout).toContain(
      "  2. [ ] Nous: Collector reads the Nous portal credits with the Hermes login in ~/.hermes",
    );
    expect(w.stdout).toContain(
      "  3. [x] MiniMax: Collector reads the MiniMax coding plan with MINIMAX_API_KEY in ~/.hermes/.env",
    );
    expect(w.stdout).toContain("  4. [ ] Kimi: Collector reads the Kimi coding plan with KIMI_API_KEY");
    expect(w.stdout).toContain("  5. [ ] Grok: Collector reads the Grok login in ~/.hermes/auth.json");
    expect(w.stdout).toContain("Type the numbers to change, or press Enter for the ticked ones:");
    expect(w.cfg().aiProviders).toEqual(["anthropic", "minimax"]);
    expect(w.stdout).toContain("9. [x] Show usage from your AI providers: Claude subscription, MiniMax");
  });

  it("answers with no prompt from --ai-usage, and saves the providers it names", () => {
    const w = frameWorld([...answers, "--ai-usage", "nous,kimi-coding"], "", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Show usage from your AI providers?");
    expect(w.cfg().aiProviders).toEqual(["nous", "kimi-coding"]);
  });

  it("with --ai-usage none: shows none, and the summary says no", () => {
    const w = frameWorld([...answers, "--ai-usage", "none"], "", undefined, everyProvider);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toBeUndefined();
    expect(w.stdout).toContain("[ ] Show usage from your AI providers: no");
  });

  it("a typed number toggles a provider off, and the summary follows", () => {
    const w = frameWorld(answers, "1\n", undefined, claudeAndMinimax);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toEqual(["minimax"]);
    expect(w.stdout).toContain("9. [x] Show usage from your AI providers: MiniMax");
  });

  it("keeps a provider Collector cannot read, and replaces the ones it offers", () => {
    const existing = `${JSON.stringify({ aiProviders: ["openai", "minimax"] })}\n`;
    const w = frameWorld(answers, "\n", existing, everyProvider);
    expect(w.code).toBe(0);
    expect(w.cfg().aiProviders).toEqual(["openai", "minimax"]);
  });

  it("offers exactly the providers Collector has a reader for", () => {
    const w = frameWorld(answers, "\n", undefined, everyProvider);
    expect(w.code).toBe(0);
    expect([...(w.cfg().aiProviders ?? [])].sort()).toEqual([...readableProviders()].sort());
  });

  it("saves a config Collector keeps", () => {
    const w = frameWorld(answers, "\n", undefined, everyProvider);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("refuses a provider Collector cannot read, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--ai-usage", "openai"], "", undefined, everyProvider);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--ai-usage names a provider Collector cannot read: openai");
    expect(w.cfg()).toBeNull();
  });

  it("on a machine with no provider at all: asks, ticks none, and saves no key", () => {
    const w = frameWorld(answers, "\n", undefined, { ai: { found: [] } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  1. [ ] Claude subscription:");
    expect(w.cfg().aiProviders).toBeUndefined();
    expect(w.stdout).toContain("[ ] Show usage from your AI providers: no");
  });
});

describe("install.sh asks about the other paid services (collector#17)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const inEnv = { env: "X_BEARER_TOKEN=test-x-token\nJOG_TOKEN=test-jog-token\n" };

  it("lists the six services, ticks the ones whose key is in .env, and asks for no key it already has", () => {
    const w = frameWorld(answers, "\n", undefined, { ...inEnv, services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain(
      "Show other services you pay for? Collector reads each one from a key in .env, and warns you as it does today:",
    );
    expect(w.stdout).toContain("  1. [x] X API: Collector reads the X API's credit balance");
    expect(w.stdout).toContain("  2. [ ] Vercel: Collector reads your Vercel domains' auto-renew with VERCEL_TOKEN");
    expect(w.stdout).toContain("  3. [ ] Cloudflare: Collector reads your Cloudflare domains' auto-renew");
    expect(w.stdout).toContain("  4. [x] Jog: Collector reads this month's Jog runner minutes with JOG_TOKEN");
    expect(w.stdout).toContain(
      "  5. [ ] YouTube: Collector charts your channel's views and subscribers with the Google token on the machine that holds it",
    );
    expect(w.stdout).toContain("  6. [ ] Analytics: Collector reads your sites' visitors and pageviews");
    expect(w.stdout).not.toContain("Paste the X API app's bearer token");
    expect(w.stdout).toContain("Show other services you pay for: X API, Jog");
  });

  it("writes a typed key to .env, never to config.json, and the summary names the service", () => {
    const w = frameWorld(answers, "1\ntest-x-bearer\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Paste the X API app's bearer token");
    expect(w.env()).toContain("X_BEARER_TOKEN=test-x-bearer");
    expect(w.raw()).not.toContain("test-x-bearer");
    expect(w.stdout).toContain("[x] Show other services you pay for: X API");
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("takes Enter at a key prompt as a skip, writes nothing, and says what stays empty", () => {
    const w = frameWorld(answers, "3\n\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.env()).not.toContain("CLOUDFLARE_REGISTRAR_TOKEN=");
    expect(w.stdout).toContain("[x] Show other services you pay for: Cloudflare");
    expect(w.stdout).toContain("Collector shows nothing for Cloudflare until CLOUDFLARE_REGISTRAR_TOKEN is in ");
  });

  it("answers with no prompt from --services, and takes no key from a flag", () => {
    const w = frameWorld([...answers, "--services", "x,vercel"], "", undefined, inEnv);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Show other services you pay for? Collector reads each one");
    expect(w.stdout).not.toContain("Paste a Vercel access token");
    expect(w.stdout).toContain("[x] Show other services you pay for: X API, Vercel");
    expect(w.stdout).toContain("Collector shows nothing for Vercel until VERCEL_TOKEN is in ");
  });

  it("with --services none: ticks none, saves nothing, and the summary says no", () => {
    const w = frameWorld([...answers, "--services", "none"], "", undefined, inEnv);
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("[ ] Show other services you pay for: no");
    expect(w.cfg().youtube).toBeUndefined();
    expect(w.env()).not.toContain("VERCEL_TOKEN=");
  });

  it("asks for a YouTube channel ID and saves it in config.json, with no key", () => {
    const channel = "UC1234567890abcdefghijkl";
    const w = frameWorld(answers, "5\nnot-a-channel\nUC1234567890abcdefghijkl\n", undefined, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("a YouTube channel ID is 24 characters and starts with UC");
    expect(w.cfg().youtube).toEqual({ machine: "this machine", channel });
    expect(w.env()).not.toContain(channel);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("keeps the machine an existing YouTube answer already names", () => {
    const existing = `${JSON.stringify({
      machines: [{ name: "this machine" }, { name: "vps", ssh: "vps" }],
      youtube: { machine: "vps", channel: "UCaaaaaaaaaaaaaaaaaaaaaa" },
    })}\n`;
    const w = frameWorld(answers, "\n", existing, { services: true });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("  5. [x] YouTube:");
    expect(w.stdout).not.toContain("Your YouTube channel's ID");
    expect(w.cfg().youtube).toEqual({ machine: "vps", channel: "UCaaaaaaaaaaaaaaaaaaaaaa" });
  });

  it("refuses a --services value it does not know, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--services", "stripe"], "", undefined, {});
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--services names a service Collector cannot read: stripe");
    expect(w.cfg()).toBeNull();
  });
});

describe("install.sh asks which sites to monitor (collector#18)", () => {
  const answers = [
    "--container",
    "no",
    "--start-at-login",
    "no",
    "--github",
    "no",
    "--cards",
    "local",
    "--ai-usage",
    "none",
    "--machines",
    "none",
  ];
  const hosted = ["--services", "vercel,cloudflare"];
  const found = ["https://app-one.vercel.app", "https://two.example.com", "https://example.com"];
  const keysInEnv = { env: "VERCEL_TOKEN=test-vercel-token\nCLOUDFLARE_REGISTRAR_TOKEN=test-cloudflare-token\n" };
  const world = { ...keysInEnv, sites: found };

  it("suggests the sites it read from Vercel and Cloudflare, ticks them, and saves the picks to config.json", () => {
    const w = frameWorld([...answers, ...hosted], "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.sites).toContain("--vercel");
    expect(w.sites).toContain("--cloudflare");
    expect(w.stdout).toContain("Collector opens each site once a minute and warns you when one goes down:");
    expect(w.stdout).toContain("  1. [x] https://app-one.vercel.app");
    expect(w.stdout).toContain("  2. [x] https://two.example.com");
    expect(w.stdout).toContain("  3. [x] https://example.com");
    expect(w.stdout).toContain("Monitor your sites: app-one.vercel.app, two.example.com and example.com");
    expect(w.cfg().services).toEqual([
      { name: "app-one.vercel.app", url: "https://app-one.vercel.app" },
      { name: "two.example.com", url: "https://two.example.com" },
      { name: "example.com", url: "https://example.com" },
    ]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("unticks a suggested site by its number, and adds a site typed at the prompt", () => {
    const w = frameWorld([...answers, ...hosted], "1,shop.example.com\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.cfg().services.map((s: { url: string }) => s.url)).toEqual([
      "https://two.example.com",
      "https://example.com",
      "https://shop.example.com",
    ]);
    expect(w.cfg().services[2]).toEqual({ name: "shop.example.com", url: "https://shop.example.com" });
  });

  it("answers with no prompt from --sites, and writes the sites it names", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "https://a.example.com,b.example.com/up"], "");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector opens each site once a minute");
    expect(w.cfg().services).toEqual([
      { name: "a.example.com", url: "https://a.example.com" },
      { name: "b.example.com", url: "https://b.example.com/up" },
    ]);
  });

  it("with --sites none: watches no site, and the summary says no", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "none"], "");
    expect(w.code).toBe(0);
    expect(w.cfg().services).toBeUndefined();
    expect(w.stdout).toContain("[ ] Monitor your sites: no");
  });

  it("with --sites none on a config that holds a site: removes the site, as the answer none at the prompt does", () => {
    const existing = `${JSON.stringify({ services: [{ name: "example.com", url: "https://example.com" }] })}\n`;
    const w = frameWorld([...answers, "--services", "none", "--sites", "none"], "", existing);
    expect(w.code).toBe(0);
    expect(w.cfg().services).toBeUndefined();
    expect(w.stdout).toContain("[ ] Monitor your sites: no");
  });

  it("with --sites on a config that holds sites: watches only the named sites, and keeps a named site's own fields", () => {
    const existing = `${JSON.stringify({
      services: [
        { name: "App one", url: "https://app-one.vercel.app", paid: true, headers: { "x-check": "1" } },
        { name: "api.example.com", url: "https://api.example.com" },
      ],
    })}\n`;
    const w = frameWorld(
      [...answers, "--services", "none", "--sites", "https://app-one.vercel.app,shop.example.com"],
      "",
      existing,
    );
    expect(w.code).toBe(0);
    expect(w.cfg().services).toEqual([
      { name: "App one", url: "https://app-one.vercel.app", paid: true, headers: { "x-check": "1" } },
      { name: "shop.example.com", url: "https://shop.example.com" },
    ]);
  });

  it("keeps a service the user wrote by hand, with its own name and paid flag", () => {
    const existing = `${JSON.stringify({
      services: [
        { name: "App one", url: "https://app-one.vercel.app", paid: true },
        { name: "api.example.com", url: "https://api.example.com" },
      ],
    })}\n`;
    const w = frameWorld([...answers, ...hosted], "\n", existing, { ...keysInEnv, sites: found.slice(0, 2) });
    expect(w.code).toBe(0);
    expect(w.cfg().services).toEqual([
      { name: "App one", url: "https://app-one.vercel.app", paid: true },
      { name: "two.example.com", url: "https://two.example.com" },
      { name: "api.example.com", url: "https://api.example.com" },
    ]);
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("asks about no site when Vercel and Cloudflare were not ticked and config.json holds none", () => {
    const w = frameWorld([...answers, "--services", "none"], "\n");
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector opens each site once a minute");
    expect(w.cfg().services).toBeUndefined();
  });

  it("refuses a --sites value that is not a site, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--services", "none", "--sites", "not a site"], "");
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--sites needs");
    expect(w.cfg()).toBeNull();
  });
});

describe("install.sh asks which repos are products (collector#19)", () => {
  const answers = [
    "--container",
    "no",
    "--start-at-login",
    "no",
    "--github",
    "yes",
    "--cards",
    "local",
    "--ai-usage",
    "none",
    "--machines",
    "none",
    "--services",
    "none",
    "--sites",
    "example.com",
  ];
  const repos = ["octo-user/example", "octo-user/library", "octo-user/dotfiles"];
  const world = { gh: "signed-in" as const, projects: repos };

  it("lists the repos newest first with the site each name matches, ticks them, and saves them as projects in config.json", () => {
    const w = frameWorld([...answers], "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.gh).toContain("sort_by(.pushedAt)");
    expect(w.stdout).toContain("Collector lists your GitHub repos, newest first, and the site each one serves:");
    expect(w.stdout).toContain("  1. [x] octo-user/example (example.com)");
    expect(w.stdout).toContain("  2. [x] octo-user/library");
    expect(w.stdout).toContain("  3. [x] octo-user/dotfiles");
    expect(w.stdout.indexOf("octo-user/example")).toBeLessThan(w.stdout.indexOf("octo-user/library"));
    expect(w.stdout).toContain("Track your products: 3 repos");
    expect(w.cfg().projects).toEqual({
      "octo-user/example": {},
      "octo-user/library": {},
      "octo-user/dotfiles": {},
    });
    expect(badConfigValues(w.cfg())).toEqual([]);
  });

  it("unticks a repo by its number, and adds a repo typed at the prompt as owner/name", () => {
    const w = frameWorld([...answers], "3,octo-user/extra\n", undefined, world);
    expect(w.code).toBe(0);
    expect(Object.keys(w.cfg().projects)).toEqual(["octo-user/example", "octo-user/library", "octo-user/extra"]);
  });

  it("with --github no: asks nothing about repos, and writes no project", () => {
    const noGithub = answers.map((answer) => (answer === "yes" ? "no" : answer));
    const w = frameWorld(noGithub, "\n", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector lists your GitHub repos");
    expect(w.cfg().projects).toBeUndefined();
  });

  it("answers with no prompt from --projects, and writes only the repos it names", () => {
    const w = frameWorld([...answers, "--projects", "octo-user/two,octo-user/example"], "", undefined, world);
    expect(w.code).toBe(0);
    expect(w.stdout).not.toContain("Collector lists your GitHub repos");
    expect(w.cfg().projects).toEqual({ "octo-user/two": {}, "octo-user/example": {} });
  });

  it("with --projects none on a config that holds a project: removes it, as the answer none at the prompt does", () => {
    const existing = `${JSON.stringify({ projects: { "octo-user/example": { hosting: "vercel" } } })}\n`;
    const w = frameWorld([...answers, "--projects", "none"], "", existing, world);
    expect(w.code).toBe(0);
    expect(w.cfg().projects).toBeUndefined();
    expect(w.stdout).toContain("[ ] Track your products: no");
  });

  it("keeps a kept repo's own stage and hosting, as the config already holds them", () => {
    const stage = { hosting: "vercel", stage: { name: "first-100", customers: 3 } };
    const existing = `${JSON.stringify({ projects: { "octo-user/example": stage } })}\n`;
    const w = frameWorld([...answers, "--projects", "octo-user/example"], "", existing, world);
    expect(w.code).toBe(0);
    expect(w.cfg().projects).toEqual({ "octo-user/example": stage });
  });

  it("refuses a --projects value that is not owner/name, with the help, and changes nothing", () => {
    const w = frameWorld([...answers, "--projects", "example"], "", undefined, world);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.out).toContain("--projects needs");
    expect(w.cfg()).toBeNull();
  });
});

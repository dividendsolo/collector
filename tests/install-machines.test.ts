import { describe, expect, it, vi } from "vitest";
import { badConfigValues, machinesOf } from "@/lib/server/config";
import { frameWorld } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about the other machines to watch (collector#15)", () => {
  const answers = ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"];
  const SSH_CONFIG =
    "Host dev\n  HostName dev.example.com\n\nHost vps\n  HostName vps.example.com\n\nHost *\n  ServerAliveInterval 30\n";
  const withHosts = { ssh: { config: SSH_CONFIG, answers: ["dev"] } };

  it("under curl | sh, no command the install runs can read the rest of the script from the pipe", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"],
      "div@vps\n",
      undefined,
      { ssh: { config: "", answers: ["div@vps"] }, piped: true, tty: true, xcodeEats: true },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Summary:");
  });

  it("under curl | sh, testing a typed host never eats the rest of the script, so the install goes on to the next question", () => {
    const w = frameWorld(
      ["--container", "no", "--start-at-login", "no", "--github", "no", "--cards", "local"],
      "div@vps\n",
      undefined,
      { ssh: { config: "", answers: ["div@vps"] }, piped: true, tty: true },
    );
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("div@vps answers: Collector watches it.");
    expect(w.stdout).toContain("Summary:");
    expect(w.cfg().machines).toEqual([{ name: "this machine" }, { name: "div@vps", ssh: "div@vps" }]);
  });

  it("never offers a code host (github.com, gitlab.com, bitbucket.org) as a machine to watch", () => {
    const config =
      "Host *\n  AddKeysToAgent yes\n\nHost github.com\n  IdentityFile ~/.ssh/id_ed25519\n\nHost gitlab.com bitbucket.org\n\nHost dev\n  HostName dev.example.com\n";
    const w = frameWorld(answers, "\n", undefined, { ssh: { config, answers: [] } });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found 1 host in ~/.ssh/config:\n  1. dev\n");
    expect(w.stdout).not.toContain("github.com");
    expect(w.stdout).not.toContain("gitlab.com");
  });

  it("with only a code host in ~/.ssh/config, says it found no host, and asks for one to type", () => {
    const w = frameWorld(answers, "\n", undefined, {
      ssh: { config: "Host github.com\n  IdentityFile ~/.ssh/k\n", answers: [] },
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Collector found no host in ~/.ssh/config.");
  });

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

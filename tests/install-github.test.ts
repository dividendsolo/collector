import { describe, expect, it, vi } from "vitest";
import { frameWorld, localCards } from "./install-helpers";

vi.setConfig({ testTimeout: 120_000 });

describe("install.sh asks about GitHub, and a no keeps Collector off it (collector#11)", () => {
  it("with gh signed in: asks to use the account by name, saves yes, and the summary ticks it", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "y\n\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, octo-user? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("with gh signed in and no answer: yes, the default", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
  });

  it("with --github yes and gh signed in: answers with no prompt and names the login on the summary", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "yes"], "\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
    expect(w.stdout).not.toContain("[Y/n]");
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("with --github no: saves it and names what Collector will not show", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "no"], "\n", undefined, {
      gh: "signed-in",
      login: "octo-user",
    });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain(
      "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning",
    );
    expect(w.stdout).toContain("[ ] Use GitHub: no");
    expect(w.stdout).not.toContain("Use the GitHub account");
  });

  it("with gh signed out: says gh is not signed in, offers gh auth login, and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n", undefined, { gh: "signed-out" });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("gh is not signed in");
    expect(w.stdout).toContain("Run gh auth login, then run this install again.");
    expect(w.gh).not.toContain("auth login");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
  });

  it("with gh signed out in a terminal: offers gh auth login, shows what gh prints, then asks for the account", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\ny\n\n", undefined, {
      gh: "signs-in",
      login: "octo-user",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("Sign in now with gh auth login? [Y/n]");
    expect(w.gh).toContain("auth login");
    expect(w.stdout).toContain("First copy your one-time code: ABCD-1234");
    expect(w.stdout).toContain("Use the GitHub account gh is signed in to, \x1b[1;33mocto-user\x1b[0m? [Y/n]");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
  });

  it("with gh signed out in a terminal: a no to the sign-in runs no gh auth login and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "n\n\n", undefined, {
      gh: "signs-in",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.gh).not.toContain("auth login");
    expect(w.stdout).toContain("GitHub stays off");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
  });

  it("with a gh auth login that does not finish: says so and turns GitHub off", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n\n", undefined, {
      gh: "signed-out",
      tty: true,
    });
    expect(w.code).toBe(0);
    expect(w.stdout).toContain("First copy your one-time code: ABCD-1234");
    expect(w.stdout).toContain("gh auth login did not finish");
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
  });

  it("with gh not installed: says where gh comes from, names what stays empty, and saves no", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no"], "\n", undefined, { gh: "missing" });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "no", ...localCards });
    expect(w.stdout).toContain("https://cli.github.com/");
    expect(w.stdout).toContain(
      "GitHub stays off: no cards, pull requests, merges, CI, deploys or Actions minutes warning",
    );
    expect(w.stdout).not.toContain("Use the GitHub account");
    expect(w.gh.trim()).toBe("--version");
  });

  it("lets the summary tick change the GitHub answer, then saves it", () => {
    const w = frameWorld([], "n\nn\nn\n\n\n3\ny\n\n", undefined, { gh: "signed-in", login: "octo-user" });
    expect(w.code).toBe(0);
    expect(w.cfg()).toEqual({ container: "no", start_at_login: "no", github: "yes", ...localCards });
    expect(w.stdout).toContain("[ ] Use GitHub: no");
    expect(w.stdout).toContain("[x] Use the GitHub account gh is signed in to, octo-user: yes");
  });

  it("refuses an unknown --github value with the help, and changes nothing", () => {
    const w = frameWorld(["--container", "no", "--start-at-login", "no", "--github", "maybe"]);
    expect(w.code).not.toBe(0);
    expect(w.out).toContain("Options:");
    expect(w.cfg()).toBeNull();
    expect(w.opened).toBe("");
  });
});

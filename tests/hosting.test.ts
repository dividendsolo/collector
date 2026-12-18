import { describe, expect, it } from "vitest";
import { HOSTING_KINDS, hostingLabel, hostingWords } from "@/lib/hosting";
import { deployConfig, hostingFacts, kamalHosts, parseVercel, vercelHolds } from "@/lib/server/hosting";

const BEACON = [
  "<% deploy_env = {} %>",
  "service: beacon",
  "image: beacon",
  "",
  "servers:",
  "  web:",
  "    hosts:",
  "      - buildbox",
  "",
  "proxy:",
  "  ssl: true",
  "  hosts:",
  "    - beacon.example",
].join("\n");

const SITUATION = [
  "service: situation",
  "",
  "servers:",
  "  web:",
  "    hosts:",
  "      - buildbox.tailnet.ts.net",
  "    cmd: bin/docker-entrypoint",
  "  worker:",
  "    hosts:",
  "      - buildbox.tailnet.ts.net",
  "",
  "proxy:",
  "  ssl: true",
  "  hosts:",
  "    - situation.dividendsolo.com",
].join("\n");

const MACHINES = [{ name: "workmac" }, { name: "buildbox", ssh: "user@buildbox" }];

const KAMAL = "config/deploy.yml";
const KAMAL_WEB = "web/config/deploy.yml";

const routes = (deploy: string | null, vercel: number, machines = MACHINES) =>
  hostingFacts({ hosts: deploy ? kamalHosts(deploy) : [], machines, vercel: vercel > 0 });

const VERCEL_CLI = `Vercel CLI 54.6.1
{"projects":[{"name":"beacon","latestProductionUrl":"https://beacon.example"},{"name":"ledgar"}]}`;

describe("the Hosting column states a fact, never a filename (collector#369)", () => {
  it("names the host a Kamal deploy config deploys to, not the file it sits in", () => {
    expect(kamalHosts(BEACON)).toEqual(["buildbox"]);
    expect(kamalHosts(SITUATION)).toEqual(["buildbox.tailnet.ts.net"]);
    expect(routes(BEACON, 0)).toBe("Kamal on buildbox");
    expect(routes(SITUATION, 0)).toBe("Kamal on buildbox");
    expect(routes("service: x\n", 0)).toBeNull();
  });

  it("finds the deploy config at any depth, and only that name", () => {
    expect(deployConfig(["src/a.ts", KAMAL])).toBe(KAMAL);
    expect(deployConfig(["src/a.ts", KAMAL_WEB])).toBe(KAMAL_WEB);
    expect(deployConfig(["vercel.json", "fly.toml", "netlify.toml", ".kamal"])).toBeNull();
    expect(hostingFacts({ hosts: [], vercel: false })).toBeNull();
  });

  it("reads the account's own Vercel projects and matches one to a repo", () => {
    const names = parseVercel(VERCEL_CLI);
    expect(names).toEqual(["beacon", "ledgar"]);
    expect(vercelHolds("example-org/beacon", names)).toBe(true);
    expect(vercelHolds("example-org/situation", names)).toBe(false);
    expect(parseVercel("not json")).toEqual([]);
    expect(parseVercel('{"projects":"nope"}')).toEqual([]);
  });

  it("shows both when a repo has a Kamal deploy and a Vercel project", () => {
    expect(routes(BEACON, 1)).toBe("Kamal on buildbox · Vercel");
    expect(routes(null, 1)).toBe("Vercel");
  });

  it("shows the hand-kept value for a host nothing can read, once", () => {
    expect(hostingFacts({ hosts: [], vercel: false, kept: "local" })).toBe("Local");
    expect(hostingFacts({ hosts: [], machines: MACHINES, vercel: true, kept: "vercel" })).toBe("Vercel");
    expect(hostingFacts({ hosts: ["buildbox"], machines: MACHINES, vercel: false, kept: "kamal" })).toBe(
      "Kamal on buildbox · Kamal",
    );
    expect(hostingLabel("shipping")).toBeNull();
    expect(hostingLabel("fly")).toBe("Fly.io");
    expect(HOSTING_KINDS).toContain("local");
  });

  it("labels a host by the machine it names, and leaves an unknown host as written", () => {
    const label = (hosts: string[]) => hostingFacts({ hosts, machines: MACHINES });
    expect(label(["buildbox.tailnet.ts.net"])).toBe("Kamal on buildbox");
    expect(label(["203.0.113.10"])).toBe("Kamal on 203.0.113.10");
    expect(label(["web1.example.com"])).toBe("Kamal on web1.example.com");
    expect(label(["buildbox", "web2.example.com"])).toBe("Kamal on buildbox, web2.example.com");
  });

  it("keeps each fact once", () => {
    expect(hostingWords(["Vercel", "Vercel", null, undefined])).toBe("Vercel");
    expect(hostingWords([])).toBeNull();
  });
});

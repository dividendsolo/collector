import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function ask(reader: string, input: Record<string, unknown> = {}): { value: any; reason: string | null } {
  const out = execFileSync("python3", [path.join(ROOT, "tests", "snapshot-readers.driver.py")], {
    cwd: ROOT,
    input: JSON.stringify({ reader, ...input }),
    encoding: "utf8",
  });
  return JSON.parse(out) as { value: any; reason: string | null };
}

const read = (reader: string, input: Record<string, unknown> = {}): any => ask(reader, input).value;

const SSHD_EFFECTIVE = [
  "port 22",
  "permitrootlogin yes",
  "passwordauthentication no",
  "pubkeyauthentication yes",
  "kbdinteractiveauthentication no",
  "x11forwarding no",
].join("\n");

const SSHD_CONFIG = [
  "#PermitRootLogin prohibit-password",
  "PasswordAuthentication yes",
  "PermitRootLogin no",
  "Include /etc/ssh/sshd_config.d/*.conf",
  "UsePAM yes",
].join("\n");

describe("the sshd reader", () => {
  it("reads the two settings out of `sshd -T`, whose keys are lower case", () => {
    expect(read("sshd", { text: SSHD_EFFECTIVE })).toEqual({
      passwordauthentication: false,
      permitrootlogin: true,
    });
  });

  it("reads the same two settings out of the config file, where the directive names are not lower case", () => {
    expect(read("sshd", { text: SSHD_CONFIG })).toEqual({
      passwordauthentication: true,
      permitrootlogin: false,
    });
  });

  it("reads nothing as both settings off, and says why", () => {
    const asked = ask("sshd", { text: "" });
    expect(asked.value).toEqual({ passwordauthentication: false, permitrootlogin: false });
    expect(asked.reason).toContain("sshd");
  });
});

const CRONTAB = `# m h  dom mon dow   command
SHELL=/bin/sh
PATH=/usr/bin:/bin
MAILTO = me@example.com

*/5 * * * * /usr/bin/backup.sh --now >/dev/null 2>&1
30 9 * * 1-5 cd /srv/app && ./deploy.sh
@daily ~/bin/tick.py
@reboot /usr/local/bin/startup
@every 5m /usr/bin/something
hello world this is not a schedule
`;

const NOW = "2026-10-23T09:30:00-04:00";

describe("the crontab reader", () => {
  it("reads one row per real cron line and skips settings, comments and a line that is not a schedule", () => {
    const rows = read("crontab", { text: CRONTAB, now: NOW });
    expect(rows.map((j: any) => [j.schedule, j.next_run_at, j.script])).toEqual([
      ["*/5 * * * *", "2026-10-23T09:35:00-04:00", "backup.sh"],
      ["30 9 * * 1-5", "2026-10-26T09:30:00-04:00", "deploy.sh"],
      ["0 0 * * *", "2026-10-24T00:00:00-04:00", "tick.py"],
      ["@reboot", null, "startup"],
    ]);
    expect(rows[2].schedule_raw).toBe("@daily");
    expect(rows[0].scheduler).toBe("cron");
    expect(rows[0].history).toBe(false);
  });

  it("reads a crontab that is not there as no job, and says why", () => {
    const asked = ask("crontab", { text: "", now: NOW });
    expect(asked.value).toEqual([]);
    expect(asked.reason).toContain("crontab");
  });
});

const INSPECTED = JSON.stringify([
  {
    Id: "b468077c2c8e",
    Name: "/sure-web-1",
    Config: {
      Image: "ghcr.io/we-promise/sure:stable",
      Cmd: ["./bin/rails", "server"],
      Labels: { "com.docker.compose.project": "sure", "com.docker.compose.service": "web" },
    },
    State: {
      Status: "running",
      Running: true,
      StartedAt: "2026-12-08T04:11:02.35641235Z",
      FinishedAt: "0001-01-01T00:00:00Z",
      ExitCode: 0,
      Error: "",
      OOMKilled: false,
      Health: { Status: "healthy" },
    },
    HostConfig: { RestartPolicy: { Name: "unless-stopped" } },
  },
  {
    Id: "c20893772970",
    Name: "/kiri-probe",
    Config: { Image: "nginx:alpine", Cmd: [], Labels: {} },
    State: {
      Status: "exited",
      Running: false,
      StartedAt: "2026-12-08T01:43:18.35641235Z",
      FinishedAt: "2026-12-08T02:43:18.35641235Z",
      ExitCode: 137,
      Error: "",
      OOMKilled: false,
    },
    HostConfig: { RestartPolicy: { Name: "no" } },
  },
]);

const DOCKER_NOW = "2026-12-08T01:20:00-05:00";

describe("the docker reader", () => {
  it("reads one row per container, named for its Compose service, with its last run", () => {
    const rows = read("docker", { text: INSPECTED, now: DOCKER_NOW });
    expect(rows.map((j: any) => [j.id, j.name, j.schedule, j.last_status])).toEqual([
      ["kiri-probe", "kiri-probe", "run once", "exit 137"],
      ["sure/web", "web", "always on", "ok"],
    ]);
    expect(rows[1].last_run_at).toBe("2026-12-07T23:11:02.356412-05:00");
    expect(rows[1].runs).toHaveLength(1);
    expect(rows[0].runs[0].finished).toBe("2026-12-07T21:43:18.356412-05:00");
  });

  it("leaves out a container whose label the read skips", () => {
    const marked = JSON.stringify([
      {
        Name: "/verify-multi-f08e9ce-app",
        Config: { Image: "agent-stack-verify", Cmd: [], Labels: { "verify.run": "verify-multi-f08e9ce" } },
        State: { Status: "running", Running: true, StartedAt: "2026-12-08T01:21:37.802Z", ExitCode: 0 },
        HostConfig: { RestartPolicy: { Name: "no" } },
      },
    ]);
    expect(read("docker", { text: marked, now: DOCKER_NOW, kwargs: { skip_labels: ["verify.run"] } })).toEqual([]);
  });

  it("reads no JSON as no container, and says why", () => {
    const asked = ask("docker", { text: "Error: No such object", now: DOCKER_NOW });
    expect(asked.value).toEqual([]);
    expect(asked.reason).toContain("docker inspect");
  });
});

const UFW = [
  "Status: active",
  "Logging: on (low)",
  "Default: deny (incoming), allow (outgoing), deny (routed)",
  "New profiles: skip",
  "",
  "To                         Action      From",
  "--                         ------      ----",
  "Anywhere on tailscale0     ALLOW IN    Anywhere",
  "41641/udp                  ALLOW IN    Anywhere",
  "80,443/tcp                 ALLOW IN    Anywhere",
  "5432/tcp                   ALLOW IN    198.51.100.7",
  "25/tcp                     DENY IN     Anywhere",
].join("\n");

const MAC_ON = [
  "Firewall is enabled. (State = 1)",
  "Firewall has block all state set to disabled.",
  "Firewall stealth mode is off",
  "Automatically allow built-in signed software ENABLED.",
  "Automatically allow downloaded signed software ENABLED.",
].join("\n");
const MAC_OFF = MAC_ON.replace("Firewall is enabled. (State = 1)", "Firewall is disabled. (State = 0)");
const MAC_APPS = [
  "Total number of apps = 2 ",
  "1 : /Applications/LocalSend.app ",
  "             (Allow incoming connections)",
  "2 : /Users/me/.nvm/versions/node/v22.16.0/bin/node ",
  "             (Allow incoming connections)",
].join("\n");

describe("the firewall reader", () => {
  it("reads ufw's default and the rules that let anyone in", () => {
    expect(read("ufw", { text: UFW })).toEqual({
      active: true,
      incoming: "deny",
      rules: [
        { action: "allow", proto: null, ports: [], iface: "tailscale0", any: true },
        { action: "allow", proto: "udp", ports: [[41641, 41641]], iface: null, any: false },
        {
          action: "allow",
          proto: "tcp",
          ports: [
            [80, 80],
            [443, 443],
          ],
          iface: null,
          any: false,
        },
      ],
    });
  });

  it("reads text that says nothing a firewall would as no firewall, and says why", () => {
    const asked = ask("ufw", { text: "" });
    expect(asked.value).toBeNull();
    expect(asked.reason).toContain("ufw");
  });

  it("reads the Mac's application firewall and its allow list", () => {
    expect(read("ufw", { fn: "read_mac", args: [MAC_ON, MAC_APPS] })).toEqual({
      active: true,
      block_all: false,
      stealth: false,
      allow_builtin: true,
      allow_signed: true,
      apps: [
        { path: "/Applications/LocalSend.app", allow: true, interpreter: false },
        { path: "/Users/me/.nvm/versions/node/v22.16.0/bin/node", allow: true, interpreter: true },
      ],
    });
  });

  it("reads the answer a process outside a live desktop session gets as no firewall, and says why", () => {
    const asked = ask("ufw", { fn: "read_mac", args: [MAC_OFF, ""] });
    expect(asked.value).toBeNull();
    expect(asked.reason).toContain("socketfilterfw");
    expect(ask("ufw", { fn: "read_mac", args: [""] }).value).toBeNull();
  });

  it("still reads a Mac whose firewall is really off, because that Mac lists its apps", () => {
    expect(read("ufw", { fn: "read_mac", args: [MAC_OFF, MAC_APPS] })).toEqual({
      active: false,
      block_all: false,
      stealth: false,
      allow_builtin: true,
      allow_signed: true,
      apps: [
        { path: "/Applications/LocalSend.app", allow: true, interpreter: false },
        { path: "/Users/me/.nvm/versions/node/v22.16.0/bin/node", allow: true, interpreter: true },
      ],
    });
  });
});

const LAUNCHCTL_LIST = ["PID\tStatus\tLabel", "712\t0\tcom.example.collector", "-\t1\tcom.example.backup"].join("\n");

describe("the launchd reader", () => {
  it("reads `launchctl list` as label -> (pid, status)", () => {
    expect(read("launchd", { text: LAUNCHCTL_LIST })).toEqual({
      "com.example.collector": ["712", "0"],
      "com.example.backup": ["-", "1"],
    });
  });

  it("reads nothing listed as no loaded job, and says why", () => {
    const asked = ask("launchd", { text: "" });
    expect(asked.value).toEqual({});
    expect(asked.reason).toContain("launchctl");
  });
});

const JOBS = JSON.stringify({
  jobs: [
    {
      id: "morning-brief",
      name: "Morning brief",
      schedule: { expr: "0 7 * * *", display: "0 7 * * *" },
      enabled: true,
      no_agent: false,
      prompt: "Write the brief.",
    },
  ],
});

describe("the hermes reader", () => {
  it("reads a jobs.json as its list of jobs, whether it holds them under `jobs` or at the top", () => {
    expect(read("hermes", { text: JOBS })).toEqual([
      {
        id: "morning-brief",
        name: "Morning brief",
        schedule: { expr: "0 7 * * *", display: "0 7 * * *" },
        enabled: true,
        no_agent: false,
        prompt: "Write the brief.",
      },
    ]);
    expect(read("hermes", { text: "[]" })).toEqual([]);
  });

  it("reads a broken jobs.json as no job, and says why", () => {
    const asked = ask("hermes", { text: '{"jobs": [' });
    expect(asked.value).toEqual([]);
    expect(asked.reason).toContain("jobs.json");
  });
});

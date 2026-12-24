import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const DRIVER = `import inspect, json, os, sys
sys.path.insert(0, os.getcwd())
from datetime import datetime
from readers import docker
spec = json.load(sys.stdin)
fn = getattr(docker, spec["fn"])
kwargs = {}
if "now" in inspect.signature(fn).parameters:
    kwargs["now"] = datetime.fromisoformat(spec["now"])
if "skip_labels" in inspect.signature(fn).parameters:
    kwargs["skip_labels"] = spec.get("skip_labels", ())
out = fn(*spec["args"], **kwargs)
print(json.dumps(out[0] if isinstance(out, tuple) else out, default=lambda x: x.isoformat()))
`;

const NOW = "2026-12-08T09:30:00-05:00";

function call(fn: string, ...args: unknown[]): any {
  return JSON.parse(
    execFileSync("python3", ["-S", "-c", DRIVER], {
      cwd: process.cwd(),
      input: JSON.stringify({ fn, args, now: NOW }),
      encoding: "utf8",
    }),
  );
}

function callWithSkip(fn: string, skip: string[], ...args: unknown[]): any {
  return JSON.parse(
    execFileSync("python3", ["-S", "-c", DRIVER], {
      cwd: process.cwd(),
      input: JSON.stringify({ fn, args, now: NOW, skip_labels: skip }),
      encoding: "utf8",
    }),
  );
}

const WEB = {
  Id: "b468077c2c8e",
  Name: "/sure-web-1",
  Config: {
    Image: "ghcr.io/we-promise/sure:stable",
    Cmd: ["/rails/bin/docker-entrypoint", "./bin/rails", "server"],
    Labels: {
      "com.docker.compose.project": "sure",
      "com.docker.compose.service": "web",
      "com.docker.compose.project.working_dir": "/Users/example/sure",
    },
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
  HostConfig: { RestartPolicy: { Name: "unless-stopped", MaximumRetryCount: 0 } },
};

const EXITED = {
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
    Health: undefined,
  },
  HostConfig: { RestartPolicy: { Name: "no" } },
};

const UNHEALTHY = {
  Id: "1f2a3b4c5d6e",
  Name: "/healthy-store",
  Config: {
    Image: "postgres:16",
    Cmd: [],
    Labels: { "com.docker.compose.project": "store", "com.docker.compose.service": "db" },
  },
  State: {
    Status: "running",
    Running: true,
    StartedAt: "2026-12-07T23:02:00.100000000Z",
    FinishedAt: "0001-01-01T00:00:00Z",
    ExitCode: 0,
    Error: "",
    OOMKilled: false,
    Health: { Status: "unhealthy" },
  },
  HostConfig: { RestartPolicy: { Name: "always" } },
};

const VERIFY = {
  Id: "e1cbcc4a9f7e",
  Name: "/verify-multi-f08e9ce-20261208T012137Z-c4c9-app",
  Config: {
    Image: "agent-stack-verify:66b6219aae4c-arm64",
    Cmd: [],
    Labels: { "verify.run": "verify-multi-f08e9ce-20261208T012137Z-c4c9" },
  },
  State: {
    Status: "running",
    Running: true,
    StartedAt: "2026-12-08T01:21:37.802000000Z",
    FinishedAt: "0001-01-01T00:00:00Z",
    ExitCode: 0,
    Error: "",
    Health: undefined,
  },
  HostConfig: { RestartPolicy: { Name: "no" } },
};

const BUILDX = {
  Id: "5a4b3c2d1e0f",
  Name: "/buildx_buildkit_kiri-build0",
  Config: { Image: "moby/buildkit:buildx-stable-1", Cmd: [], Labels: { "dev.kiri.builder": "1" } },
  State: {
    Status: "running",
    Running: true,
    StartedAt: "2026-12-07T20:00:00.000000000Z",
    FinishedAt: "0001-01-01T00:00:00Z",
    ExitCode: 0,
    Error: "",
    Health: undefined,
  },
  HostConfig: { RestartPolicy: { Name: "unless-stopped" } },
};

const INSPECTED = JSON.stringify([WEB, EXITED, UNHEALTHY, VERIFY, BUILDX]);

describe("the docker reader", () => {
  it("reads one job per container: its service name, its state and its last start", () => {
    const rows = callWithSkip("read", ["verify.run"], INSPECTED);
    expect(rows.map((r: any) => [r.name, r.id, r.scheduler, r.state])).toEqual([
      ["db", "store/db", "docker", "running"],
      ["kiri-probe", "kiri-probe", "docker", "exited"],
      ["web", "sure/web", "docker", "running"],
    ]);
    expect(rows[2].last_run_at).toBe("2026-12-07T23:11:02.356412-05:00");
    expect(rows[2].schedule).toBe("always on");
    expect(rows[1].schedule).toBe("run once");
  });

  it("shows a running container as ok, and a stopped one with its exit code", () => {
    const rows = call("read", INSPECTED);
    const by = Object.fromEntries(rows.map((r: any) => [r.name, r]));
    expect(by.web.last_status).toBe("ok");
    expect(by.db.last_status).toBe("unhealthy");
    expect(by["kiri-probe"].last_status).toBe("exit 137");
    expect(by["kiri-probe"].enabled).toBe(false);
    expect(by.web.enabled).toBe(true);
    expect(by["kiri-probe"].runs).toEqual([
      {
        at: "2026-12-07T20:43:18.356412-05:00",
        finished: "2026-12-07T21:43:18.356412-05:00",
        status: "exit 137",
        error: "",
        delivery: null,
      },
    ]);
  });

  it("leaves out a verify run, which the running agents already show, and a builder container", () => {
    const rows = callWithSkip("read", ["verify.run"], INSPECTED);
    expect(rows.map((r: any) => r.name)).toEqual(["db", "kiri-probe", "web"]);
  });

  it("shows a container that never started with no start time, and reads empty output as no rows", () => {
    const rows = call(
      "read",
      JSON.stringify([
        { ...EXITED, Name: "/never", State: { ...EXITED.State, StartedAt: "0001-01-01T00:00:00Z", ExitCode: 0 } },
      ]),
    );
    expect(rows[0].last_run_at).toBeNull();
    expect(rows[0].runs).toEqual([]);
    expect(call("read", "")).toEqual([]);
  });
});

import { type Job, type MachineSnapshot, machineSnapshotSchema, type ReadMachine, type Running } from "@/lib/snapshot";

export function machineSnapshot(over: Partial<MachineSnapshot> = {}): MachineSnapshot {
  return machineSnapshotSchema.parse({
    host: "buildbox",
    tz: "America/New_York",
    now: "2026-12-17T12:00:00-05:00",
    jobs: [],
    tailscale: null,
    hermes_gateway: null,
    briefs: [],
    network: {
      networks: { lan: [], internet: [], tailnet: null },
      firewall: null,
      tailnet_acl: null,
      tailnet_peers: {},
      os: null,
      sockets: [],
      ssh: null,
      connections: [],
    },
    watch: [],
    notices: [],
    inbox: [],
    running: [],
    crew: null,
    host_broken: [],
    stuck_reviews: [],
    label_failures: [],
    pull_deploys: [],
    profiles: [],
    ...over,
  });
}

export function machine(over: Partial<ReadMachine> = {}): ReadMachine {
  return {
    ...machineSnapshot(),
    name: "buildbox",
    local: true,
    error: null,
    read_at: 0,
    stale: false,
    ...over,
  };
}

export function job(over: Partial<Job> = {}): Job {
  return {
    scheduler: "launchd",
    id: null,
    name: null,
    schedule: null,
    state: null,
    enabled: true,
    script: null,
    agent: false,
    last_run_at: null,
    last_status: null,
    last_error: "",
    next_run_at: null,
    failure_streak: null,
    runs_1h: null,
    runs_24h: null,
    fails_24h: null,
    ...over,
  };
}

export function runningRow(over: Partial<Running> = {}): Running {
  return {
    type: "agent",
    name: "builder",
    kind: "build",
    seconds: 60,
    ...over,
  };
}

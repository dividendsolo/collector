import { z } from "zod";

const jobRunSchema = z.object({
  at: z.string().nullable(),
  finished: z.string().nullable(),
  status: z.string().nullable(),
  error: z.string(),
  delivery: z.unknown().optional(),
  effects: z.unknown().optional(),
});

const dryRunSchema = z.object({
  job: z.string(),
  dry_run: z.literal(true),
  at: z.string(),
  ok: z.boolean(),
  effects: z.array(z.object({ kind: z.string(), target: z.string(), detail: z.string() })),
});

const jobSchema = z.object({
  scheduler: z.string(),
  id: z.string().nullable(),
  name: z.string().nullable(),
  schedule: z.string().nullable(),
  schedule_raw: z.string().nullable().optional(),
  state: z.string().nullable(),
  enabled: z.boolean(),
  script: z.string().nullable(),
  agent: z.boolean(),
  last_run_at: z.string().nullable(),
  last_status: z.string().nullable(),
  last_error: z.string(),
  next_run_at: z.string().nullable(),
  failure_streak: z.number().nullable(),
  runs_1h: z.number().nullable(),
  runs_24h: z.number().nullable(),
  fails_24h: z.number().nullable(),
  ssh_host: z.string().nullable().optional(),
  plist: z.string().optional(),
  command: z.string().nullable().optional(),
  logs: z.array(z.string()).optional(),
  profile: z.string().optional(),
  prompt: z.string().optional(),
  prompt_chars: z.number().optional(),
  skills: z.array(z.string()).optional(),
  model: z.string().nullable().optional(),
  provider: z.string().nullable().optional(),
  deliver: z.unknown().optional(),
  workdir: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  paused_reason: z.string().nullable().optional(),
  total_runs: z.number().nullable().optional(),
  script_path: z.string().nullable().optional(),
  script_body: z.string().nullable().optional(),
  script_chars: z.number().optional(),
  script_lines: z.number().optional(),
  log_path: z.string().optional(),
  last_output: z.string().optional(),
  runs: z.array(jobRunSchema).optional(),
  dry_runs: z.array(dryRunSchema).optional(),
  history: z.boolean().optional(),
  unit: z.string().optional(),
  service: z.string().optional(),
  image: z.string().nullable().optional(),
  project: z.string().optional(),
  what: z.string().optional(),
  machine: z.string().optional(),
  fixed: z.boolean().optional(),
});

export type JobRun = z.infer<typeof jobRunSchema>;
export type DryRun = z.infer<typeof dryRunSchema>;
export type Job = z.infer<typeof jobSchema>;

const gatewaySchema = z.object({
  installed: z.boolean(),
  running: z.boolean(),
  pid: z.string().nullable(),
  ticker_age_s: z.number().nullable(),
  ticker_stale_s: z.number(),
  uptime_s: z.number().nullable(),
});

const briefSchema = z.object({
  file: z.string(),
  brief: z.string().nullable(),
  subject: z.string().nullable(),
  sent_at: z.string().nullable(),
});

const firewallSchema = z
  .union([
    z.object({
      tool: z.literal("ufw"),
      active: z.boolean(),
      incoming: z.string(),
      rules: z.array(
        z.object({
          action: z.string(),
          proto: z.string().nullable(),
          ports: z.array(z.tuple([z.number(), z.number()])),
          iface: z.string().nullable(),
          any: z.boolean(),
        }),
      ),
    }),
    z.object({
      tool: z.literal("macOS firewall"),
      active: z.boolean(),
      block_all: z.boolean(),
      stealth: z.boolean(),
      allow_builtin: z.boolean(),
      allow_signed: z.boolean(),
      apps: z.array(z.object({ path: z.string(), allow: z.boolean(), interpreter: z.boolean() })),
    }),
  ])
  .nullable();

const networkSchema = z.object({
  networks: z.object({
    lan: z.array(z.string()),
    internet: z.array(z.string()),
    tailnet: z.string().nullable(),
  }),
  firewall: firewallSchema,
  tailnet_acl: z
    .array(
      z.object({
        ports: z.array(z.tuple([z.number(), z.number()])),
        protos: z.array(z.number()),
        from: z.array(z.string()),
      }),
    )
    .nullable(),
  tailnet_peers: z.record(z.string(), z.string()),
  os: z.string().nullable(),
  sockets: z.array(
    z.object({
      proto: z.string(),
      port: z.number(),
      addresses: z.array(z.string()),
      process: z.string().nullable(),
      pid: z.string().nullable(),
      reach: z.enum(["internet", "firewalled", "lan", "tailnet", "machine"]),
      tailnet: z.boolean(),
      firewall: z.enum(["allows", "blocks"]).nullable(),
      tailnet_from: z.array(z.string()).nullable(),
      info: z
        .object({
          name: z.string().nullable(),
          about: z.string().nullable(),
          seconds: z.number().nullable(),
          started_by: z.string().nullable(),
          user: z.string().nullable(),
          path: z.string().nullable(),
        })
        .nullable(),
    }),
  ),
  ssh: z
    .object({
      source: z.string().nullable(),
      passwordauthentication: z.boolean(),
      permitrootlogin: z.boolean(),
    })
    .nullable(),
  connections: z.array(
    z.object({
      proto: z.string(),
      address: z.string().nullable(),
      port: z.number().nullable(),
      local_address: z.string().nullable(),
      local_port: z.number().nullable(),
      process: z.string().nullable(),
      pid: z.string().nullable(),
      bytes_sent: z.number().nullable(),
      bytes_received: z.number().nullable(),
      bytes_scope: z.enum(["socket", "process"]).nullable(),
      inbound: z.boolean(),
      host: z.string().nullable().optional(),
    }),
  ),
});

const watchSchema = z.object({
  name: z.string(),
  signal: z.string().nullable(),
  state: z.string(),
  detail: z.string(),
});

const noticeSchema = z.object({
  key: z.string(),
  level: z.string(),
  text: z.string(),
  href: z.string().nullable(),
  at: z.number().nullable(),
  login: z.object({ machine: z.string(), provider: z.string() }).optional(),
  fix: z.unknown().optional(),
});

const inboxSchema = z.object({
  id: z.string(),
  source: z.string(),
  to: z.string(),
  text: z.string(),
  href: z.string().nullable(),
  at: z.number().nullable(),
});

const waitSchema = z.object({
  on: z.string(),
  why: z.string().nullable(),
  until: z.number(),
});

const runningSchema = z.object({
  repo: z.string().nullable().optional(),
  kind: z.string(),
  card: z.number().nullable().optional(),
  type: z.string(),
  name: z.string().nullable(),
  seconds: z.number(),
  model: z.string().optional(),
  provider: z.string().nullable().optional(),
  tmux: z.literal(true).optional(),
  pane: z.string().optional(),
  feature: z.string().optional(),
  stepSeconds: z.number().optional(),
  waitingForGate: z.literal(true).optional(),
  wait: waitSchema.optional(),
  port: z.number().optional(),
  detail: z.string().optional(),
  state: z.string().optional(),
});

const modelSwitchSchema = z.object({
  from: z.string(),
  to: z.string(),
  cause: z.string(),
  at: z.number().optional(),
  detail: z.string().optional(),
});

const modelFallbackSchema = z.object({
  default: z.string(),
  log: z.string().nullable(),
  steps: z.array(modelSwitchSchema),
});

export type ModelSwitch = z.infer<typeof modelSwitchSchema>;
export type ModelFallback = z.infer<typeof modelFallbackSchema>;

const crewSlotSchema = z.object({
  slot: z.string(),
  role: z.string(),
  state: z.enum(["free", "held"]),
  repo: z.string().optional(),
  card: z.number().optional(),
  step: z.string().nullable().optional(),
  profile: z.string().nullable().optional(),
  seconds: z.number().optional(),
  stepSeconds: z.number().optional(),
  waitingForGate: z.literal(true).optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  wait: waitSchema.optional(),
  modelReason: z.string().optional(),
  modelFallback: modelFallbackSchema.optional(),
});

export type CrewSlot = z.infer<typeof crewSlotSchema>;

const gateSchema = z.object({
  repo: z.string(),
  card: z.number(),
  seconds: z.number(),
  waitingForGate: z.literal(true).optional(),
  checks: z.array(z.string()).optional(),
  at: z.number().optional(),
  doing: z.string().optional(),
  groups: z.record(z.string(), z.array(z.string())).optional(),
  also: z.array(z.string()).optional(),
  parts: z.object({ done: z.number(), total: z.number() }).optional(),
});

const waitingSchema = z.object({
  repo: z.string().optional(),
  card: z.number().optional(),
  step: z.string().optional(),
  doing: z.string(),
  checks: z.array(z.string()),
  at: z.number().optional(),
  since: z.number().optional(),
  stepSince: z.number().optional(),
  model: z.string().optional(),
  provider: z.string().optional(),
  modelReason: z.string().optional(),
});

const crewSchema = z.object({
  paused: z.boolean(),
  waiting_profile: z.string().nullable().optional(),
  slots: z.array(crewSlotSchema),
  gh: z.array(z.object({ kind: z.string(), why: z.string().nullable(), until: z.number() })),
  gates: z.array(gateSchema).optional(),
  foreman: z
    .object({ doing: z.string(), at: z.number(), now: z.string().optional(), beat: z.number().optional() })
    .optional(),
  waiting: waitingSchema.optional(),
});

export type Gateway = z.infer<typeof gatewaySchema>;
export type Brief = z.infer<typeof briefSchema>;
export type Network = z.infer<typeof networkSchema>;
export type Watch = z.infer<typeof watchSchema>;
export type Notice = z.infer<typeof noticeSchema>;
export type Inbox = z.infer<typeof inboxSchema>;
export type Wait = z.infer<typeof waitSchema>;
export type Running = z.infer<typeof runningSchema>;
export type Gate = z.infer<typeof gateSchema>;
export type Waiting = z.infer<typeof waitingSchema>;
export type Crew = z.infer<typeof crewSchema>;

const hostBrokenSchema = z.object({
  repo: z.string(),
  line: z.string(),
  error: z.string(),
  failed: z.array(z.string()).optional(),
  summary: z.string().optional(),
});

const stuckReviewSchema = z.object({
  repo: z.string(),
  number: z.union([z.number(), z.string()]),
  title: z.string().nullable(),
  released_at: z.unknown(),
});

const pullDeploySchema = z.object({
  app: z.string(),
  sha: z.string(),
  at: z.union([z.string(), z.number()]),
});

const profileSchema = z.object({
  name: z.string(),
  model: z.string().nullable(),
  provider: z.string().nullable(),
  role: z.string(),
  last_session: z.number().nullable(),
  fallbacks: z.array(z.string()),
});

const labelFailureSchema = z.object({
  repo: z.string(),
  number: z.number(),
  label: z.string(),
  action: z.enum(["add", "remove", "check"]),
  error: z.string(),
  at: z.number(),
  file: z.string(),
});

export type LabelFailure = z.infer<typeof labelFailureSchema>;
export type HostBroken = z.infer<typeof hostBrokenSchema>;
export type StuckReview = z.infer<typeof stuckReviewSchema>;
export type PullDeploy = z.infer<typeof pullDeploySchema>;
export type Profile = z.infer<typeof profileSchema>;

export const machineSnapshotSchema = z.object({
  host: z.string(),
  tz: z.string(),
  now: z.string(),
  jobs: z.array(jobSchema),
  tailscale: z.string().nullable(),
  hermes_gateway: gatewaySchema.nullable(),
  briefs: z.array(briefSchema),
  network: networkSchema,
  watch: z.array(watchSchema),
  notices: z.array(noticeSchema),
  inbox: z.array(inboxSchema),
  running: z.array(runningSchema),
  crew: crewSchema.nullable(),
  host_broken: z.array(hostBrokenSchema),
  stuck_reviews: z.array(stuckReviewSchema),
  label_failures: z.array(labelFailureSchema),
  pull_deploys: z.array(pullDeploySchema),
  profiles: z.array(profileSchema),
  disk: z
    .object({
      used_percent: z.number(),
    })
    .nullable()
    .optional(),
});

export type MachineSnapshot = z.infer<typeof machineSnapshotSchema>;

const machineNameSchema = z.object({ name: z.string(), local: z.boolean() });

export const machineReadSchema = z.union([
  machineSnapshotSchema.extend(machineNameSchema.shape).extend({ error: z.null() }),
  machineNameSchema.extend({ error: z.string() }).strict(),
]);

export type MachineRead = z.infer<typeof machineReadSchema>;

export const readMachineSchema = machineSnapshotSchema.extend(machineNameSchema.shape).extend({
  error: z.string().nullable(),
  read_at: z.number(),
  stale: z.boolean(),
});

export const unreadMachineSchema = machineNameSchema
  .extend({ error: z.string(), read_at: z.null(), stale: z.literal(true) })
  .strict();

export const machineRecordSchema = z.union([readMachineSchema, unreadMachineSchema]);

export type ReadMachine = z.infer<typeof readMachineSchema>;
export type UnreadMachine = z.infer<typeof unreadMachineSchema>;
export type MachineRecord = z.infer<typeof machineRecordSchema>;

export const isRead = (m: MachineRecord): m is ReadMachine => m.read_at !== null;

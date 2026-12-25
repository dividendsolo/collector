export const READ_INTERVALS = {
  state: 15_000,
  version: 2_000,
  eventsPing: 15_000,
  onlineProbe: 10_000,
  apiDefault: 60_000,
  fixes: 3_000,
  network: 15_000,
  analytics: 300_000,
  impressions: 600_000,
  channels: 300_000,
  githubRepos: 600_000,
  youtube: 600_000,
  updateBusy: 3_000,
  updateQuiet: 60_000,
  aiProviders: 0,
  crewReplay: 0,
  ticket: 0,
  cardSearch: 0,
} as const;

export type ReadName = keyof typeof READ_INTERVALS;

export const STALE_MULTIPLE = 3;

export const STALE_SECONDS = (STALE_MULTIPLE * READ_INTERVALS.state) / 1000;

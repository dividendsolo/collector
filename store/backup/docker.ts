import { closeSync, openSync, renameSync, rmSync } from "node:fs";

export type Stack = { image: string; volume: string; checkout: string };

export type Counts = { cards: number; events: number; attachments: number };

const TIMEOUT_MS = 300_000;

type Spawned = { code: number | null; out: string; said: string };

const run = (args: string[], stdout: number | "pipe" = "pipe"): Spawned => {
  const result = Bun.spawnSync(args, { stdout, stderr: "pipe", timeout: TIMEOUT_MS });
  const err = new TextDecoder().decode(result.stderr);
  return {
    code: result.exitCode,
    out: typeof stdout === "number" ? "" : new TextDecoder().decode(result.stdout),
    said: `${err} ${typeof stdout === "number" ? "" : new TextDecoder().decode(result.stdout)}`.trim(),
  };
};

const ok = (step: string, spawned: Spawned): void => {
  if (spawned.code !== 0) {
    throw new Error(`${step} failed (${spawned.code}): ${spawned.said.slice(-600)}`);
  }
};

export const snapshot = (stack: Stack, database: string, outFile: string): void => {
  const part = `${outFile}.part`;
  const fd = openSync(part, "w");
  try {
    ok(
      "docker run snapshot",
      run(
        [
          "docker",
          "run",
          "--rm",
          "-e",
          "HOME=/tmp",
          "-w",
          "/app",
          "-v",
          `${stack.checkout}:/app:ro`,
          "-v",
          `${stack.volume}:/data`,
          stack.image,
          "bun",
          "store/backup.ts",
          "snapshot",
          "--db",
          database,
          "--stdout",
        ],
        fd,
      ),
    );
  } catch (error) {
    rmSync(part, { force: true });
    throw error;
  } finally {
    closeSync(fd);
  }
  renameSync(part, outFile);
};

export const countInScratch = (stack: Stack, dir: string): Counts => {
  const spawned = run([
    "docker",
    "run",
    "--rm",
    "-e",
    "HOME=/tmp",
    "-w",
    "/app",
    "-v",
    `${stack.checkout}:/app:ro`,
    "-v",
    `${dir}:/restore:ro`,
    stack.image,
    "bun",
    "store/backup.ts",
    "count",
    "--db",
    "/restore/cards.db",
  ]);
  ok("docker run count", spawned);
  return JSON.parse(spawned.out) as Counts;
};

export const countInVolume = (stack: Stack, database: string): Counts => {
  const spawned = run([
    "docker",
    "run",
    "--rm",
    "-e",
    "HOME=/tmp",
    "-w",
    "/app",
    "-v",
    `${stack.checkout}:/app:ro`,
    "-v",
    `${stack.volume}:/data`,
    stack.image,
    "bun",
    "store/backup.ts",
    "count",
    "--db",
    database,
  ]);
  ok("docker run count", spawned);
  return JSON.parse(spawned.out) as Counts;
};

export const copyFiles = (stack: Stack, into: string): boolean => {
  const name = `cards-backup-files-${process.pid}`;
  ok("docker create", run(["docker", "create", "--name", name, "-v", `${stack.volume}:/data`, stack.image, "true"]));
  try {
    const copied = run(["docker", "cp", `${name}:/data/files`, into]);
    if (copied.code === 0) return true;
    if (/could not find the file|no such file/i.test(copied.said)) return false;
    ok("docker cp", copied);
    return false;
  } finally {
    run(["docker", "rm", "-f", name]);
  }
};

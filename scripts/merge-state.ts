#!/usr/bin/env bun
import path from "node:path";
import { mergeStateFile } from "../lib/server/state-dir";

const from = process.argv[2];
if (!from) {
  console.error("[state] usage: bun scripts/merge-state.ts <state file in the checkout>");
  process.exit(1);
}

try {
  const { to, before, after } = mergeStateFile(path.resolve(from));
  console.log(
    `[state] merged ${from} into ${to}: ${before} became ${after}. The checkout's copy moved into ${to}.merged-<time>`,
  );
  process.exit(0);
} catch (e) {
  console.error(`[state] ${(e as Error).message}`);
  process.exit(1);
}

#!/usr/bin/env bun
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { motionCss } from "../lib/motion";

const out = join(import.meta.dir, "..", "app", "motion.css");
const next = motionCss();
const current = existsSync(out) ? readFileSync(out, "utf8") : null;
if (current !== next) {
  writeFileSync(out, next);
  console.log(`[motion-css] wrote ${out} from lib/motion.ts`);
} else {
  console.log(`[motion-css] ${out} already matches lib/motion.ts`);
}

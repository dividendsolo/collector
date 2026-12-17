#!/usr/bin/env bun
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { motionCss } from "../lib/motion";

const out = join(import.meta.dir, "..", "app", "motion.css");
writeFileSync(out, motionCss());
console.log(`[motion-css] wrote ${out} from lib/motion.ts`);

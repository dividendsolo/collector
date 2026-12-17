import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { SOURCE_NAME, sourceNameFor } from "@/lib/proposal-schema";
import { STATE_DIR } from "./paths";

export const SOURCE_DIR = path.join(STATE_DIR, "proposals");

export class ProposalSourceError extends Error {
  constructor(
    message: string,
    readonly code = 400,
  ) {
    super(message);
    this.name = "ProposalSourceError";
  }
}

const refused = (source: string) => new ProposalSourceError(`"${source}" is not a saved email in ${SOURCE_DIR}`, 400);

const fileIn = (source: string): string | null => {
  const file = path.resolve(STATE_DIR, source);
  return file.startsWith(`${SOURCE_DIR}${path.sep}`) ? file : null;
};

export function writeSource(id: string, text: string): string {
  const name = sourceNameFor(id);
  if (!SOURCE_NAME.test(name)) throw new ProposalSourceError(`"${id}" is not a proposal id`);
  const file = fileIn(name);
  if (!file) throw refused(name);
  mkdirSync(SOURCE_DIR, { recursive: true });
  writeFileSync(file, text, "utf8");
  return name;
}

export function readSource(source: string): string {
  const file = fileIn(source);
  if (!file) throw refused(source);
  try {
    return readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new ProposalSourceError(`nothing is saved at ${source}`, 404);
    throw e;
  }
}

export function removeSource(source: string): boolean {
  const file = fileIn(source);
  if (!file) return false;
  rmSync(file, { force: true });
  return true;
}

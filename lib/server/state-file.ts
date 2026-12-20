import fs from "node:fs";
import path from "node:path";

export class StateFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StateFileError";
  }
}

export type StateFileRead = { found: false } | { found: true; value: unknown };

const realTarget = (file: string) => {
  try {
    return fs.realpathSync(file);
  } catch {
    return file;
  }
};

export function readStateFile(file: string): StateFileRead {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { found: false };
    throw new StateFileError(`${file} could not be read (${(e as Error).message}); nothing was written`);
  }
  try {
    return { found: true, value: JSON.parse(text) };
  } catch (e) {
    throw new StateFileError(
      `${file} does not parse as JSON (${(e as Error).message}); fix it by hand, nothing was written`,
    );
  }
}

export function refuseStateFile(file: string, reason: string): never {
  throw new StateFileError(`${file} ${reason}, nothing was written`);
}

export function saveStateText(file: string, text: string, mode?: number): void {
  const target = realTarget(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode });
  fs.renameSync(tmp, target);
}

export function saveStateFile(file: string, value: unknown): void {
  saveStateText(file, `${JSON.stringify(value, null, 2)}\n`);
}

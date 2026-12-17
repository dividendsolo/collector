import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { S3Client } from "bun";

const REQUIRED = ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ENDPOINT", "R2_BUCKET"] as const;

const DEADLINE_MS = 120_000;

const envFile = (): string => Bun.env.R2_ENV_FILE ?? `${homedir()}/.config/r2-backup.env`;

const loadEnv = (): void => {
  const path = envFile();
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const entry = line.trim();
    if (!entry || entry.startsWith("#") || !entry.includes("=")) continue;
    const at = entry.indexOf("=");
    const name = entry.slice(0, at).trim();
    const value = entry
      .slice(at + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
    if (!Bun.env[name]) Bun.env[name] = value;
  }
};

export const missingKeys = (): string[] => {
  loadEnv();
  return REQUIRED.filter((name) => !Bun.env[name]);
};

let cached: S3Client | undefined;

const client = (): S3Client => {
  if (!cached) {
    const missing = missingKeys();
    if (missing.length) throw new Error(`${missing.join(", ")} not set; put them in ${envFile()}`);
    cached = new S3Client({
      endpoint: Bun.env.R2_ENDPOINT,
      bucket: Bun.env.R2_BUCKET,
      accessKeyId: Bun.env.R2_ACCESS_KEY_ID,
      secretAccessKey: Bun.env.R2_SECRET_ACCESS_KEY,
      region: "auto",
    });
  }
  return cached;
};

const deadline = async <T>(label: string, work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not finish within ${DEADLINE_MS} ms`)), DEADLINE_MS);
  });
  try {
    return await Promise.race([work, expiry]);
  } finally {
    clearTimeout(timer);
  }
};

export const size = async (key: string): Promise<number | undefined> => {
  const page = await deadline(`list ${key}`, client().list({ prefix: key, maxKeys: 1 }));
  return page.contents?.find((object) => object.key === key)?.size;
};

export const put = async (key: string, file: string): Promise<number> => {
  const bytes = statSync(file).size;
  await deadline(`upload ${key}`, client().write(key, Bun.file(file)));
  const landed = await size(key);
  if (landed !== bytes) throw new Error(`${key} landed at ${landed ?? "no"} bytes, expected ${bytes}`);
  return bytes;
};

export const exists = (key: string): Promise<boolean> => deadline(`exists ${key}`, client().exists(key));

export const keys = async (prefix: string): Promise<string[]> => {
  const found: string[] = [];
  let token: string | undefined;
  do {
    const page = await deadline(`list ${prefix}`, client().list({ prefix, maxKeys: 1000, continuationToken: token }));
    for (const object of page.contents ?? []) found.push(object.key);
    token = page.isTruncated ? page.nextContinuationToken : undefined;
  } while (token);
  return found;
};

export const download = (key: string, file: string): Promise<number> =>
  deadline(`download ${key}`, Bun.write(file, client().file(key)));

export const remove = async (key: string): Promise<void> => {
  await deadline(`delete ${key}`, client().delete(key));
};

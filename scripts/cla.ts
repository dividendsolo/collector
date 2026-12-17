import fs from "node:fs";
import { claAllowlistOf, config } from "../lib/server/config";

export const AGREEMENT = "I have read the CLA and I agree.";
export const NEED_SIGNATURE = `Post "${AGREEMENT}" on this pull request to sign CLA.md.`;

export type Signature = {
  login: string;
  id: number;
  pr: number;
  comment: string;
  date: string;
};

export type Author = {
  login: string;
  id: number;
};

export type Comment = {
  body: string;
  html_url: string;
  created_at: string;
  user: Author;
};

const SIGNATURES_PATH = ".github/cla/signatures.json";

const allowlisted = (login: string, allowlist: string[]) => allowlist.includes(login) || login.endsWith("[bot]");

export const mayMerge = (author: Author, signatures: Signature[], allowlist: string[]) =>
  allowlisted(author.login, allowlist) || signatures.some((s) => s.id === author.id);

export const check = (author: Author, signatures: Signature[], allowlist: string[]) =>
  mayMerge(author, signatures, allowlist) ? { ok: true as const } : { ok: false as const, message: NEED_SIGNATURE };

export const signatureFrom = (comment: Comment, author: Author, pr: number): Signature | null =>
  comment.user.login === author.login && comment.body.trim() === AGREEMENT
    ? { login: author.login, id: author.id, pr, comment: comment.html_url, date: comment.created_at }
    : null;

const loadSignatures = (): Signature[] => {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(SIGNATURES_PATH, "utf8"));
    return Array.isArray(parsed) ? (parsed as Signature[]) : [];
  } catch {
    return [];
  }
};

const token = () => process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";

const api = (path: string, init?: RequestInit) => {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token()}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (init?.body) headers["Content-Type"] = "application/json";
  return fetch(`https://api.github.com${path}`, { ...init, headers: { ...headers, ...(init?.headers ?? {}) } });
};

const report = async (message: string, failed: boolean) => {
  if (failed) console.error(`::error::${message}`);
  else console.log(message);
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) fs.appendFileSync(summary, `${message}\n`);
};

type Request = (path: string, init?: RequestInit) => Promise<Response>;

const call = async (request: Request, path: string, init?: RequestInit) => {
  const res = await request(path, init);
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path}: HTTP ${res.status}`);
  return res;
};

const readSignaturesAt = async (request: Request, owner: string, repo: string, ref: string): Promise<Signature[]> => {
  const res = await call(request, `/repos/${owner}/${repo}/contents/${SIGNATURES_PATH}?ref=${encodeURIComponent(ref)}`);
  const file = (await res.json()) as { content: string };
  const parsed: unknown = JSON.parse(Buffer.from(file.content, "base64").toString("utf8"));
  return Array.isArray(parsed) ? (parsed as Signature[]) : [];
};

export const recordAgreement = async (
  request: Request,
  owner: string,
  repo: string,
  signature: Signature,
  branch: string,
  summary: string,
) => {
  const base = `/repos/${owner}/${repo}`;
  const ref = (await (await call(request, `${base}/git/ref/heads/${branch}`)).json()) as { object: { sha: string } };
  const head = ref.object.sha;
  const signatures = await readSignaturesAt(request, owner, repo, head);
  if (signatures.some((s) => s.id === signature.id)) return false;
  const next = [...signatures, signature];
  const commit = (await (await call(request, `${base}/git/commits/${head}`)).json()) as { tree: { sha: string } };
  const blob = (await (
    await call(request, `${base}/git/blobs`, {
      method: "POST",
      body: JSON.stringify({ content: `${JSON.stringify(next, null, 2)}\n`, encoding: "utf-8" }),
    })
  ).json()) as { sha: string };
  const tree = (await (
    await call(request, `${base}/git/trees`, {
      method: "POST",
      body: JSON.stringify({
        base_tree: commit.tree.sha,
        tree: [{ path: SIGNATURES_PATH, mode: "100644", type: "blob", sha: blob.sha }],
      }),
    })
  ).json()) as { sha: string };
  const created = (await (
    await call(request, `${base}/git/commits`, {
      method: "POST",
      body: JSON.stringify({
        message: `CLA: record agreement from ${signature.login}`,
        tree: tree.sha,
        parents: [head],
      }),
    })
  ).json()) as { sha: string };
  await call(request, `${base}/check-runs`, {
    method: "POST",
    body: JSON.stringify({
      name: "cla",
      head_sha: created.sha,
      status: "completed",
      conclusion: "success",
      output: { title: "CLA", summary },
    }),
  });
  await call(request, `${base}/git/refs/heads/${branch}`, {
    method: "PATCH",
    body: JSON.stringify({ sha: created.sha }),
  });
  return true;
};

const postCheck = async (owner: string, repo: string, headSha: string, message: string) => {
  const body = JSON.stringify({
    name: "cla",
    head_sha: headSha,
    status: "completed",
    conclusion: "success",
    output: { title: "CLA", summary: message },
  });
  const res = await api(`/repos/${owner}/${repo}/check-runs`, { method: "POST", body });
  if (!res.ok) throw new Error(`could not post the cla check: HTTP ${res.status}`);
};

const pullAuthor = async (owner: string, repo: string, number: number) => {
  const res = await api(`/repos/${owner}/${repo}/pulls/${number}`);
  if (!res.ok) throw new Error(`could not read pull request ${number}: HTTP ${res.status}`);
  return (await res.json()) as {
    user: Author;
    head: { sha: string };
    base: { repo: { default_branch: string } };
  };
};

const main = async () => {
  const eventName = process.env.GITHUB_EVENT_NAME;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? "").split("/");
  if (!eventPath || !owner || !repo) {
    console.error("GITHUB_EVENT_PATH and GITHUB_REPOSITORY are required");
    process.exit(1);
  }
  const payload = JSON.parse(fs.readFileSync(eventPath, "utf8"));

  if (eventName === "pull_request_target") {
    const author: Author = { login: payload.pull_request.user.login, id: payload.pull_request.user.id };
    const result = check(author, loadSignatures(), claAllowlistOf(config()));
    if (result.ok) {
      await report(`CLA: ${author.login} is covered.`, false);
      return;
    }
    await report(result.message, true);
    process.exit(1);
  }

  if (eventName === "issue_comment") {
    if (!payload.issue?.pull_request) return;
    const number = payload.issue.number as number;
    const pr = await pullAuthor(owner, repo, number);
    const author: Author = { login: pr.user.login, id: pr.user.id };
    const signature = signatureFrom(payload.comment, author, number);
    if (!signature) return;
    const summary = `CLA: ${author.login} agreed in ${signature.comment}.`;
    await recordAgreement(api, owner, repo, signature, pr.base.repo.default_branch, summary);
    await postCheck(owner, repo, pr.head.sha, summary);
    return;
  }

  console.error(`unsupported event: ${eventName}`);
  process.exit(1);
};

if (import.meta.main) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

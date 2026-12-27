"use client";

import { useState } from "react";
import { hasRealMark, isPublicRepo, repoIconUrl, repoInitial, shortRepo } from "@/lib/repo-icon";
import { CardRef } from "./card-link";
import { useLive } from "./data";
import { Dash } from "./ui";

const GITHUB_MARK =
  "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12";

function GitHubMark({ name }: { name: string }) {
  return (
    <span className="repo-github" data-tip-title={name}>
      <svg
        className="repo-mark github analytics-repo-mark card-tip-repo-mark running-repo-mark"
        viewBox="0 0 24 24"
        width={16}
        height={16}
        aria-hidden="true"
      >
        <path fill="currentColor" d={GITHUB_MARK} />
      </svg>
    </span>
  );
}

export function RepoLetter({ repo }: { repo: string }) {
  return (
    <span
      className="repo-mark initial analytics-repo-mark card-tip-repo-mark running-repo-mark"
      aria-hidden="true"
      data-tip-title={shortRepo(repo)}
    >
      {repoInitial(repo)}
    </span>
  );
}

export function RepoName({ repo }: { repo: string }) {
  return <span className="repo-name">{shortRepo(repo)}</span>;
}

export function RepoMark({ repo, missing: failed = false }: { repo: string; missing?: boolean }) {
  const name = shortRepo(repo);
  const [missing, setMissing] = useState(failed);
  const live = useLive();
  if (!hasRealMark(repo)) return <RepoLetter repo={repo} />;
  if (isPublicRepo(repo, live?.state?.public_repos)) return <GitHubMark name={name} />;
  if (missing) return <RepoLetter repo={repo} />;
  return (
    <img
      className="repo-mark analytics-repo-mark card-tip-repo-mark running-repo-mark"
      src={repoIconUrl(repo)}
      alt=""
      data-tip-title={name}
      width={16}
      height={16}
      onError={() => setMissing(true)}
    />
  );
}

export function RepoCard({
  repo,
  number,
  label,
  href,
  missing,
}: {
  repo?: string | null;
  number?: number | null;
  label?: string;
  href?: string;
  missing?: boolean;
}) {
  if (number == null && !repo) return <Dash />;
  return (
    <span className="repo-card running-repo-card">
      {repo ? <RepoMark repo={repo} missing={missing} /> : null}
      {number == null ? null : <CardRef repo={repo} number={number} label={label} href={href} />}
    </span>
  );
}

export const shortRepo = (repo: string) => repo.split("/").pop() ?? repo;

const ICON_ALIAS: Record<string, string> = { "collector-private": "collector" };

export const iconRepo = (repo: string) => ICON_ALIAS[shortRepo(repo)] ?? shortRepo(repo);

export const repoIconUrl = (repo: string) => `/api/repo-icon/${encodeURIComponent(iconRepo(repo))}?v=2`;

export const repoInitial = (repo: string) => shortRepo(repo).charAt(0).toUpperCase();

const NO_MARK_REPOS = new Set(["docket", "pointy"]);

export const hasRealMark = (repo: string) => !NO_MARK_REPOS.has(shortRepo(repo));

export const isPublicRepo = (repo: string, names?: string[]) => (names || []).includes(shortRepo(repo));

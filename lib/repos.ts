export function reposToSave(chosen: Iterable<string>): string[] {
  const repoName = (repo: string) => repo.split("/").pop() ?? repo;
  return [...chosen].sort((a, b) => repoName(a).localeCompare(repoName(b), undefined, { sensitivity: "base" }));
}

const COLLECTOR_ITSELF = /^collector(-private)?$/;

export function liveSite<S extends { url: string }>(
  p: { name?: string; live?: string; homepage?: string },
  services: S[],
  port: () => string,
) {
  if (!p.live && !p.homepage && COLLECTOR_ITSELF.test(p.name ?? ""))
    return { url: `http://localhost:${port()}`, svc: undefined, local: true };
  const url: string = p.live || p.homepage || "";
  const svc = services.find((x) => x.url.replace(/\/$/, "") === url.replace(/\/$/, ""));
  return { url, svc, local: false };
}

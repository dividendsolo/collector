export function reposToSave(chosen: Iterable<string>): string[] {
  const repoName = (repo: string) => repo.split("/").pop() ?? repo;
  return [...chosen].sort((a, b) => repoName(a).localeCompare(repoName(b), undefined, { sensitivity: "base" }));
}

const COLLECTOR_ITSELF = /^collector(-private)?$/;

const nameWords = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

export const siteHost = (url: string) =>
  url
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();

const hasPath = (url: string) => /\/./.test(url.replace(/^[a-z]+:\/\//i, ""));

export function siteForProject<S extends { name?: string; url: string }>(name: string, services: S[]): S | undefined {
  const repo = nameWords(name);
  if (!repo) return undefined;
  const hostNames = (site: S) => {
    const host = siteHost(site.url);
    return [nameWords(host), nameWords(host.split(".")[0])];
  };
  const onHost = services.filter((site) => hostNames(site).includes(repo));
  return (
    services.find((site) => nameWords(site.name ?? "") === repo) ??
    onHost.find((site) => !hasPath(site.url)) ??
    onHost[0]
  );
}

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

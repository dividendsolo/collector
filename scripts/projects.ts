import { siteForProject, siteHost } from "../lib/repos";

const args = process.argv.slice(2);

const valueAfter = (name: string): string => {
  const at = args.indexOf(name);
  return at >= 0 && at + 1 < args.length ? args[at + 1] : "";
};

const words = (text: string) => text.split(/\s+/).filter(Boolean);

const repos = words(valueAfter("--repos"));
const sites = words(valueAfter("--sites")).map((word) => {
  const [name, url] = word.split("|");
  return { name, url: url || name };
});

for (const repo of repos) {
  const site = siteForProject(repo.split("/").pop() ?? repo, sites);
  if (site) process.stdout.write(`${repo}|${siteHost(site.url)}\n`);
}

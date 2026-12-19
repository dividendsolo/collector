import { statusPagesFor } from "../lib/vendor-pages";

const args = process.argv.slice(2);

const valueAfter = (name: string): string => {
  const at = args.indexOf(name);
  return at >= 0 && at + 1 < args.length ? args[at + 1] : "";
};

const words = (text: string) => text.split(/\s+/).filter(Boolean);

const pages = statusPagesFor({
  github: valueAfter("--github") === "yes",
  ai: words(valueAfter("--ai")),
  services: words(valueAfter("--services")),
});

for (const page of pages)
  process.stdout.write(
    `${page.slug}|${page.name}|${page.url}|${page.criticality}|${page.feed ?? ""}|${page.probe ?? ""}\n`,
  );

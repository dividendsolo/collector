import { shortRepo } from "@/lib/repo-icon";
import { Dash } from "./ui";

export function CardRef({
  repo,
  number,
  label,
  href,
}: {
  repo?: string | null;
  number?: number | null;
  label?: string;
  href?: string;
  kind?: string | null;
}) {
  if (number == null) return <Dash />;
  const text = label ?? `#${number}`;
  if (!repo)
    return (
      <span
        className="plain mono card-tip projects-plain running-plain services-plain inbox-mono network-mono running-mono settings-mono crew-card-tip priority-tasks-card-tip running-card-tip"
        tabIndex={0}
        data-card={number}
      >
        {text}
      </span>
    );
  const short = shortRepo(repo);
  const link = href ?? `#/card/${short}/${number}`;
  const external = /^https?:/.test(link);
  return (
    <a
      className="plain mono card-tip projects-plain running-plain services-plain inbox-mono network-mono running-mono settings-mono crew-card-tip priority-tasks-card-tip running-card-tip"
      href={link}
      aria-label={`${repo}#${number}`}
      data-repo={short}
      data-card={number}
      {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
    >
      {text}
    </a>
  );
}

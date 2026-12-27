"use client";

import { briefDay, useBriefs } from "./briefs";
import { Icon, PanelHead } from "./ui";

export interface BriefsPanelProps {
  inbox: any[] | null;
}

const briefHref = (b: { machine: string; file: string }) =>
  `#/briefs/${encodeURIComponent(b.machine)}/${encodeURIComponent(b.file)}`;

export function BriefsPanelView({ inbox }: BriefsPanelProps) {
  const rows = inbox || [];
  const unread = rows.filter((b) => !b.read).length;
  return (
    <section className="panel" id="briefs-panel">
      <PanelHead icon="inbox" title="Briefs">
        <span className={`count${unread ? " hot" : ""}`}>{rows.length}</span>
        <a className="more" href="#/briefs">
          All briefs &rarr;
        </a>
      </PanelHead>
      <div className="alerts">
        {!inbox ? (
          <div className="alert skel-row">
            <span className="skel briefs-skel w2" />
          </div>
        ) : rows.length ? (
          rows.slice(0, 5).map((b) => (
            <div className={`alert${b.read ? "" : " info"}`} key={`${b.machine}/${b.file}`}>
              <Icon name="inbox" />
              <a className="plain row-link" href={briefHref(b)}>
                {b.brief || b.subject || b.file}
              </a>
              <span className="since">{briefDay(b.sent_at)}</span>
            </div>
          ))
        ) : (
          <div className="empty">
            <Icon name="check" />
            No briefs in the inbox.
          </div>
        )}
      </div>
    </section>
  );
}

export function BriefsPanel() {
  const { data } = useBriefs();
  return <BriefsPanelView inbox={data ? data.inbox || [] : null} />;
}

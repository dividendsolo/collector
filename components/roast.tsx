"use client";

import { fullRoastText } from "@/lib/full-roast";
import { useApi } from "./data";
import { Markdown } from "./markdown";
import { Icon, PanelHead } from "./ui";

interface RoastData {
  name?: string;
  url?: string;
  at?: number;
  text?: string;
}

const hostOf = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/+$/, "");

export function RoastPage({ url }: { url: string }) {
  const { data, error } = useApi<RoastData>(`/api/full-roast?url=${encodeURIComponent(url)}`);
  const page = data?.url || url;
  const host = hostOf(page);
  return (
    <div className="page">
      <section className="panel briefs-panel brief-panel roast-panel">
        <PanelHead icon="server" title={data?.name || host}>
          <span className="sub roast-sub">
            <a href={page} target="_blank" rel="noopener">
              {host}
            </a>
            {data?.at ? <span className="when roast-when"> · {fullRoastText(data.at)}</span> : null}
          </span>
          <div className="tools">
            <a className="btn ghost back" href="#/services" title="Back to Services">
              <Icon name="back" />
              Services
            </a>
          </div>
        </PanelHead>
        {error ? (
          <p className="err wide" role="alert">
            {error.message}
          </p>
        ) : null}
        {data?.text ? (
          <Markdown text={data.text} />
        ) : data || error ? null : (
          <div className="sub roast-sub">Reading the teardown…</div>
        )}
      </section>
    </div>
  );
}

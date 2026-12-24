"use client";

import { parseWhatChanged } from "@/lib/what-changed";
import { Markdown, type Ticks } from "./markdown";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function WhatChanged({ text, ticks }: { text: string; ticks?: Ticks }) {
  const brief = parseWhatChanged(text);
  if (!brief) return <Markdown text={text} ticks={ticks} />;
  return (
    <div className="wc">
      <header className="wc-head">
        <p className="wc-period">{brief.period}</p>
        <h2 className="wc-title">What changed this week</h2>
        <p className="wc-lede">
          {brief.summary ? `${capital(brief.summary)}. ` : ""}Here is what a customer will notice in each app.
        </p>
      </header>
      {brief.apps.map((app) => (
        <section className="wc-app" key={app.name}>
          <h3>
            {app.url ? (
              <a href={app.url} target="_blank" rel="noopener noreferrer">
                {app.name}
              </a>
            ) : (
              app.name
            )}
          </h3>
          {app.notice.length ? (
            <ul>
              {app.notice.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          ) : null}
          {app.hood ? <p className="wc-hood">Fixes and upkeep: {app.hood}</p> : null}
        </section>
      ))}
      {brief.services?.map((service) => (
        <section className="wc-app wc-service" key={service.name}>
          <h3>
            {service.url ? (
              <a href={service.url} target="_blank" rel="noopener noreferrer">
                {service.name}
              </a>
            ) : (
              service.name
            )}
          </h3>
          {service.notice.length ? (
            <ul>
              {service.notice.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      {brief.quiet ? <p className="wc-quiet">No changes this week: {brief.quiet}.</p> : null}
    </div>
  );
}

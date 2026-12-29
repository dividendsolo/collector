"use client";

import { briefImageUrl, type ChangedImage, parseWhatChanged } from "@/lib/what-changed";
import { Markdown, type Ticks } from "./markdown";

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Shots({
  images,
  machine,
  file,
}: {
  images: ChangedImage[] | undefined;
  machine: string | undefined;
  file: string | undefined;
}) {
  if (!images?.length) return null;
  return (
    <span className="wc-shots">
      {images.map((image) => {
        const src = briefImageUrl(machine, file, image.index);
        return (
          <a
            className="wc-shot"
            key={`${image.index}-${image.label}`}
            href={src}
            target="_blank"
            rel="noopener noreferrer"
            title={`${image.label} full size`}
          >
            <img src={src} alt={image.label} loading="lazy" decoding="async" />
            <span className="wc-shot-label">{image.label}</span>
          </a>
        );
      })}
    </span>
  );
}

const CutOff = () => (
  <p className="wc-cutoff" role="status">
    This brief is cut off before the end; the rest did not fit in one read.
  </p>
);

export function WhatChanged({
  text,
  ticks,
  truncated,
  machine,
  file,
}: {
  text: string;
  ticks?: Ticks;
  truncated?: boolean;
  machine?: string;
  file?: string;
}) {
  const brief = parseWhatChanged(text);
  if (!brief)
    return (
      <>
        <Markdown text={text} ticks={ticks} brief={machine && file ? { machine, file } : undefined} />
        {truncated ? <CutOff /> : null}
      </>
    );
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
                <li key={i}>
                  {item}
                  <Shots
                    images={(app.images || []).filter((image) => image.item === i)}
                    machine={machine}
                    file={file}
                  />
                </li>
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
                <li key={i}>
                  {item}
                  <Shots
                    images={(service.images || []).filter((image) => image.item === i)}
                    machine={machine}
                    file={file}
                  />
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
      {brief.quiet ? <p className="wc-quiet">No changes this week: {brief.quiet}.</p> : null}
      {truncated ? <CutOff /> : null}
    </div>
  );
}

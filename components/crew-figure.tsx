"use client";

import type { ReactNode } from "react";

const Eyes = () => (
  <>
    <circle className="crew-eye crew-accent" cx="7.6" cy="12.6" r="1.4" />
    <circle className="crew-eye crew-accent" cx="13.4" cy="12.6" r="1.4" />
  </>
);

function Droid({
  job,
  x = 0,
  face,
  gear,
  work,
}: {
  job: string;
  x?: number;
  face: ReactNode;
  gear?: ReactNode;
  work?: ReactNode;
}) {
  return (
    <svg className={`crew-art crew-art-${job}`} viewBox="0 0 36 36" aria-hidden="true">
      <g transform={x ? `translate(${x} 0)` : undefined}>
        <rect className="crew-head" x="3.5" y="8" width="14" height="9.5" rx="3.5" />
        <path className="crew-neck" d="M10.5 17.5V19" />
        {face}
        {gear}
        <rect className="crew-body" x="2.5" y="19" width="16" height="12" rx="4.5" />
        <path className="crew-legs" d="M7 31v3M15 31v3" />
        {work ? <path className="crew-arm" d="M18.5 22.5h4" /> : null}
      </g>
      {work}
    </svg>
  );
}

export const BuilderFigure = () => (
  <Droid
    job="builder"
    face={<Eyes />}
    gear={
      <>
        <path className="crew-hat crew-accent" d="M4 8.3a6.6 6.6 0 0 1 13.2 0Z" />
        <path className="crew-brim" d="M1.6 8.6h18" />
      </>
    }
    work={
      <>
        <path className="crew-ground" d="M20.5 31.5h14" />
        <rect className="crew-b1" x="22.5" y="27.5" width="10" height="3.6" rx="1" />
        <rect className="crew-b2" x="22.5" y="23.3" width="10" height="3.6" rx="1" />
        <rect className="crew-b3" x="22.5" y="19.1" width="10" height="3.6" rx="1" />
      </>
    }
  />
);

export const VerifyFigure = () => (
  <Droid
    job="verify"
    face={
      <>
        <circle className="crew-lens crew-gear" cx="10.5" cy="12.5" r="3.1" />
        <path className="crew-lens crew-gear" d="m13 15 2.6 2.6" />
      </>
    }
    work={
      <>
        <rect className="crew-work" x="23.5" y="8" width="11" height="24" rx="2" />
        <rect className="crew-scan" x="24.5" y="9" width="9" height="1.8" rx="0.9" />
      </>
    }
  />
);

export const ReviewerFigure = () => (
  <Droid
    job="review"
    face={
      <g className="crew-glasses crew-gear">
        <circle cx="7.4" cy="12.6" r="2.2" />
        <circle cx="14.2" cy="12.6" r="2.2" />
        <path d="M9.6 12.6h2.4" />
      </g>
    }
    work={
      <>
        <rect className="crew-page" x="23.5" y="8" width="11" height="24" rx="2" />
        <path className="crew-line" d="M26 13.5h6" />
        <path className="crew-line" d="M26 17.5h6" />
        <path className="crew-line" d="M26 21.5h6" />
        <rect className="crew-read" x="25" y="11.4" width="7" height="2.4" rx="1.2" />
      </>
    }
  />
);

export const ForemanFigure = () => (
  <Droid
    job="foreman"
    x={7}
    face={<rect className="crew-visor crew-accent" x="6.4" y="11.6" width="8.2" height="1.9" rx="0.95" />}
    gear={
      <>
        <path className="crew-cap crew-accent" d="M4.4 8.3a6.3 5 0 0 1 12.6 0Z" />
        <path className="crew-peak" d="M2.4 8.6h10.2" />
        <path className="crew-badge crew-accent" d="M10.5 21.4 12.5 23.5 10.5 25.6 8.5 23.5Z" />
      </>
    }
  />
);

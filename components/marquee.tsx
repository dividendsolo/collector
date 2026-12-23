"use client";

import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from "react";

const MARQUEE_GAP = 24;
const MARQUEE_SPEED = 30;

export function Marquee({
  label,
  children,
  nativeTitle = true,
}: {
  label: string;
  children: ReactNode;
  nativeTitle?: boolean;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const one = useRef<HTMLSpanElement>(null);
  const [loop, setLoop] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    const text = one.current;
    if (!el || !text) return;
    const measure = () => {
      const width = text.scrollWidth - (el.classList.contains("overflow") ? MARQUEE_GAP : 0);
      setLoop(width > el.clientWidth ? Math.ceil(width + MARQUEE_GAP) : 0);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    watch.observe(text);
    let live = true;
    document.fonts?.ready.then(() => {
      if (live) measure();
    });
    return () => {
      live = false;
      watch.disconnect();
    };
  }, []);
  return (
    <span
      ref={box}
      className={loop ? "marquee overflow" : "marquee"}
      title={loop && nativeTitle ? label : undefined}
      style={
        loop
          ? ({
              "--marquee-shift": `-${loop}px`,
              "--marquee-time": `${Math.round((loop / MARQUEE_SPEED) * 1000)}ms`,
              "--marquee-gap": `${MARQUEE_GAP}px`,
            } as CSSProperties)
          : undefined
      }
    >
      <span className="marquee-track">
        <span ref={one} className="marquee-item">
          {children}
        </span>
        {loop ? (
          <span className="marquee-item" aria-hidden="true" inert>
            {children}
          </span>
        ) : null}
      </span>
    </span>
  );
}

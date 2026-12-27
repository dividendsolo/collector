"use client";

import { useEffect, useRef, useState } from "react";
import { type WeekRead, weekAlt, weekCard } from "@/lib/week";
import { useApi } from "./data";
import { PanelHead } from "./ui";
import { drawWeekCard, WEEK_FONTS, WEEK_HEIGHT, WEEK_WIDTH, weekTokens } from "./week-image";

const blobOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob | null>((done) => {
    canvas.toBlob(done, "image/png");
  });

export function WeekPage() {
  const { data, error } = useApi<WeekRead>("/api/week");
  const ref = useRef<HTMLCanvasElement | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [drawn, setDrawn] = useState(false);
  const [copied, setCopied] = useState(false);
  const [why, setWhy] = useState("");
  const card = data && !data.error ? weekCard(data) : null;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !data || data.error) return;
    let live = true;
    const paint = async () => {
      await Promise.all(WEEK_FONTS.map((f) => document.fonts.load(f).catch(() => [])));
      if (!live) return;
      drawWeekCard(canvas, weekCard(data), weekTokens(document.documentElement));
      setDrawn(true);
    };
    paint();
    return () => {
      live = false;
    };
  }, [data]);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const copy = async () => {
    const canvas = ref.current;
    if (!canvas) return;
    setWhy("");
    try {
      const blob = await blobOf(canvas);
      if (!blob) throw new Error("the image did not render");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopied(true);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      setWhy((e as Error).message);
    }
  };

  const download = async () => {
    const canvas = ref.current;
    if (!canvas || !card) return;
    setWhy("");
    const blob = await blobOf(canvas);
    if (!blob) {
      setWhy("the image did not render");
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `week-in-code-${card.key}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const failed = error ? String(error.message) : data?.error;

  return (
    <div className="page">
      <section className="panel">
        <PanelHead icon="activity" title="Week in code" />
        <p className="sub an-note">
          Monday to Sunday of the week just gone, from the Work panel&apos;s own GitHub reads. Nothing posts to X: the
          image is yours to post.
        </p>
        {!data && !error ? (
          <figure className="an-chart">
            <div className="skel" style={{ height: 320 }} />
          </figure>
        ) : failed ? (
          <p className="sub an-note" role="alert">
            Could not read the week: {failed}
          </p>
        ) : (
          <figure className="an-chart">
            <canvas
              ref={ref}
              width={WEEK_WIDTH}
              height={WEEK_HEIGHT}
              role="img"
              aria-label={card ? weekAlt(card) : "Week in code"}
            />
            <div className="week-actions">
              <button className="btn primary" type="button" onClick={copy} disabled={!drawn}>
                {copied ? <span className="swap">Copied</span> : "Copy image"}
              </button>
              <button className="btn" type="button" onClick={download} disabled={!drawn}>
                Download PNG
              </button>
              {why ? <span className="week-why">{why}</span> : null}
            </div>
          </figure>
        )}
      </section>
    </div>
  );
}

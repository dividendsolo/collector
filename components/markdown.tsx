"use client";

import { Fragment, type MouseEvent, type ReactNode } from "react";
import { type Align, type Block, type Part, parseMarkdown } from "@/lib/markdown";

const BUTTONS: Record<string, string> = {
  "Reply on X": "btn primary markdown-btn",
  "Open the post": "btn markdown-btn",
};

const textOf = (parts: Part[]): string => parts.map((p) => (p.kind === "text" ? p.text : "")).join("");

const openX = (e: MouseEvent<HTMLAnchorElement>) => {
  const a = e.currentTarget;
  if (!a.dataset.openX || e.metaKey || e.ctrlKey || e.shiftKey || location.hostname.endsWith(".ts.net")) return;
  e.preventDefault();
  void fetch("/api/open-x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ url: a.href }),
  })
    .then(async (r) => {
      if (!r.ok) alert(((await r.json().catch(() => ({}))) as { why?: string }).why || `HTTP ${r.status}`);
    })
    .catch((err: Error) => alert(err.message));
};

const Inline = ({ parts }: { parts: Part[] }) => (
  <>
    {parts.map((p, i) => {
      if (p.kind === "text") return <Fragment key={i}>{p.text}</Fragment>;
      if (p.kind === "break") return <br key={i} />;
      if (p.kind === "code") return <code key={i}>{p.text}</code>;
      if (p.kind === "image") return <img key={i} src={p.src} alt={p.alt} loading="lazy" decoding="async" />;
      if (p.kind === "link")
        return (
          <a
            key={i}
            className={BUTTONS[textOf(p.parts)]}
            data-open-x={textOf(p.parts) === "Reply on X" || undefined}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={openX}
          >
            <Inline parts={p.parts} />
          </a>
        );
      return p.kind === "bold" ? (
        <strong key={i}>
          <Inline parts={p.parts} />
        </strong>
      ) : (
        <em key={i}>
          <Inline parts={p.parts} />
        </em>
      );
    })}
  </>
);

const align = (a: Align) => (a ? { textAlign: a } : undefined);

const Table = ({ block }: { block: Extract<Block, { kind: "table" }> }) => (
  <div className="wrap">
    <table>
      <thead>
        <tr>
          {block.head.map((cell, j) => (
            <th key={j} style={align(block.align[j])}>
              <Inline parts={cell} />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {block.rows.map((row, i) => (
          <tr key={i}>
            {block.head.map((_, j) => (
              <td key={j} style={align(block.align[j])}>
                <Inline parts={row[j] || []} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export interface Ticks {
  done: number[];
  onTick: (item: number, done: boolean) => void;
}

const TickItem = ({ n, number, ticks, children }: { n: number; number: number; ticks: Ticks; children: ReactNode }) => {
  const done = ticks.done.includes(n);
  return (
    <li className={done ? "done" : undefined}>
      <input
        type="checkbox"
        className="tick"
        checked={done}
        aria-label={`Done: item ${n + 1}`}
        onChange={(e) => ticks.onTick(n, e.currentTarget.checked)}
      />
      <span className="tick-n">{number}.</span>
      <div className="tick-body">{children}</div>
    </li>
  );
};

function BlockView({ block, ticks, first }: { block: Block; ticks?: Ticks; first: number }) {
  if (block.kind === "heading") {
    if (block.level === 1)
      return (
        <h1>
          <Inline parts={block.parts} />
        </h1>
      );
    if (block.level === 2)
      return (
        <h2>
          <Inline parts={block.parts} />
        </h2>
      );
    return (
      <h3>
        <Inline parts={block.parts} />
      </h3>
    );
  }
  if (block.kind === "paragraph")
    return (
      <p>
        <Inline parts={block.parts} />
      </p>
    );
  if (block.kind === "code")
    return (
      <pre>
        <code>{block.text}</code>
      </pre>
    );
  if (block.kind === "rule") return <hr />;
  if (block.kind === "table") return <Table block={block} />;
  const List = block.ordered ? "ol" : "ul";
  if (block.ordered && ticks)
    return (
      <ol start={block.start} className="ticks">
        {block.items.map((item, i) => (
          <TickItem key={i} n={first + i} number={(block.start ?? 1) + i} ticks={ticks}>
            <Inline parts={item} />
          </TickItem>
        ))}
      </ol>
    );
  return (
    <List start={block.start}>
      {block.items.map((item, i) => (
        <li key={i}>
          <Inline parts={item} />
        </li>
      ))}
    </List>
  );
}

const firstItems = (blocks: Block[]) => {
  let n = 0;
  return blocks.map((b) => {
    const at = n;
    if (b.kind === "list" && b.ordered) n += b.items.length;
    return at;
  });
};

export function Markdown({ text, ticks }: { text: string; ticks?: Ticks }) {
  const blocks = parseMarkdown(text);
  const first = firstItems(blocks);
  return (
    <div className="brief-body store-card-brief-body">
      {blocks.map((block, i) => (
        <BlockView key={i} block={block} ticks={ticks} first={first[i]} />
      ))}
    </div>
  );
}

"use client";

import { createContext, Fragment, type MouseEvent, type ReactNode, useContext } from "react";
import { type Align, type Block, type Part, parseMarkdown } from "@/lib/markdown";

const REPLY = /^Reply (on X|with \d+(st|nd|rd|th) roast)$/;

const buttonClass = (label: string): string | undefined => {
  if (REPLY.test(label)) return "btn primary markdown-btn";
  return label === "Open the post" ? "btn markdown-btn" : undefined;
};

export interface BriefRef {
  machine: string;
  file: string;
}

const InBrief = createContext<BriefRef | undefined>(undefined);

const textOf = (parts: Part[]): string => parts.map((p) => (p.kind === "text" ? p.text : "")).join("");

const send = (path: string, body: unknown) =>
  void fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  })
    .then(async (r) => {
      if (!r.ok) alert(((await r.json().catch(() => ({}))) as { why?: string }).why || `HTTP ${r.status}`);
    })
    .catch((err: Error) => alert(err.message));

const openX = (e: MouseEvent<HTMLAnchorElement>, brief: BriefRef | undefined) => {
  const a = e.currentTarget;
  if (!a.dataset.openX) return;
  if (brief) send("/api/x-replies", { ...brief, url: a.href });
  if (e.metaKey || e.ctrlKey || e.shiftKey || location.hostname.endsWith(".ts.net")) return;
  e.preventDefault();
  send("/api/open-x", { url: a.href });
};

const PartLink = ({ part }: { part: Extract<Part, { kind: "link" }> }) => {
  const brief = useContext(InBrief);
  const label = textOf(part.parts);
  return (
    <a
      className={buttonClass(label)}
      data-open-x={REPLY.test(label) || undefined}
      href={part.href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => openX(e, brief)}
    >
      <Inline parts={part.parts} />
    </a>
  );
};

const Inline = ({ parts }: { parts: Part[] }) => (
  <>
    {parts.map((p, i) => {
      if (p.kind === "text") return <Fragment key={i}>{p.text}</Fragment>;
      if (p.kind === "break") return <br key={i} />;
      if (p.kind === "code") return <code key={i}>{p.text}</code>;
      if (p.kind === "image") return <img key={i} src={p.src} alt={p.alt} loading="lazy" decoding="async" />;
      if (p.kind === "link") return <PartLink key={i} part={p} />;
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

export function Markdown({ text, ticks, brief }: { text: string; ticks?: Ticks; brief?: BriefRef }) {
  const blocks = parseMarkdown(text);
  const first = firstItems(blocks);
  return (
    <InBrief value={brief}>
      <div className="brief-body store-card-brief-body">
        {blocks.map((block, i) => (
          <BlockView key={i} block={block} ticks={ticks} first={first[i]} />
        ))}
      </div>
    </InBrief>
  );
}

import Link from "next/link";
import { Fragment, useEffect, useId, useRef, useState } from "react";

import type { MarkdownBlock, MarkdownInline, MarkdownRow } from "../features/learning/markdownReader";

type Props = {
  blocks: readonly MarkdownBlock[];
  language?: string;
};

export default function MarkdownDocument({ blocks, language }: Props) {
  const article = useRef<HTMLElement>(null);

  // On direct or cross-document navigation Next may scroll before the
  // Markdown arrives. Never pull focus back from a reader using the menu.
  useEffect(() => {
    if (!location.hash || document.activeElement !== document.body) return;
    let name;
    try { name = decodeURIComponent(location.hash.slice(1)); }
    catch { return; }
    const heading = document.getElementById(name)?.closest<HTMLElement>("h1,h2,h3,h4");
    if (heading && article.current?.contains(heading)) {
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: "start" });
    }
  }, [blocks]);

  return <article ref={article} className="markdown-document" lang={language}>{blocks.map(renderBlock)}</article>;
}

function renderBlock(block: MarkdownBlock) {
  const key = `${block.kind}-${block.endLine}`;
  switch (block.kind) {
    case "heading": {
      const Heading = `h${block.level}` as const;
      const content = renderInline(block.content);
      return <Heading key={key} id={block.id} tabIndex={-1}>
        {block.alias ? <span id={block.alias} tabIndex={-1}>{content}</span> : content}
      </Heading>;
    }
    case "list": {
      const items = block.items.map((item, i) => <li key={i}>{renderInline(item)}</li>);
      return block.start === undefined ? <ul key={key}>{items}</ul> : <ol key={key} start={block.start}>{items}</ol>;
    }
    case "paragraph":
      return <p key={key}>{renderInline(block.content)}</p>;
    case "code":
      return <pre key={key}><code data-language={block.language}>{block.text}</code></pre>;
    case "table":
      return <MarkdownTable key={key} headers={block.headers} rows={block.rows} />;
  }
}

function linkLabel(text: string) {
  const code = text.match(/^`([^`]+)`$/);
  return code ? <code>{code[1]}</code> : text;
}

function renderInline(parts: MarkdownInline[]): React.ReactNode {
  return parts.map((part, index) => {
    switch (part.kind) {
      case "external":
      case "asset":
        return <a key={index} href={part.href} target="_blank" rel="noreferrer">{linkLabel(part.text)}</a>;
      case "reference":
        return <SourceReference key={index} text={part.text} path={part.path} />;
      case "fragment":
        return <a key={index} href={part.href}>{linkLabel(part.text)}</a>;
      case "document":
        return <Link key={index} href={part.href}>{linkLabel(part.text)}</Link>;
      case "code":
        return <code key={index}>{part.text}</code>;
      case "strong":
        return <strong key={index}>{part.children ? renderInline(part.children) : part.text}</strong>;
      case "text":
        return <Fragment key={index}>{part.text}</Fragment>;
    }
  });
}

// Only the newly revealed path should scroll. Keep keyboard focus on the
// control and leave an open reference alone when the workspace rerenders.
function revealPath(node: HTMLElement | null) {
  node?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function SourceReference({ text, path }: { text: string; path: string }) {
  const [open, setOpen] = useState(false);
  const label = text.replace(/^`([^`]+)`$/, "$1");
  if (label === path) return <code dir="ltr">{path}</code>;
  return <>
    <button type="button" className="document-reference" title={path} aria-expanded={open}
      onClick={() => setOpen(!open)}>
      {linkLabel(text)}<span aria-hidden="true">{open ? " ▾" : " ▸"}</span>
    </button>
    {open && <> <code ref={revealPath} dir="ltr">{path}</code></>}
  </>;
}

type TableProps = { headers: MarkdownRow; rows: MarkdownRow[] };

function MarkdownTable({ headers, rows }: TableProps) {
  const headerId = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const box = wrapper.current;
    if (!box?.firstElementChild) return;
    // Text zoom can widen the table without changing the surrounding column.
    const observer = new ResizeObserver(() => setScrollable(box.scrollWidth > box.clientWidth));
    observer.observe(box);
    observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="markdown-table" ref={wrapper} tabIndex={scrollable ? 0 : -1}
      role={scrollable ? "group" : undefined} aria-labelledby={scrollable ? headerId : undefined}>
      <table>
        <thead><tr id={headerId}>{headers.map((cell, i) =>
          <th key={i} scope="col">{renderInline(cell)}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={i}>{row.map((cell, j) => <td key={j}>{renderInline(cell)}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

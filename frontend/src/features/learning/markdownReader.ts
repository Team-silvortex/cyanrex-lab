import type { Locale } from "../../i18n/localeRegistry";

export type Chapter = { id: string; label: string };

export type MarkdownInline =
  | { kind: "text" | "code"; text: string }
  | { kind: "strong"; text: string; children?: MarkdownInline[] }
  | { kind: "reference"; text: string; path: string }
  | { kind: "external" | "fragment" | "document" | "asset"; text: string; href: string };

export type MarkdownRow = MarkdownInline[][];

export type MarkdownBlock = { endLine: number } & (
  | { kind: "heading"; level: 1 | 2 | 3 | 4; id?: string; alias?: string; content: MarkdownInline[] }
  | { kind: "paragraph"; content: MarkdownInline[] }
  | { kind: "list"; start?: number; items: MarkdownInline[][] }
  | { kind: "code"; language: string; text: string }
  | { kind: "table"; headers: MarkdownRow; rows: MarkdownRow[] }
);

const orderedItem = /^\s*\d+\.\s+(.*)$/;
const bulletItem = /^\s*[-*]\s+(.*)$/;
const chapterAlias = /^<a id="([a-zA-Z][\w-]*)"><\/a>$/;

// The published guides use named HTTP(S) citations. Keep unsupported syntax
// visible and leave examples intact, including an unfinished last fence.
function extractCitations(lines: string[]) {
  const references = new Map<string, string>();
  let fenced = false;
  for (const [index, line] of lines.entries()) {
    if (line.startsWith("```")) fenced = !fenced;
    // Definitions form a standalone block. A soft line break can be inside
    // inline code, so never remove a line from the middle of a paragraph.
    if (fenced || (index > 0 && lines[index - 1].trim())) continue;
    const match = line.match(/^ {0,3}\[([\w-]+)\]:[ \t]+(https?:\/\/[^\s<>]+)[ \t]*$/);
    if (!match) continue;
    const id = match[1].toLowerCase();
    if (!references.has(id)) references.set(id, match[2]);
    lines[index] = "";
  }
  return references;
}

// This is the reader's Markdown subset. Build the outline as headings are
// consumed so links and chapters share the same document-wide ID allocation.
export function parseMarkdownDocument(markdown: string, currentSlug: string, pinnedLanguage?: Locale) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  const chapters: Chapter[] = [];
  const ids = new Set(["__next", "main-content", "workspace-navigation"]);
  const context = { currentSlug, pinnedLanguage, references: extractCitations(lines) };
  const inline = (text: string) => inlineMarkdown(text, context);
  let alias: string | undefined;
  let index = 0;

  // Consume a paragraph or a list item without restarting at a soft break.
  function readWrappedText(first: string) {
    const text = [first.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !startsBlock(lines, index)) {
      text.push(lines[index].trim());
      index += 1;
    }
    return inline(text.join(" "));
  }

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    // Only these standalone, language-independent aliases have special
    // meaning. Any other embedded HTML stays literal text.
    const anchor = line.match(chapterAlias);
    if (anchor && !ids.has(anchor[1])) {
      alias = anchor[1];
      index += 1;
      continue;
    }

    const heading = line.match(/^(#{1,4})\s+(.+?)(?:\s+#+)?\s*$/);
    if (heading) {
      const level = heading[1].length as 1 | 2 | 3 | 4;
      const content = inline(heading[2]);
      const label = content.map(part => part.text).join("").replace(/\*\*|`/g, "");
      const id = headingId(label, ids);
      if (id && level === 2) chapters.push({ id, label });
      if (alias === id) alias = undefined;
      if (alias) ids.add(alias);
      index += 1;
      blocks.push({ kind: "heading", endLine: index, level, id, alias, content });
      alias = undefined;
      continue;
    }
    alias = undefined;

    if (line.startsWith("```")) {
      const language = line.slice(3).trim();
      const start = ++index;
      while (index < lines.length && !lines[index].startsWith("```")) index += 1;
      const text = lines.slice(start, index).join("\n");
      if (index < lines.length) index += 1;
      blocks.push({ kind: "code", endLine: index, language, text });
      continue;
    }

    if (isTableHeader(lines, index)) {
      const headers = tableCells(line).map(inline);
      const rows: MarkdownRow[] = [];
      index += 2;
      while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index])) {
        rows.push(tableCells(lines[index]).map(inline));
        index += 1;
      }
      blocks.push({ kind: "table", endLine: index, headers, rows });
      continue;
    }

    const ordered = orderedItem.test(line);
    if (ordered || bulletItem.test(line)) {
      const start = ordered ? Number.parseInt(line, 10) : undefined;
      const pattern = ordered ? orderedItem : bulletItem;
      const items: MarkdownInline[][] = [];
      while (index < lines.length) {
        const item = lines[index].match(pattern);
        if (!item) break;
        items.push(readWrappedText(item[1]));
      }
      blocks.push({ kind: "list", endLine: index, start, items });
      continue;
    }

    const content = readWrappedText(line);
    blocks.push({ kind: "paragraph", endLine: index, content });
  }
  return { blocks, chapters };
}

// Match the course link checker's Unicode and duplicate heading convention.
function headingId(text: string, used: Set<string>) {
  const base = text.replace(/<[^>]*>/g, "")
    .toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, "").replace(/\s/g, "-");
  if (!base) return;
  let id = base;
  for (let i = 1; used.has(id); i++) id = `${base}-${i}`;
  used.add(id);
  return id;
}

// Labels may contain a bracketed filename component. Code is always literal.
// Strong spans exclude '*' in their contents, so parsing inside one cannot nest further.
const inlineLink = /\[((?:[^\[\]]|\[[^\[\]]*\])+)\](?:\(([^)]+)\)|\[([\w-]+)\](?!\())/;
const inlineToken = [inlineLink, /`([^`]+)`/, /\*\*([^*]+)\*\*/].map(part => part.source).join("|");
type InlineContext = { currentSlug: string; pinnedLanguage?: Locale; references: ReadonlyMap<string, string> };

function inlineMarkdown(text: string, context: InlineContext): MarkdownInline[] {
  const parts: MarkdownInline[] = [];
  const tokens = new RegExp(inlineToken, "g");
  let offset = 0, match;
  while ((match = tokens.exec(text))) {
    const [token, label, href, reference, code, strong] = match;
    const target = reference ? context.references.get(reference.toLowerCase()) : href;
    if (reference && !target) {
      // In [tag][June][list] the second bracket can start a real citation.
      tokens.lastIndex = match.index + label.length + 2;
      continue;
    }
    if (match.index > offset) parts.push({ kind: "text", text: text.slice(offset, match.index) });
    if (target) parts.push(resolveDocLink(label, context.currentSlug, target, context.pinnedLanguage));
    else if (code) parts.push({ kind: "code", text: code });
    else if (strong.includes("[") || strong.includes("`")) {
      const children = inlineMarkdown(strong, context);
      parts.push({ kind: "strong", text: children.map(child => child.text).join(""), children });
    } else parts.push({ kind: "strong", text: strong });
    offset = match.index + token.length;
  }
  if (offset < text.length) parts.push({ kind: "text", text: text.slice(offset) });
  return parts;
}

function resolveDocLink(text: string, currentSlug: string, target: string, pinnedLanguage?: Locale): MarkdownInline {
  if (/^https?:\/\//.test(target)) return { kind: "external", text, href: target };
  if (target.startsWith("#")) return { kind: "fragment", text, href: target };
  const clean = target.split("#", 1)[0];
  const fragment = target.slice(clean.length);
  // Resolve from docs/<language>/, retaining the two distinct parent levels.
  // An empty language follows the workspace locale on ordinary article links.
  const base = ["docs", pinnedLanguage ?? "", ...currentSlug.split("/").slice(0, -1)];
  for (const segment of clean.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (!base.length) return { kind: "reference", text, path: target };
      base.pop();
    } else base.push(segment);
  }
  if (base[0] === "docs") {
    const path = base.slice(1).filter(Boolean).join("/");
    if (base.length === 2 && /^[a-z0-9-]+\.json$/i.test(path)) {
      return { kind: "asset", text, href: `/course/${path}${fragment}` };
    }
    const slug = path.replace(/\.md$/, "");
    if (/^[a-z0-9-]+(?:\/[a-z0-9-]+)*$/i.test(slug) && !clean.endsWith("/")) {
      return { kind: "document", text, href: `/learn/${slug}${fragment}` };
    }
  }
  // Source references do not imply that any repository host is available.
  const path = base.filter(Boolean).join("/") + (clean.endsWith("/") ? "/" : "") + fragment;
  return { kind: "reference", text, path };
}

function startsBlock(lines: string[], index: number): boolean {
  const line = lines[index];
  return /^(#{1,4})\s+/.test(line) || line.startsWith("```")
    || chapterAlias.test(line) || bulletItem.test(line) || orderedItem.test(line) || isTableHeader(lines, index);
}

function isTableHeader(lines: string[], index: number): boolean {
  return /^\s*\|.*\|\s*$/.test(lines[index] ?? "")
    && /^\s*\|(?:\s*:?-+:?\s*\|)+\s*$/.test(lines[index + 1] ?? "");
}

function tableCells(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim());
}

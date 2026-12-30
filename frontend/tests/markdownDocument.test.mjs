import assert from "node:assert/strict";
import test from "node:test";
import { parseMarkdownDocument } from "../src/features/learning/markdownReader.ts";

const slug = "clubs/meetings/notes.md";

test("the chapter list uses the same Unicode and duplicate IDs as the rendered headings", () => {
  const { blocks, chapters } = parseMarkdownDocument([
    "# 读书会", "## **读书会** ##", "### 读书会", "#### 目录", "## [读书会](club.md)",
    "## Café `六月`", "## !!!", "## Main Content", "## workspace-navigation", "## __next",
  ].join("\r\n"), slug);
  assert.deepEqual(blocks.map(heading => [heading.level, heading.id]), [
    [1, "读书会"], [2, "读书会-1"], [3, "读书会-2"], [4, "目录"], [2, "读书会-3"],
    [2, "café-六月"], [2, undefined], [2, "main-content-1"], [2, "workspace-navigation-1"], [2, "__next-1"],
  ]);
  assert.deepEqual(chapters.map(chapter => chapter.id), blocks.filter(b => b.level === 2 && b.id).map(b => b.id));
  assert.deepEqual(chapters.map(chapter => chapter.label), [
    "读书会", "读书会", "Café 六月", "Main Content", "workspace-navigation", "__next",
  ]);
  assert.deepEqual(blocks[4].content, [{ kind: "document", text: "读书会", href: "/learn/clubs/meetings/club" }]);
});

test("literal aliases belong to the next heading and share its ID namespace", () => {
  const { blocks, chapters } = parseMarkdownDocument([
    '<a id="spring"></a>', "", "## 春季", "## Spring", '<a id="autumn"></a>', "## Autumn",
    '<a id="summer"></a>', "A paragraph.", "## Summer",
    '<a id="main-content"></a>', "## Winter", '<a id="notes" class="extra"></a>', "## Notes",
  ].join("\n"), slug);
  assert.deepEqual(blocks.filter(b => b.kind === "heading").map(b => [b.id, b.alias]), [
    ["春季", "spring"], ["spring-1", undefined], ["autumn", undefined], ["summer", undefined],
    ["winter", undefined], ["notes", undefined],
  ]);
  assert.deepEqual(chapters[0], { id: "春季", label: "春季" });
  assert.deepEqual(blocks.filter(b => b.kind === "paragraph").map(b => b.content[0].text), [
    "A paragraph.", '<a id="main-content"></a>', '<a id="notes" class="extra"></a>',
  ]);
});

test("a standalone chapter alias ends wrapped prose or a list even without an empty line", () => {
  for (const before of ["Community meeting", "- Community meeting", "1. Community meeting"]) {
    const { blocks, chapters } = parseMarkdownDocument(
      before + '\ncontinues on Tuesday\n<a id="next-week"></a>\n## 下周共读', slug);
    assert.equal(blocks.length, 2);
    assert.equal(blocks[1].alias, "next-week");
    assert.deepEqual(chapters, [{ id: "下周共读", label: "下周共读" }]);
    const lead = blocks[0].kind === "paragraph" ? blocks[0].content : blocks[0].items[0];
    assert.deepEqual(lead, [{ kind: "text", text: "Community meeting continues on Tuesday" }]);
  }
});

test("links retain fragments while only document paths are resolved relative to the current page", () => {
  const text = [
    "[here](#春季)", "[next](./next.md#春季-1)", "[books](../shelf/./books.md#books)",
    "[home](../../../index.md)", "[site](https://example.invalid/a.md#b)", "[archive](http://example.invalid/)",
  ].join(" ");
  const { blocks } = parseMarkdownDocument(text, slug);
  assert.deepEqual(blocks[0].content.filter(part => part.href), [
    { kind: "fragment", text: "here", href: "#春季" },
    { kind: "document", text: "next", href: "/learn/clubs/meetings/next#春季-1" },
    { kind: "document", text: "books", href: "/learn/clubs/shelf/books#books" },
    { kind: "document", text: "home", href: "/learn/index" },
    { kind: "external", text: "site", href: "https://example.invalid/a.md#b" },
    { kind: "external", text: "archive", href: "http://example.invalid/" },
  ]);
  const otherPage = parseMarkdownDocument(text, "reviews/notes.md");
  assert.equal(otherPage.blocks[0].content.find(part => part.text === "next").href, "/learn/reviews/next#春季-1");
});

test("article links, local JSON and references outside the bundle keep their different destinations", () => {
  const text = [
    "[English](../../en/README.md#start)", "[中文](../../../docs/zh-CN/README.md#首页)",
    "[Index](../../current-capability-network.json)", "[Code](../../../sdk-js/README.md#intro)",
    "[Guide](../../../CONTRIBUTING.zh-CN.md)", "[Source](../../../docs/../frontend/)",
  ].join(" ");
  const { blocks } = parseMarkdownDocument(text, "clubs/notes.md");
  assert.deepEqual(blocks[0].content.filter(part => part.kind !== "text"), [
    { kind: "document", text: "English", href: "/learn/en/README#start" },
    { kind: "document", text: "中文", href: "/learn/zh-CN/README#首页" },
    { kind: "asset", text: "Index", href: "/course/current-capability-network.json" },
    { kind: "reference", text: "Code", path: "sdk-js/README.md#intro" },
    { kind: "reference", text: "Guide", path: "CONTRIBUTING.zh-CN.md" },
    { kind: "reference", text: "Source", path: "frontend/" },
  ]);
});

test("soft wraps stay inside the paragraph or step, and lists retain their starting number", () => {
  const { blocks } = parseMarkdownDocument([
    "Meet at", "  the library.", "1. Choose", "  **one** book.", "2. Read.", "- Discuss", "  in pairs.", "* Vote.",
    "", "4. Share `notes`.", "## Next month", "Bring a friend.",
  ].join("\n"), slug);
  assert.deepEqual(blocks.map(b => b.kind), ["paragraph", "list", "list", "list", "heading", "paragraph"]);
  assert.deepEqual(blocks[0].content, [{ kind: "text", text: "Meet at the library." }]);
  assert.deepEqual(blocks.filter(b => b.kind === "list").map(list => list.start), [1, undefined, 4]);
  assert.deepEqual(blocks[1].items, [
    [{ kind: "text", text: "Choose " }, { kind: "strong", text: "one" }, { kind: "text", text: " book." }],
    [{ kind: "text", text: "Read." }],
  ]);
  assert.equal(blocks[2].items[0][0].text, "Discuss in pairs.");
  assert.deepEqual(blocks[3].items[0][1], { kind: "code", text: "notes" });
});

test("tables stop wrapped text, retain inline cells and end before the next paragraph", () => {
  const { blocks } = parseMarkdownDocument([
    "- Dates", "| **Month** | Book |", "| :--- | ---: |", "| May | [Spring](../spring.md#intro) |",
    "| June | `TBD` |", "Thanks.", "", "| Not a table |",
  ].join("\n"), slug);
  assert.deepEqual(blocks.map(b => b.kind), ["list", "table", "paragraph", "paragraph"]);
  const table = blocks[1];
  assert.deepEqual(table.headers[0], [{ kind: "strong", text: "Month" }]);
  assert.deepEqual(table.rows[0][1], [{ kind: "document", text: "Spring", href: "/learn/clubs/spring#intro" }]);
  assert.deepEqual(table.rows[1][1], [{ kind: "code", text: "TBD" }]);
  assert.equal(blocks[3].content[0].text, "| Not a table |");
});

test("fenced samples preserve literal Markdown, including an unfinished last sample", () => {
  const { blocks, chapters } = parseMarkdownDocument([
    '<a id="discard"></a>', "``` md", "## Example", "  [notes](book.md)", "", "```",
    "## Example", "```", "**not bold**",
  ].join("\r\n"), slug);
  assert.deepEqual(blocks.map(b => b.kind), ["code", "heading", "code"]);
  assert.equal(blocks[0].language, "md");
  assert.equal(blocks[0].text, "## Example\n  [notes](book.md)\n");
  assert.equal(blocks[1].alias, undefined);
  assert.equal(blocks[2].text, "**not bold**");
  assert.deepEqual(chapters, [{ id: "example", label: "Example" }]);
  assert.deepEqual(parseMarkdownDocument("", slug), { chapters: [], blocks: [] });
  assert.deepEqual(parseMarkdownDocument("## Example", slug).chapters, chapters);
});

test("bold prose preserves the linked chapter, code samples and the selected language", () => {
  const { blocks } = parseMarkdownDocument(
    "**See [book list](list.md#june), [more](../details.md) and `[example](draft.md)`.**", slug, "en");
  const [bold] = blocks[0].content;
  assert.equal(bold.kind, "strong");
  assert.deepEqual(bold.children?.filter(part => part.kind !== "text"), [
    { kind: "document", text: "book list", href: "/learn/en/clubs/meetings/list#june" },
    { kind: "document", text: "more", href: "/learn/en/clubs/details" },
    { kind: "code", text: "[example](draft.md)" },
  ]);
});

test("square brackets in a reference label stay separate from the following link", () => {
  const { blocks } = parseMarkdownDocument(
    "[notes/[month].txt](../../../notes/[month].txt) · [June](june.md)", "club/notes.md");
  assert.deepEqual(blocks[0].content, [
    { kind: "reference", text: "notes/[month].txt", path: "notes/[month].txt" },
    { kind: "text", text: " · " },
    { kind: "document", text: "June", href: "/learn/club/june" },
  ]);
});

test("reference definitions stay in their document and out of fenced examples", () => {
  const markdown = [
    "**[June][Book-List]** · [same][book-list] · [missing][none]",
    "", "```md", "[book-list]: https://example.invalid/example", "[same][book-list]", "```",
    "", "[book-list]: https://example.invalid/books#june", "[BOOK-LIST]: https://example.invalid/duplicate",
  ].join("\n");
  const { blocks } = parseMarkdownDocument(markdown, slug);
  assert.deepEqual(blocks.map(b => b.kind), ["paragraph", "code"]);
  const links = blocks[0].content.flatMap(p => p.children ?? p).filter(p => p.href);
  assert.deepEqual(links, ["June", "same"].map(text => ({
    kind: "external", text, href: "https://example.invalid/books#june",
  })));
  assert.ok(blocks[0].content.some(p => p.text.includes("[missing][none]")));
  assert.equal(blocks[1].text, "[book-list]: https://example.invalid/example\n[same][book-list]");
  assert.deepEqual(parseMarkdownDocument("[June][book-list]", slug).blocks[0].content,
    [{ kind: "text", text: "[June][book-list]" }]);
});

test("a plain reference mention or an unsupported definition is never activated", () => {
  const raw = "[Notes][source]\n\n[source]: file:///home/example/notes.txt";
  const { blocks } = parseMarkdownDocument(raw, slug);
  assert.deepEqual(blocks.map(b => b.content), raw.split("\n\n").map(text => [{ kind: "text", text }]));
});

test("an ordinary tag before an inline link or citation leaves the link active", () => {
  const { blocks } = parseMarkdownDocument(
    "[选读][June](june.md) · [选读][More][list]\n\n[list]: https://example.invalid/list", slug);
  assert.deepEqual(blocks[0].content, [
    { kind: "text", text: "[选读]" },
    { kind: "document", text: "June", href: "/learn/clubs/meetings/june" },
    { kind: "text", text: " · [选读]" },
    { kind: "external", text: "More", href: "https://example.invalid/list" },
  ]);
});

test("a citation-like line inside soft-wrapped code cannot remove text or define a link", () => {
  const { blocks } = parseMarkdownDocument(
    "示例 `开始\n[club]: https://example.invalid/list\n结束`\n\n[六月书目][club]", slug);
  assert.deepEqual(blocks.map(b => b.content), [
    [{ kind: "text", text: "示例 " }, { kind: "code", text: "开始 [club]: https://example.invalid/list 结束" }],
    [{ kind: "text", text: "[六月书目][club]" }],
  ]);
});

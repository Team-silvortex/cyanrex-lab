import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { posix, sep } from "node:path";
import test from "node:test";

import { withFeatureImports } from "./helpers/featureImports.mjs";
import { parseMarkdownDocument } from "../src/features/learning/markdownReader.ts";
import { parseDocumentation } from "../../scripts/tests/helpers/documentation-navigation.mjs";

const { courseRoute, loadCourseDocument } = await withFeatureImports(() => import("../src/features/learning/courseDocument.ts"));

const slug = "clubs/reading-group";
const documentUrl = language => `/course/${language}/${slug}.md`;

for (const prefix of ["en", "docs/en"]) {
  test(`the ${prefix} article opens in the linked language and keeps it on a relative link`, async () => {
    const reads = [];
    const result = await loadCourseDocument(`${prefix}/${slug}`, "zh-CN", new AbortController().signal, async url => {
      reads.push(url);
      return new Response("[Agenda](agenda.md#next) [中文](../../zh-CN/clubs/reading-group.md)");
    });
    assert.deepEqual(reads, [documentUrl("en")]);
    assert.equal(result.language, "en");
    assert.deepEqual(result.blocks[0].content.filter(p => p.href).map(p => p.href),
      ["/learn/en/clubs/agenda#next", "/learn/zh-CN/clubs/reading-group"]);
  });
}

// Compare against a separate reader of the source. Checking only the links
// that made it into the rendered blocks would miss dropped citations.
function sourceTarget({ kind, path, href }, language) {
  if (kind === "reference") return path;
  if (kind === "asset") return href.replace(/^\/course\//, "docs/");
  if (kind !== "document") return href;
  const [name, anchor] = href.split("#");
  const route = courseRoute(name.slice("/learn/".length));
  return `docs/${route.language ?? language}/${route.slug}.md` + (anchor ? "#" + anchor : "");
}

test("the shipped course retains every source link and resolves each article and chapter", async () => {
  const root = new URL("../public/course/", import.meta.url);
  const files = new Set((await readdir(root, { recursive: true })).map(file => file.split(sep).join("/")));
  const articles = new Map();
  for (const file of files) {
    if (!file.endsWith(".md")) continue;
    const slug = file.slice(file.indexOf("/") + 1);
    const markdown = await readFile(new URL(file, root), "utf8");
    const { blocks } = parseMarkdownDocument(markdown, slug);
    const links = blocks.flatMap(b => [b.content, b.items, b.headers, b.rows].flat(3))
      .flatMap(part => part?.children ?? part).filter(part => part?.href || part?.path);
    const expected = parseDocumentation(markdown).links.map(link =>
      /^(?:https?:\/\/|#)/.test(link) ? link : posix.join("docs", posix.dirname(file), link));
    assert.deepEqual(links.map(part => sourceTarget(part, file.split("/")[0])), expected, file);
    articles.set(file, {
      ids: new Set(blocks.flatMap(block => [block.id, block.alias]).filter(Boolean)),
      links,
    });
  }
  assert.ok(articles.has("en/README.md") && articles.has("zh-CN/README.md"));
  for (const [file, { links }] of articles) {
    const language = file.split("/")[0];
    for (const { kind, href } of links) {
      if (kind === "external" || kind === "reference") continue;
      const [path, fragment] = href.split("#");
      const message = `${file} → ${href}`;
      if (kind === "asset") {
        assert.match(path, /^\/course\//, message);
        assert.ok(files.has(path.slice("/course/".length)), message);
        continue;
      }
      let target = file;
      if (kind === "document") {
        assert.match(path, /^\/learn\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/i, message);
        const route = courseRoute(path.slice("/learn/".length));
        target = `${route.language ?? language}/${route.slug}.md`;
      }
      assert.ok(articles.has(target), message);
      if (fragment) assert.ok(articles.get(target).ids.has(decodeURIComponent(fragment)), message);
    }
  }
});

test("a missing explicit translation falls back once and follows the displayed article's links", async () => {
  const reads = [];
  const result = await loadCourseDocument("zh-CN/README", "ko", new AbortController().signal, async url => {
    reads.push(url);
    return new Response(reads.length === 1 ? "" : "[More](local-files.md)");
  });
  assert.deepEqual(reads, ["/course/zh-CN/README.md", "/course/en/README.md"]);
  assert.equal(result.language, "en");
  assert.equal(result.blocks[0].content[0].href, "/learn/en/local-files");
});

for (const [locale, order] of Object.entries({
  en: ["en", "zh-CN"],
  "zh-CN": ["zh-CN", "en"],
  "zh-Hant": ["zh-Hant", "zh-CN", "en"],
  es: ["es", "en", "zh-CN"],
  ja: ["ja", "en", "zh-CN"],
  ko: ["ko", "en", "zh-CN"],
})) {
  test(`${locale} tries each allowed source once before reporting an unavailable document`, async () => {
    const attempts = [];
    const { signal } = new AbortController();
    const result = await loadCourseDocument(slug, locale, signal, async (url, options) => {
      attempts.push([url, options.signal]);
      return new Response("missing", { status: 404 });
    });
    assert.equal(result, null);
    assert.deepEqual(attempts.map(([url]) => url), order.map(documentUrl));
    assert.ok(attempts.every(([, owner]) => owner === signal));
  });
}

test("blank translations are skipped without trimming the selected source or fetching more documents", async () => {
  const markdown = "  # 读书会纪要\r\n\r\n";
  const attempts = [];
  const result = await loadCourseDocument(slug, "zh-Hant", new AbortController().signal, async url => {
    attempts.push(url);
    return new Response(attempts.length === 1 ? " \t\n" : markdown);
  });
  assert.deepEqual(attempts, [documentUrl("zh-Hant"), documentUrl("zh-CN")]);
  assert.deepEqual(result, { language: "zh-CN", ...parseMarkdownDocument(markdown, slug + ".md") });
  assert.equal(result.blocks[0].kind, "paragraph", "the leading spaces before # must survive source selection");
});

test("a source with only chapter aliases cannot hide a readable translation", async () => {
  const result = await loadCourseDocument(slug, "ja", new AbortController().signal, async url => {
    return new Response(url === documentUrl("ja") ? '<a id="week"></a>\n\n<a id="agenda"></a>' : "# Club meeting");
  });
  assert.equal(result?.language, "en");
});

test("an unreadable body and a rejected request still allow the final fallback", async () => {
  let reads = 0;
  const result = await loadCourseDocument(slug, "ko", new AbortController().signal, async () => {
    reads++;
    if (reads === 1) return { ok: true, async text() { throw new Error("lost body"); } };
    if (reads === 2) throw new Error("unavailable");
    return new Response("# 纪要");
  });
  assert.equal(reads, 3);
  assert.deepEqual(result, { language: "zh-CN", ...parseMarkdownDocument("# 纪要", slug + ".md") });
});

for (const phase of ["before", "headers", "body", "failure"]) {
  test(`a reader retired at ${phase} cannot select a late source or start another`, async () => {
    const controller = new AbortController();
    if (phase === "before") controller.abort();
    let requests = 0, bodies = 0;
    const result = await loadCourseDocument(slug, "ja", controller.signal, async () => {
      requests++;
      if (phase === "headers") controller.abort();
      return { ok: true, async text() {
        bodies++;
        controller.abort();
        if (phase === "failure") throw new Error("late failure");
        return "# Old notes";
      } };
    });
    assert.equal(requests, phase === "before" ? 0 : 1);
    assert.equal(bodies, phase === "body" || phase === "failure" ? 1 : 0);
    assert.equal(result, null);
  });
}

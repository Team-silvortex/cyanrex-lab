import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

// Exercise the sanitizer actually embedded in generated Monaco assets, not only the npm package.
const require = createRequire(import.meta.url);
const { parse } = require("next/dist/compiled/acorn");
let browser, instrumentedChunk;

before(async () => {
  const entry = await readFile(new URL("../public/monaco/vs/editor/editor.main.js", import.meta.url), "utf8");
  const chunks = [...entry.matchAll(/"\.\.\/(editor\.api-[\w-]+)"/g)];
  assert.equal(chunks.length, 1, "one actual editor API dependency");
  const source = await readFile(new URL(`../public/monaco/vs/${chunks[0][1]}.js`, import.meta.url), "utf8");
  const declarations = [];
  const visit = node => {
    if (!node || typeof node !== "object") return;
    if (node.type === "VariableDeclaration" && node.declarations.some(item => item.id.name === "K_")) declarations.push(node);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  };
  visit(parse(source, { ecmaVersion: "latest" }));
  assert.equal(declarations.length, 1, "the pinned Monaco sanitizer instance must be unambiguous");
  const end = declarations[0].end;
  // Test-only instrumentation captures the same instance that Monaco's sanitize calls use.
  instrumentedChunk = `${source.slice(0, end)};globalThis.__sanitizerFixture = K_;${source.slice(end)}`;
  const { chromium } = await import(process.env.CYANREX_PLAYWRIGHT_MODULE || "playwright");
  browser = await chromium.launch({ executablePath: process.env.CYANREX_CHROMIUM_PATH });
});
after(async () => { await browser?.close(); });

async function run(callback) {
  const context = await browser.newContext();
  const errors = [], network = [];
  const page = await context.newPage();
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", route => { network.push(route.request().url()); return route.abort(); });
  try {
    await page.setContent('<main id="editor" style="width:800px;height:450px"></main>');
    await page.evaluate(() => {
      globalThis._VSCODE_NLS_MESSAGES = [];
      globalThis.__fixtureEvents = 0;
      globalThis.define = (id, dependencies, factory) => {
        if (!id.startsWith("vs/editor.api-") || JSON.stringify(dependencies) !== '["exports"]') throw new Error("Unexpected AMD fixture module");
        const exports = {};
        factory(exports);
        globalThis.__monacoFixture = exports.monaco;
      };
      globalThis.define.amd = {};
    });
    await page.addScriptTag({ content: instrumentedChunk });
    await callback(page);
    assert.deepEqual(errors, []);
    assert.deepEqual(network, [], "fixtures must not contact Engine, a CDN, or an attacker URL");
  } finally { await context.close(); }
}

test("generated Monaco uses the patched DOMPurify instance", () => run(async page => {
  const actual = await page.evaluate(() => ({ version: __sanitizerFixture.version, sanitize: typeof __sanitizerFixture.sanitize, editor: typeof __monacoFixture.editor.create }));
  assert.deepEqual(actual, { version: "3.5.0", sanitize: "function", editor: "function" });
}));

test("normal HTML sanitization preserves safe formatting and removes executable markup", () => run(async page => {
  const actual = await page.evaluate(() => {
    const root = document.createElement("div");
    root.innerHTML = __sanitizerFixture.sanitize('<b>safe fixture</b><script>globalThis.__fixtureEvents++</script><img onerror="globalThis.__fixtureEvents++"><a href="javascript:void(0)">bad link</a>');
    return { text: root.querySelector("b")?.textContent, scripts: root.querySelectorAll("script").length, handler: root.querySelector("img").getAttribute("onerror"), href: root.querySelector("a").getAttribute("href"), events: __fixtureEvents };
  });
  assert.deepEqual(actual, { text: "safe fixture", scripts: 0, handler: null, href: null, events: 0 });
}));

// GHSA-qm7q-q8h9-jg8q / GHSA-hrxw-jjj6-2g2j: inspect inert math markers after
// HTML reparsing; never load a template engine or evaluate a submitted expression.
for (const [name, dirty] of [
  ["nested forms", "<form><div>{</form><form>{7*7}</form>}"],
  ["orphaned closing tags", "<b><i>}<x></x>}{</i>{7*7}</b>}"],
]) {
  test(`SAFE_FOR_TEMPLATES prevents ${name} reassembling markers after repeated HTML parsing`, () => run(async page => {
    const actual = await page.evaluate(dirty => {
      const unsafeControl = document.createElement("div");
      unsafeControl.innerHTML = __sanitizerFixture.sanitize(dirty);
      const clean = __sanitizerFixture.sanitize(`<strong>safe reparse formatting</strong>${dirty}`, { SAFE_FOR_TEMPLATES: true });
      const parsed = document.createElement("div");
      parsed.innerHTML = clean;
      parsed.normalize();
      const reparsed = document.createElement("div");
      reparsed.innerHTML = parsed.innerHTML;
      reparsed.normalize();
      return {
        unsafeControlReassembles: /\{\{/.test(unsafeControl.textContent),
        first: /\{\{|\}\}/.test(parsed.textContent),
        second: /\{\{|\}\}/.test(reparsed.textContent),
        formatting: reparsed.querySelector("strong")?.textContent,
        events: __fixtureEvents,
      };
    }, dirty);
    assert.deepEqual(actual, { unsafeControlReassembles: true, first: false, second: false,
      formatting: "safe reparse formatting", events: 0 });
  }));
}

// GHSA-cg2g-xh64-v4q7: each fragment is harmless until forbidden separators are removed.
// Inspect the merged character data without evaluating it in any template engine.
for (const mode of ["IN_PLACE", "RETURN_DOM", "RETURN_DOM_FRAGMENT"]) {
  for (const expression of ["${7*7}", "{{7*7}}", "<%7*7%>"]) {
    test(`SAFE_FOR_TEMPLATES scrubs ${expression} reassembled inside an attached shadow root in ${mode}`, () => run(async page => {
      const actual = await page.evaluate(({ mode, expression }) => {
        const host = document.createElement("div");
        host.id = "fixture-shadow";
        // RETURN_DOM modes clone the actual attached shadow tree, not a string surrogate.
        const shadow = host.attachShadow({ mode: "open", clonable: true });
        const strong = document.createElement("strong");
        strong.textContent = "safe shadow formatting";
        const fragments = document.createElement("span");
        for (const [index, character] of [...expression].entries()) {
          if (index) fragments.append(document.createElement("object"));
          fragments.append(document.createTextNode(character));
        }
        shadow.append(strong, fragments);
        const before = { expression: fragments.textContent, fragmented: fragments.childNodes.length > expression.length };
        const result = __sanitizerFixture.sanitize(host, { SAFE_FOR_TEMPLATES: true, [mode]: true });
        const returnedHost = mode === "IN_PLACE" ? result : result.querySelector("#fixture-shadow");
        const returnedShadow = returnedHost?.shadowRoot;
        returnedShadow?.normalize();
        return {
          before,
          hasShadow: Boolean(returnedShadow),
          identity: result === host,
          formatting: returnedShadow?.querySelector("strong")?.textContent,
          separators: returnedShadow?.querySelectorAll("object").length,
          templateSurvives: /\$\{|\{\{|<%/.test(returnedShadow?.textContent || ""),
          events: __fixtureEvents,
        };
      }, { mode, expression });
      assert.deepEqual(actual, {
        before: { expression, fragmented: true }, hasShadow: true, identity: mode === "IN_PLACE",
        formatting: "safe shadow formatting", separators: 0, templateSurvives: false, events: 0,
      });
    }));
  }
}

for (const [hook, custom] of [["beforeSanitizeElements", false], ["afterSanitizeElements", false], ["afterSanitizeAttributes", false], ["afterSanitizeElements", true]]) {
  test(`IN_PLACE ${hook} removal neutralizes detached ${custom ? "custom" : "ordinary"} descendants`, () => run(async page => {
    const actual = await page.evaluate(({ hook, custom }) => {
      const root = document.createElement("div");
      const wrapper = document.createElement(custom ? "fixture-wrapper" : "section");
      wrapper.id = "fixture-wrapper";
      const image = document.createElement("img");
      image.setAttribute("onerror", "globalThis.__fixtureEvents++");
      wrapper.append(image);
      root.append(wrapper);
      document.body.append(root);
      __sanitizerFixture.addHook(hook, node => { if (node === wrapper) node.remove(); });
      try {
        __sanitizerFixture.sanitize(root, { IN_PLACE: true, ...(custom ? { CUSTOM_ELEMENT_HANDLING: { tagNameCheck: /^fixture-wrapper$/ } } : {}) });
        image.dispatchEvent(new Event("error"));
        return { removed: wrapper.parentNode === null, handler: image.getAttribute("onerror"), events: __fixtureEvents };
      } finally { __sanitizerFixture.removeAllHooks(); root.remove(); }
    }, { hook, custom });
    assert.deepEqual(actual, { removed: true, handler: null, events: 0 });
  }));
}

// GHSA-mrv2-3pqr-j5jr: remove a different node, not the current hook node as above.
for (const hook of ["beforeSanitizeElements", "uponSanitizeElement", "afterSanitizeElements", "beforeSanitizeAttributes", "afterSanitizeAttributes"]) {
  for (const detached of ["parent", "nextSibling"]) {
    test(`IN_PLACE ${hook} removal neutralizes an unvisited ${detached} subtree`, () => run(async page => {
      const actual = await page.evaluate(({ hook, detached }) => {
        const root = document.createElement("div"), wrapper = document.createElement("figure");
        const trigger = document.createElement("img"), image = document.createElement("img");
        const safe = document.createElement("strong");
        safe.textContent = "safe remaining formatting";
        image.setAttribute("onerror", "globalThis.__fixtureEvents++");
        // No src is assigned: even the vulnerable baseline makes no request or automatic event.
        if (detached === "parent") { wrapper.append(trigger, image); root.append(wrapper, safe); }
        else { wrapper.append(image); root.append(trigger, wrapper, safe); }
        document.body.append(root);
        let calls = 0;
        __sanitizerFixture.addHook(hook, node => {
          if (node !== trigger) return;
          calls++;
          if (detached === "parent") node.parentNode.remove();
          else node.nextElementSibling.remove();
        });
        try {
          const returned = __sanitizerFixture.sanitize(root, { IN_PLACE: true });
          const handler = image.getAttribute("onerror");
          // Only dispatch after proving the dangerous attribute has already been stripped.
          if (handler === null) image.dispatchEvent(new Event("error"));
          return { calls, same: returned === root, detached: !root.contains(image),
            formatting: root.querySelector("strong")?.textContent, handler, events: __fixtureEvents };
        } finally { __sanitizerFixture.removeAllHooks(); root.remove(); }
      }, { hook, detached });
      assert.deepEqual(actual, { calls: 1, same: true, detached: true,
        formatting: "safe remaining formatting", handler: null, events: 0 });
    }));
  }
}

// GHSA-c6gr-qvv4-5v3f: XHTML preserves attributeName case; HTML is the control path.
// Parse detached output only: never mount SMIL or activate its javascript: value.
for (const media of ["application/xhtml+xml", "text/html"]) {
  for (const target of ["href", "xlink:href"]) {
    test(`${media} SMIL ${target} rewriting is rejected while safe animation and SVG text remain`, () => run(async page => {
      const actual = await page.evaluate(({ media, target }) => {
        const config = {
          PARSER_MEDIA_TYPE: media,
          ALLOWED_TAGS: ["svg", "a", "animate", "text"],
          ALLOWED_ATTR: ["id", media === "text/html" ? "attributename" : "attributeName", "values", "dur", "fill", "x", "y"],
        };
        const dirty = `<svg xmlns="http://www.w3.org/2000/svg"><a id="bad-link"><animate id="bad-animation" attributeName="${target}" values="x;javascript:globalThis.__fixtureEvents++" dur="0.01s" fill="freeze"/></a><animate id="safe-animation" attributeName="opacity" values="0;1" dur="1s"/><text x="1" y="2">safe SVG formatting</text></svg>`;
        const clean = __sanitizerFixture.sanitize(dirty, config);
        const parsed = new DOMParser().parseFromString(clean, media);
        const bad = parsed.querySelector("#bad-animation"), safe = parsed.querySelector("#safe-animation");
        return {
          parserErrors: parsed.querySelectorAll("parsererror").length,
          badAnimationPresent: Boolean(bad), safeAnimationPresent: Boolean(safe),
          badTarget: bad?.getAttribute("attributeName"),
          safeTarget: safe?.getAttribute("attributeName"), safeValues: safe?.getAttribute("values"),
          formatting: parsed.querySelector("text")?.textContent, events: __fixtureEvents,
        };
      }, { media, target });
      assert.deepEqual(actual, { parserErrors: 0, badAnimationPresent: true, safeAnimationPresent: true,
        badTarget: null, safeTarget: "opacity", safeValues: "0;1", formatting: "safe SVG formatting", events: 0 });
    }));
  }
}

test("IN_PLACE cannot return a force-removed raw-text root for unsafe reparsing", () => run(async page => {
  const actual = await page.evaluate(() => {
    const root = document.createElement("style");
    root.setAttribute("onclick", "globalThis.__fixtureEvents++");
    root.textContent = '</style><img onerror="globalThis.__fixtureEvents++">';
    document.body.append(root);
    try {
      const returned = __sanitizerFixture.sanitize(root, { IN_PLACE: true });
      return { rejected: false, returnedUnsafeRoot: returned === root };
    } catch (error) { return { rejected: error instanceof TypeError }; }
    finally { root.remove(); }
  });
  assert.deepEqual(actual, { rejected: true });
}));

test("healthy IN_PLACE roots retain identity and safe content", () => run(async page => {
  const actual = await page.evaluate(() => {
    const root = document.createElement("div");
    root.innerHTML = '<strong>keep fixture</strong><img onerror="globalThis.__fixtureEvents++">';
    document.body.append(root);
    try {
      const returned = __sanitizerFixture.sanitize(root, { IN_PLACE: true });
      return { same: returned === root, text: root.querySelector("strong")?.textContent, handler: root.querySelector("img").getAttribute("onerror") };
    } finally { root.remove(); }
  });
  assert.deepEqual(actual, { same: true, text: "keep fixture", handler: null });
}));

test("the real Monaco hover consumer still sanitizes and renders safe markdown", () => run(async page => {
  await page.evaluate(() => {
    const monaco = __monacoFixture;
    monaco.languages.register({ id: "sanitizer-fixture" });
    const provider = monaco.languages.registerHoverProvider("sanitizer-fixture", { provideHover: () => ({ contents: [{ value: '<strong>safe hover fixture</strong><img onerror="globalThis.__fixtureEvents++"><a href="javascript:void(0)">bad hover link</a>', supportHtml: true, isTrusted: false }] }) });
    const editor = monaco.editor.create(document.getElementById("editor"), { value: "fixture", language: "sanitizer-fixture", minimap: { enabled: false } });
    editor.setPosition({ lineNumber: 1, column: 2 });
    editor.trigger("fixture", "editor.action.showHover", {});
    globalThis.__disposeFixture = () => { editor.dispose(); provider.dispose(); };
  });
  try {
    await page.getByText("safe hover fixture", { exact: true }).waitFor({ state: "attached" });
    const actual = await page.locator(".monaco-hover").evaluate(root => ({ handlers: root.querySelectorAll("[onerror],script").length, badLinks: [...root.querySelectorAll("a")].filter(link => link.getAttribute("href")?.startsWith("javascript:")).length, events: globalThis.__fixtureEvents }));
    assert.deepEqual(actual, { handlers: 0, badLinks: 0, events: 0 });
  } finally { await page.evaluate(() => __disposeFixture()); }
}));

test("the unmodified self-hosted AMD loader resolves the new editor chunk and language graph", { timeout: 30_000 }, async () => {
  const context = await browser.newContext(), page = await context.newPage();
  const origin = "https://monaco-fixture.invalid", errors = [], scripts = [];
  const publicRoot = fileURLToPath(new URL("../public/", import.meta.url));
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) { errors.push("Unexpected external request"); return route.abort(); }
    if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: '<div id="editor" style="width:800px;height:450px"></div>' });
    const file = path.resolve(publicRoot, `.${decodeURIComponent(url.pathname)}`);
    const assets = path.join(publicRoot, "monaco", "vs") + path.sep;
    if (!file.startsWith(assets)) { errors.push("Unexpected fixture path"); return route.abort(); }
    try {
      const body = await readFile(file);
      if (file.endsWith(".js")) scripts.push(url.pathname);
      const contentType = file.endsWith(".js") ? "application/javascript" : file.endsWith(".css") ? "text/css" : "application/octet-stream";
      return route.fulfill({ body, contentType });
    } catch { errors.push("Missing generated fixture asset"); return route.fulfill({ status: 404 }); }
  });
  try {
    await page.goto(origin);
    await page.addScriptTag({ url: `${origin}/monaco/vs/loader.js` });
    const actual = await page.evaluate(async () => {
      require.config({ paths: { vs: "/monaco/vs" } });
      await new Promise((resolve, reject) => require(["vs/editor/editor.main"], resolve, reject));
      const editor = monaco.editor.create(document.getElementById("editor"), { value: "keep fixture", language: "plaintext", minimap: { enabled: false } });
      try { return { text: editor.getValue(), languages: monaco.languages.getLanguages().map(language => language.id) }; }
      finally { editor.dispose(); }
    });
    assert.equal(actual.text, "keep fixture");
    for (const language of ["typescript", "javascript", "json", "css", "html", "python"]) assert.ok(actual.languages.includes(language), language);
    assert.ok(scripts.some(file => /editor\.api-cyanrex-[a-f0-9]{16}\.js$/.test(file)));
    assert.ok(scripts.every(file => !file.includes("editor.api-CalNCsUg")), "no request for the old sanitizer URL");
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

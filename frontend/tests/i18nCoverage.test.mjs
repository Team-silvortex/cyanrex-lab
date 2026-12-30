import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { interfaceLocales } from "./helpers/interfaceLocales.mjs";

const root = new URL("../src/i18n/", import.meta.url).href;
const resolver = registerHooks({ resolve(specifier, context, next) {
  if (context.parentURL?.startsWith(root) && specifier.startsWith(".") && !/\.[cm]?[jt]sx?$/.test(specifier)) {
    return next(new URL(`${specifier}.ts`, context.parentURL).href, context);
  }
  return next(specifier, context);
} });
let translations, SUPPORTED_LOCALES, translate, legacyTemplates;
try {
  ({ translations, SUPPORTED_LOCALES } = await import("../src/i18n/translations.ts"));
  ({ translate, legacyTemplates } = await import("../src/i18n/lookup.ts"));
}
finally { resolver.deregister(); }
function flatten(dict, prefix = "", result = {}) {
  for (const [key, value] of Object.entries(dict)) {
    const name = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") result[name] = value;
    else flatten(value, name, result);
  }
  return result;
}
const dictionaries = Object.fromEntries(Object.entries(translations).map(([locale, dict]) => [locale, flatten(dict)]));
const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test("the workspace selector preserves the registered language names and order", async () => {
  const { localeLabels } = await import("../src/i18n/localeRegistry.ts");
  assert.deepEqual(SUPPORTED_LOCALES.map(({ code, label }) => [code, label]), Object.entries(localeLabels));
});

test("locale sources have no dependency on the assembled workspace catalog, even through types", () => {
  const directory = fileURLToPath(new URL("locales/", root));
  const sources = readdirSync(directory).filter(name => name.endsWith(".ts")).map(name => path.join(directory, name));
  // Include transitive type imports, which disappear from the production bundles.
  const program = ts.createProgram(sources, {
    module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noLib: true, types: [],
  });
  const includes = name => Boolean(program.getSourceFile(fileURLToPath(new URL(name, root))));
  assert.ok(includes("localeRegistry.ts"), "expected TypeScript to resolve shared locale types");
  assert.deepEqual(["translations.ts", "catalog.ts"].filter(includes), []);
});

test("navigation, sign-in, dashboard and reading use their own locale without overrides", async () => {
  const { layoutMessages } = await import("../src/i18n/locales/layout.ts");
  const { authMessages } = await import("../src/i18n/locales/auth.ts");
  const { dashboardMessages } = await import("../src/i18n/locales/dashboard.ts");
  const { learnMessages } = await import("../src/i18n/locales/learn.ts");
  const features = { layout: layoutMessages, auth: authMessages, dashboard: dashboardMessages, learn: learnMessages };
  for (const [namespace, messages] of Object.entries(features)) {
    assert.deepEqual(Object.keys(messages).sort(), [...interfaceLocales].sort(), namespace);
    for (const locale of interfaceLocales) {
      assert.deepEqual(translations[locale][namespace], messages[locale], `${locale}.${namespace}`);
    }
  }
});

test("plugin titles and descriptions resolve directly in every catalog locale", () => {
  const catalog = JSON.parse(readFileSync(new URL("../src/features/tasks/task-payload-catalog.json", import.meta.url), "utf8"));
  for (const { titleKey, hintKey } of catalog.plugins) {
    for (const [locale, dict] of Object.entries(dictionaries)) {
      for (const key of [titleKey, hintKey]) assert.ok(dict[key]?.trim(), `${locale}.${key}`);
    }
  }
});

test("Traditional Chinese is a distinct selectable locale with localized account and workspace controls", () => {
  assert.deepEqual(SUPPORTED_LOCALES.filter(item => item.code === "zh-Hant"), [{ code: "zh-Hant", label: "繁體中文" }]);
  const hant = dictionaries["zh-Hant"];
  assert.equal(hant["layout.language"], "語言");
  assert.equal(hant["auth.login"], "登入工作區");
  assert.equal(hant["layout.logout"], "登出");
  assert.match(hant["learn.documentFallback"], /\{language\}/);
  assert.match(hant["taskDraft.importFilesConfirm"], /檔案/);
  assert.match(hant["editorIntelligence.plainText"], /純文字/);
  assert.match(hant["draftAgent.revoke"], /撤銷/);
});

test("every supported locale explicitly covers the complete English dictionary with matching interpolation", () => {
  assert.deepEqual([...interfaceLocales].sort(), SUPPORTED_LOCALES.map(item => item.code).sort());
  assert.deepEqual(Object.keys(dictionaries).sort(), [...interfaceLocales].sort());
  const expected = Object.keys(dictionaries.en).sort();
  for (const [locale, dict] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(dict).sort(), expected, locale);
    for (const [key, value] of Object.entries(dict)) {
      assert.ok(value.trim(), `${locale}.${key} is not blank`);
      assert.deepEqual(placeholders(value), placeholders(dictionaries.en[key]), `${locale}.${key}`);
    }
  }
});

test("one shared lookup index preserves every shipped message, dynamic value and literal fallback", () => {
  for (const [locale, dict] of Object.entries(dictionaries)) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(translate(locale, key), value, `${locale}.${key}`);
      const vars = Object.fromEntries(placeholders(value).map(name => [name, `$${name} {literal} 📝`]));
      assert.equal(translate(locale, key, vars), value.replace(/\{(\w+)\}/g, (_, name) => vars[name]), key);
    }
    for (const key of ["layout", "unknown.key", "toString", "__proto__", "constructor"]) {
      assert.equal(translate(locale, key), key);
    }
  }
  assert.deepEqual(legacyTemplates, Object.entries(translations.en.runtimeText));
  assert.equal(translate("fr", "auth.login"), dictionaries.en["auth.login"]);
  assert.equal(translate("zh-Hant", "learn.documentFallback", {}), dictionaries["zh-Hant"]["learn.documentFallback"]);
});

test("Chinese human-facing labels do not remain English while protocol names and examples stay literal", () => {
  for (const locale of ["zh-CN", "zh-Hant"]) {
    for (const key of ["auth.secretLabel", "ebpf.detachedCount", "ebpf.detachState", "ebpf.resultPinPath"]) {
      assert.notEqual(dictionaries[locale][key], dictionaries.en[key], `${locale}.${key}`);
    }
    for (const key of ["aiAgents.protocols.openai_responses", "aiAgents.protocols.anthropic_messages",
      "aiAgents.protocols.gemini_generate_content", "terminal.moduleNamePlaceholder"]) {
      assert.equal(dictionaries[locale][key], dictionaries.en[key], `${locale}.${key}`);
    }
  }
});

test("literal interface translation calls resolve without English fallback or raw keys", () => {
  const missing = [];
  let calls = 0;
  function visitDirectory(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isDirectory()) visitDirectory(filename);
      else if (/\.[jt]sx?$/.test(filename)) {
        const source = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true);
        function visit(node) {
          if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t") {
            const first = node.arguments[0];
            if (first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first))) {
              calls++;
              for (const [locale, dict] of Object.entries(dictionaries)) {
                if (!(first.text in dict)) missing.push(`${locale}: ${filename}: ${first.text}`);
              }
            }
          }
          ts.forEachChild(node, visit);
        }
        visit(source);
      }
    }
  }
  visitDirectory(new URL("../src", import.meta.url).pathname);
  visitDirectory(new URL("../pages", import.meta.url).pathname);
  assert.ok(calls > 700, "check real application sources, not only a small fixture");
  assert.deepEqual(missing, []);
});

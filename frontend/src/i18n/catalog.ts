import { DEFAULT_LOCALE, SUPPORTED_LOCALES, translations, type Locale, type TranslationDict } from "./translations";

function flatten(dict: TranslationDict, path = "", result = new Map<string, string>()) {
  for (const [name, value] of Object.entries(dict)) {
    const key = path + name;
    if (typeof value === "string") {
      if (result.has(key)) throw new Error(`Duplicate translation: ${key}`);
      result.set(key, value);
    } else {
      flatten(value, key + ".", result);
    }
  }
  return result;
}

// Next precomputes this module for production. Development and tests use the same source directly.
function buildCatalog() {
  const english = flatten(translations.en);
  const keys = [...english.keys()];
  const columns = {} as Record<Locale, string[]>;
  for (const { code } of SUPPORTED_LOCALES) {
    const messages = code === "en" ? english : flatten(translations[code]);
    if (messages.size !== keys.length) throw new Error(`Unexpected translation count: ${code}`);
    columns[code] = keys.map(key => {
      const value = messages.get(key);
      if (!value) throw new Error(`Missing translation: ${code}.${key}`);
      return value;
    });
  }
  return { keys, columns, locales: SUPPORTED_LOCALES, defaultLocale: DEFAULT_LOCALE };
}

export const catalog = buildCatalog();

import { catalog } from "./catalog";
import type { Locale } from "./translations";

export type { Locale };
export const SUPPORTED_LOCALES = catalog.locales;
export const DEFAULT_LOCALE = catalog.defaultLocale;

const index = new Map(catalog.keys.map((key, position) => [key, position]));
const prefix = "runtimeText.";
export const legacyTemplates = catalog.keys.flatMap((key, position) =>
  key.startsWith(prefix) ? [[key.slice(prefix.length), catalog.columns.en[position]]] : []);

export function translate(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  const position = index.get(key);
  const raw = position === undefined ? key : catalog.columns[locale]?.[position] ?? catalog.columns.en[position];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = vars[name];
    return value === undefined ? `{${name}}` : String(value);
  });
}

import type { Locale } from "../../i18n/translations";

export const languages: Record<Locale, string> = {
  en: "English", "zh-CN": "简体中文", "zh-Hant": "繁體中文", es: "Español", ja: "日本語", ko: "한국어",
};
export const isPersonalLocale = (key: string): key is Locale => Object.hasOwn(languages, key);
export function preferred(): Locale {
  const requested = location.hash.slice(1);
  if (isPersonalLocale(requested)) return requested;
  const lang = navigator.language;
  if (/^zh(-|$)/i.test(lang)) return /^zh-(Hant|TW|HK|MO)/i.test(lang) ? "zh-Hant" : "zh-CN";
  const code = lang.slice(0, 2);
  return code === "es" || code === "ja" || code === "ko" ? code : "en";
}

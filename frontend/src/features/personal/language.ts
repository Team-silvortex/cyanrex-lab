import { localeLabels as languages, type Locale } from "../../i18n/localeRegistry";

export { languages };
export const isPersonalLocale = (key: string): key is Locale => Object.hasOwn(languages, key);
export function preferred(): Locale {
  const requested = window.location.hash.slice(1);
  if (isPersonalLocale(requested)) return requested;
  const lang = window.navigator.language;
  if (/^zh(-|$)/i.test(lang)) return /^zh-(Hant|TW|HK|MO)/i.test(lang) ? "zh-Hant" : "zh-CN";
  const code = lang.slice(0, 2);
  return code === "es" || code === "ja" || code === "ko" ? code : "en";
}

export type LanguageOptions = {
  page: "draft" | "files";
  setLocale: (locale: Locale) => void;
  refreshBookmark?: () => void;
};

// Only the web draft tracks bookmark changes. The file library also follows
// them in portable copies and uses the browser preference for unknown fragments.
export function watchLanguage({ page, setLocale, refreshBookmark }: LanguageOptions) {
  if (page === "draft" && !refreshBookmark) return;
  const change = () => {
    const { hash } = window.location;
    if (page === "files" || !hash || isPersonalLocale(hash.slice(1))) setLocale(preferred());
    refreshBookmark?.();
  };
  window.addEventListener("hashchange", change);
  return () => window.removeEventListener("hashchange", change);
}

export function chooseLanguage({ page, setLocale, refreshBookmark }: LanguageOptions, value: string) {
  if (!isPersonalLocale(value)) return;
  setLocale(value);
  if (page === "draft" && !refreshBookmark) return;
  const { pathname, search } = window.location;
  if (pathname !== "/personal/" + page + ".html" || search) return;
  try { window.history.replaceState(null, "", pathname + "#" + value); }
  catch { /* A browser may restrict history updates. The language still applies to this tab. */ }
  refreshBookmark?.();
}

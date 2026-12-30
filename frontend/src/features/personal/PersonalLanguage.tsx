import { useEffect } from "react";
import type { Locale } from "../../i18n/localeRegistry";
import { chooseLanguage, languages, watchLanguage, type LanguageOptions } from "./language";

type Props = LanguageOptions & { locale: Locale; m: { app: string; language: string } };

export default function PersonalLanguage(props: Props) {
  const { page, locale, setLocale, refreshBookmark, m } = props;
  useEffect(() => watchLanguage({ page, setLocale, refreshBookmark }), [page, setLocale, refreshBookmark]);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = m.app + " · Cyanrex";
  }, [locale, m.app]);
  return <select aria-label={m.language} data-testid={page === "draft" ? "personal-locale" : "files-language"}
    value={locale} onChange={event => chooseLanguage(props, event.target.value)}>
    {Object.entries(languages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
  </select>;
}

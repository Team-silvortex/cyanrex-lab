// Selector order is shared by the workspace and the standalone personal pages.
export const localeLabels = {
  en: "English",
  "zh-CN": "简体中文",
  "zh-Hant": "繁體中文",
  es: "Español",
  ja: "日本語",
  ko: "한국어",
};

export type Locale = keyof typeof localeLabels;

export interface TranslationDict {
  [key: string]: string | TranslationDict;
}

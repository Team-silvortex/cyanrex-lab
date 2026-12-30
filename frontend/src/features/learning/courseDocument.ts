import { localeLabels, type Locale } from "../../i18n/localeRegistry";
import { parseMarkdownDocument } from "./markdownReader";

export type CourseSource = { language: Locale } & ReturnType<typeof parseMarkdownDocument>;

// Earlier reader links could include the repository's docs/ prefix.
export function courseRoute(slug: string): { slug: string; language?: Locale } {
  const parts = slug.split("/");
  const start = parts[0] === "docs" ? 1 : 0;
  const prefix = parts[start];
  if (parts.length > start + 1 && Object.hasOwn(localeLabels, prefix)) {
    return { slug: parts.slice(start + 1).join("/"), language: prefix as Locale };
  }
  return { slug };
}

function courseSources(locale: Locale): Locale[] {
  if (locale === "zh-Hant") return ["zh-Hant", "zh-CN", "en"];
  if (locale === "zh-CN") return ["zh-CN", "en"];
  return locale === "en" ? ["en", "zh-CN"] : [locale, "en", "zh-CN"];
}

// The route has checked each path segment. Select on the parsed blocks so a
// document containing only chapter aliases cannot hide a readable fallback.
export async function loadCourseDocument(
  slug: string, locale: Locale, signal: AbortSignal, read = fetch,
): Promise<CourseSource | null> {
  const route = courseRoute(slug);
  for (const language of courseSources(route.language ?? locale)) {
    if (signal.aborted) return null;
    let markdown: string;
    try {
      const response = await read(`/course/${language}/${route.slug}.md`, { signal });
      if (signal.aborted) return null;
      if (!response.ok) continue;
      markdown = await response.text();
    } catch {
      continue;
    }
    if (signal.aborted) return null;
    const parsed = parseMarkdownDocument(markdown, route.slug + ".md", route.language ? language : undefined);
    if (parsed.blocks.length) return { language, ...parsed };
  }
  return null;
}

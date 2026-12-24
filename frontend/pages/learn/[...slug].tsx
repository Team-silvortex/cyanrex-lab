import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useMemo, useState } from "react";

import MarkdownDocument from "../../src/components/MarkdownDocument";
import SidebarLayout from "../../src/components/SidebarLayout";
import { courseEditorUrl } from "../../src/domainPacks/teachingViews";
import { useI18n } from "../../src/i18n/context";
import { SUPPORTED_LOCALES, type Locale } from "../../src/i18n/lookup";

function courseSources(locale: Locale): Locale[] {
  if (locale === "zh-Hant") return ["zh-Hant", "zh-CN", "en"];
  if (locale === "zh-CN") return ["zh-CN", "en"];
  return locale === "en" ? ["en", "zh-CN"] : [locale, "en", "zh-CN"];
}

function sourceName(locale: Locale, source: Locale) {
  if (locale === "zh-Hant") {
    if (source === "zh-CN") return "簡體中文";
    if (source === "en") return "英文";
  }
  return SUPPORTED_LOCALES.find(entry => entry.code === source)?.label ?? source;
}

export default function CourseDocumentPage() {
  const { locale, t } = useI18n();
  const router = useRouter();
  const slug = useMemo(() => {
    const value = router.query.slug;
    return Array.isArray(value) && value.every((part) => /^[a-z0-9-]+$/i.test(part))
      ? value.join("/") : "";
  }, [router.query.slug]);
  const [markdown, setMarkdown] = useState("");
  const [error, setError] = useState("");
  const [usedFallback, setUsedFallback] = useState(false);
  const [fallbackLocale, setFallbackLocale] = useState<string>("");
  const [contentLocale, setContentLocale] = useState<string>(locale);
  const editorUrl = courseEditorUrl(slug);

  useEffect(() => {
    if (!slug) return;

    const controller = new AbortController();
    setError("");
    setMarkdown("");
    setUsedFallback(false);

    const candidates = courseSources(locale);
    const loadMarkdown = async () => {
      for (const candidate of candidates) {
        if (controller.signal.aborted) return;
        try {
          const response = await fetch(`/course/${candidate}/${slug}.md`, { signal: controller.signal });
          if (!response.ok) continue;
          const body = await response.text();
          if (controller.signal.aborted) return;
          setMarkdown(body);
          setContentLocale(candidate);
          const isFallback = candidate !== locale;
          setUsedFallback(isFallback);
          setFallbackLocale(isFallback ? sourceName(locale, candidate) : "");
          setError("");
          return;
        } catch (error) {
          if (controller.signal.aborted || (error as Error).name === "AbortError") return;
        }
      }
      if (!controller.signal.aborted) setError(t("learn.loadFailed"));
    };

    void loadMarkdown();
    return () => controller.abort();
  }, [slug, locale, t]);

  return (
    <SidebarLayout title={t("learn.slugTitle")}>
      <section className="panel">
        <div className="row" style={{ justifyContent: "space-between" }}>
          <Link href="/learn">{t("learn.backToCenter")}</Link>
          <span className="meta">{slug || t("learn.slugLoading")}</span>
        </div>
        {error && <p className="error">{error}</p>}
        {usedFallback && <p className="meta">{t("learn.documentFallback", { language: fallbackLocale })}</p>}
        {!error && !markdown && <p className="meta">{t("learn.slugLoading")}</p>}
        {markdown && <MarkdownDocument markdown={markdown} currentSlug={`${slug}.md`} language={contentLocale} />}
        {editorUrl && (
          <div className="row" style={{ marginTop: 20 }}>
            <Link href={editorUrl} className="button-link">
              {t("learn.openEditor")}
            </Link>
          </div>
        )}
      </section>
    </SidebarLayout>
  );
}

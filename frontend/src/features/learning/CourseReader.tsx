import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import MarkdownDocument from "../../components/MarkdownDocument";
import WorkspaceIcon from "../../components/WorkspaceIcon";
import { useI18n } from "../../i18n/context";
import { SUPPORTED_LOCALES, type Locale } from "../../i18n/lookup";
import { courseRoute, loadCourseDocument, type CourseSource } from "./courseDocument";
import type { Chapter } from "./markdownReader";

type ReaderState = { status: "loading" | "unavailable" } | { status: "ready"; source: CourseSource };

// Each (slug, locale) owns its request and chapter disclosure. Fragment links
// stay within the same reader and leave keyboard navigation intact.
export default function CourseReader({ slug }: { slug: string }) {
  const { locale } = useI18n();
  const requested = courseRoute(slug).language ?? locale;
  return <LocalizedArticle key={slug + ":" + requested} slug={slug} locale={requested} />;
}

function LocalizedArticle({ slug, locale }: { slug: string; locale: Locale }) {
  const { t, locale: uiLocale } = useI18n();
  const [state, setState] = useState<ReaderState>({ status: slug ? "loading" : "unavailable" });

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadCourseDocument(slug, locale, signal).then(source => {
      if (!signal.aborted) setState(source ? { status: "ready", source } : { status: "unavailable" });
    });
    return () => controller.abort();
  }, [slug, locale]);

  const source = state.status === "ready" ? state.source : null;
  const language = source?.language ?? locale;
  return <>
    <DocumentNavigation chapters={source?.chapters ?? []} language={language} />
    {state.status === "loading" && <p className="meta">{t("learn.slugLoading")}</p>}
    {state.status === "unavailable" && <p className="error">{t("learn.loadFailed")}</p>}
    {language !== locale && <p className="meta">
      {t("learn.documentFallback", { language: sourceName(uiLocale, language) })}
    </p>}
    {source && <MarkdownDocument blocks={source.blocks} language={language} />}
  </>;
}

function sourceName(locale: Locale, source: Locale) {
  if (locale === "zh-Hant") {
    if (source === "zh-CN") return "簡體中文";
    if (source === "en") return "英文";
  }
  return SUPPORTED_LOCALES.find(entry => entry.code === source)?.label ?? source;
}

function DocumentNavigation({ chapters, language }: { chapters: readonly Chapter[]; language: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const label = t("learn.contents");
  return <div className="row document-nav" onKeyDown={event => {
    if (event.key === "Escape" && open) {
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <Link href="/learn">{t("learn.backToCenter")}</Link>
    {chapters.length >= 3 && <>
      <button type="button" className="button-secondary" ref={toggle} aria-expanded={open} aria-controls={listId}
        onClick={() => setOpen(!open)}>
        {label}<WorkspaceIcon name="next" size={15} />
      </button>
      <nav aria-label={label} id={listId} hidden={!open}>
        <ol lang={language}>
          {chapters.map(({ id, label }) => <li key={id}>
            <a href={`#${id}`} onClick={event => {
              if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) setOpen(false);
            }}>{label}</a>
          </li>)}
        </ol>
      </nav>
    </>}
  </div>;
}

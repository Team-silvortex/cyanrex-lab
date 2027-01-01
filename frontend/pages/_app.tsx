import type { AppProps } from "next/app";
import Head from "next/head";
import { useEffect } from "react";

import { I18nProvider } from "../src/i18n/context";
import "../styles/globals.css";
import "../styles/reader.css";
import "../styles/workspace.css";
import "../styles/home.css";
import "../styles/safety.css";
import "../styles/editor.css";
import "../styles/task-draft.css";
import "../styles/document-review.css";
import "../styles/settings.css";
import "../styles/events.css";

export default function App({ Component, pageProps }: AppProps) {
  useEffect(() => {
    // Android can resize twice on rotation, leaving the still-focused field behind the keyboard.
    const touch = window.matchMedia("(pointer: coarse)");
    const revealField = () => {
      const field = document.activeElement;
      if (!touch.matches || !(field instanceof HTMLElement) ||
        !field.matches(".auth-card input, .field-label input, textarea.editor-text")) return;
      const rect = field.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      if (rect.height <= innerHeight && (rect.bottom > innerHeight || rect.top < 0 ||
        document.elementFromPoint(x, rect.top + 2) !== field)) {
        field.scrollIntoView({ block: "center", inline: "nearest" });
      }
    };
    window.addEventListener("resize", revealField);
    return () => window.removeEventListener("resize", revealField);
  }, []);
  return (
    <I18nProvider>
      <Head>
        <link rel="icon" type="image/svg+xml" href="/cyanrex.svg" />
        <meta name="viewport" content="width=device-width, initial-scale=1, interactive-widget=resizes-content" />
      </Head>
      <Component {...pageProps} />
    </I18nProvider>
  );
}

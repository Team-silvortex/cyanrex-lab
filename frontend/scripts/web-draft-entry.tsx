import { createRoot } from "react-dom/client";
import PersonalDraft, { isPersonalLocale } from "../src/features/tasks/localDraft/PersonalDraft";
import { prepareOfflineEntry } from "../src/features/tasks/localDraft/offline";

const root = createRoot(document.getElementById("root")!);
if (location.protocol === "file:") root.render(<PersonalDraft availability="file" />);
else if (!window.isSecureContext || !globalThis.crypto?.subtle) root.render(<PersonalDraft availability="unsupported" />);
else {
  const entry = new URL("/personal/draft.html", location.origin).href;
  let availability: "preparing" | "ready" | "online" | undefined;
  function refreshBookmark() {
    // URL.search and URL.hash both hide empty delimiters. The worker matches the full URL.
    const locale = location.hash.slice(1);
    const exact = location.href === entry || (isPersonalLocale(locale) && location.href === entry + "#" + locale);
    if (exact && !availability) {
      availability = "preparing";
      void prepareOfflineEntry().then(result => { availability = result; refreshBookmark(); });
    }
    root.render(<PersonalDraft availability={exact && availability ? availability : "online"}
      refreshBookmark={refreshBookmark} />);
  }
  refreshBookmark();
}

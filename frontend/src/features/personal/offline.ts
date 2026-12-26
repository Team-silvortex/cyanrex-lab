import { isPersonalLocale } from "./language";

const pages = {
  draft: ["/personal/draft.html", "/personal/offline.js"],
  files: ["/personal/files.html", "/personal/files-offline.js"],
} as const;
export type Availability = "preparing" | "ready" | "online" | "unsupported";
export type PersonalPage = (availability: Availability, refreshBookmark?: () => void) => void;

/** Bootstrap one bookmarkable page. A locale is the only supported fragment. */
export function startPersonalPage(kind: keyof typeof pages, render: PersonalPage) {
  if (!window.isSecureContext || !globalThis.crypto?.subtle) return render("unsupported");
  const [page, worker] = pages[kind];
  const scope = new URL(page, location.origin).href;
  const script = new URL(worker, location.origin).href;
  let availability: Availability | undefined;
  function refreshBookmark() {
    // URL.search and URL.hash both hide empty delimiters. The worker matches the full URL.
    const locale = location.hash.slice(1);
    const exact = location.href === scope || (isPersonalLocale(locale) && location.href === scope + "#" + locale);
    if (exact && !availability) {
      availability = "preparing";
      void prepareOfflineEntry(scope, script).then(result => { availability = result; refreshBookmark(); });
    }
    render(exact && availability ? availability : "online", refreshBookmark);
  }
  refreshBookmark();
}

/** Only the independent public page may request its offline copy. No account or content input. */
async function prepareOfflineEntry(scope: string, script: string): Promise<"ready" | "online"> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let cleanup: (() => void) | undefined;
  let finished = false;
  try {
    if (location.origin + location.pathname !== scope || location.search || !navigator.serviceWorker) return "online";
    const service = navigator.serviceWorker;
    const prepare = async () => {
      const current = await service.getRegistration(scope);
      if (finished || (current && current.scope !== scope)) return false;
      const registration = current ?? await service.register(script, { scope, updateViaCache: "none" });
      if (finished || registration?.scope !== scope) return false;
      const worker = registration.active ?? registration.installing ?? registration.waiting;
      if (!worker || worker.scriptURL !== script) return false;
      return new Promise<boolean>(resolve => {
        const check = () => {
          if (worker.state === "activated") resolve(registration.active === worker);
          if (worker.state === "redundant") resolve(false);
        };
        worker.addEventListener("statechange", check);
        cleanup = () => worker.removeEventListener("statechange", check);
        check();
      });
    };
    const bounded = new Promise<false>(resolve => { timeout = setTimeout(() => resolve(false), 12000); });
    return await Promise.race([bounded, prepare()]) ? "ready" : "online";
  } catch { return "online"; }
  finally { finished = true; clearTimeout(timeout); cleanup?.(); }
}

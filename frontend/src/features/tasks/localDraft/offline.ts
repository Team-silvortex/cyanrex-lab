/** Only the independent public page may request its offline copy. No account or content input. */
export async function prepareOfflineEntry(): Promise<"ready" | "online"> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let cleanup: (() => void) | undefined;
  let finished = false;
  try {
    const scope = new URL("/personal/draft.html", location.origin).href;
    const script = new URL("/personal/offline.js", location.origin).href;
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

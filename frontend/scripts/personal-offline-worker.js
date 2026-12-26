// The build injects the public editor and its policy. No fetch, Cache Storage or draft access.
const entry = new URL("/personal/draft.html", self.location.origin).href;
const worker = new URL("/personal/offline.js", self.location.origin).href;
// Chromium can retain the navigation fragment in the worker's request URL.
const targets = new Set([entry, ...["en", "zh-CN", "zh-Hant", "ko", "ja", "es"].map(code => entry + "#" + code)]);
self.addEventListener("fetch", event => {
  const request = event.request;
  if (self.location.href !== worker || self.registration.scope !== entry ||
      request.method !== "GET" || request.mode !== "navigate" || request.destination !== "document" ||
      !targets.has(request.url)) return;
  event.respondWith(new Response(editorDocument, { headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": editorPolicy,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
  } }));
});

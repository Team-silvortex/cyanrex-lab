/** The caller supplies an already reviewed JSON snapshot and a fixed local name. */
export function downloadLocalJson(filename: `${string}.json`, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json;charset=utf-8" }));
  try {
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = filename; anchor.hidden = true;
    document.body.appendChild(anchor);
    try { anchor.click(); } finally { anchor.remove(); }
  } finally {
    // Let the browser claim the download before releasing the object URL.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

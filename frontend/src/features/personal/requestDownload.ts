/** Caller confirms a local file. A request does not prove it was saved. */
export function requestDownload(file: File) {
  // No sender-supplied path, URL, filename or MIME type can initiate a download.
  const url = URL.createObjectURL(file.slice(0, file.size, "application/octet-stream"));
  try {
    const link = document.createElement("a");
    link.download = file.name;
    link.href = url;
    link.rel = "noopener";
    link.click();
  } finally {
    // Give the browser time to take ownership of the Blob. It provides no "saved to disk" event.
    window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

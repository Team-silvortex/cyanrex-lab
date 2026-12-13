export const MAX_EDITOR_IMPORT_BYTES = 256 * 1024;
// Picker hint only. An unrestricted chooser can request the camera on Android.
// The selected bytes still have to pass the same size and UTF-8 checks.
export const TEXT_FILE_ACCEPT = "text/*,.json,.yaml,.yml,.toml,.xml,.rs,.py,.c,.h,.cpp,.hpp,.ts,.js,.md,.sql,.sh";

/** Browsers expose LF in textarea.value. Keep untouched CRLF/CR spans in the owned source. */
export function editTextareaText(source: string, displayed: string): string {
  if (!source.includes("\r")) return displayed;
  const normalized = source.replace(/\r\n?/g, "\n");
  if (normalized === displayed) return source;
  let start = 0, end = source.length;
  let left = 0, right = displayed.length;
  while (left < normalized.length && left < right && normalized[left] === displayed[left]) {
    start += source[start] === "\r" && source[start + 1] === "\n" ? 2 : 1;
    left++;
  }
  let tail = normalized.length;
  while (tail > left && right > left && normalized[tail - 1] === displayed[right - 1]) {
    end -= source[end - 1] === "\n" && source[end - 2] === "\r" ? 2 : 1;
    tail--;
    right--;
  }
  const newline = source.match(/\r\n?|\n/)![0];
  return source.slice(0, start) + displayed.slice(left, right).replace(/\n/g, newline) + source.slice(end);
}

/** Plain UTF-8 only. Never evaluate, upload or silently repair a file. */
export function decodeEditorBytes(bytes: Uint8Array): string {
  if (bytes.byteLength > MAX_EDITOR_IMPORT_BYTES) throw new Error("editor.tooLarge");
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("editor.invalidText"); }
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error("editor.invalidText");
  return text;
}

export function safeEditorFilename(name: string): string {
  const basename = (name.split(/[/\\]/).at(-1) || "")
    .replace(/[<>:"|?*\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "_")
    // The parent bounds UTF-16 length but rejects lone surrogates. Keep truncation code-point safe.
    .trim().slice(0, 128).replace(/[\uD800-\uDBFF]$/, "").replace(/[. ]+$/, "");
  if (!basename || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(basename)) return "untitled.txt";
  return basename;
}

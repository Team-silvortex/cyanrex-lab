import type { Item } from "./snapshot";

// Display hints in shelf order. An extension says nothing about preview support
// or the contents of a linked original, which may have a different name.
const groups = [
  ["document", /\.(?:txt|md|markdown|mdown|rtf|pdf|docx?|odt|pages|pptx?|odp|key|epub|log|srt|json)$/i],
  ["table", /\.(?:csv|tsv|xlsx?|xlsm|ods|numbers)$/i],
  ["image", /\.(?:png|jpe?g|gif|webp|bmp|tiff?|svg|heic|heif|avif)$/i],
  ["audio", /\.(?:mp3|m4a|aac|wav|flac|ogg|opus|aiff?)$/i],
  ["video", /\.(?:mp4|m4v|mov|mkv|webm|avi|wmv|mpg|mpeg)$/i],
  ["archive", /\.(?:zip|7z|rar|tar|gz|tgz|bz2|xz|zst)$/i],
] as const;

export type FileGroup = typeof groups[number][0] | "other";
export type OrganizeMode = "type" | "name" | "size";

function groupRank(name: string) {
  if (name.lastIndexOf(".") <= 0) return groups.length;
  const rank = groups.findIndex(([, suffix]) => suffix.test(name));
  return rank < 0 ? groups.length : rank;
}

export function fileGroup(name: string): FileGroup {
  return groups[groupRank(name)]?.[0] ?? "other";
}

export function orderedItems(items: readonly Item[], mode: OrganizeMode, locale: string): readonly Item[] {
  // Stable sort preserves the user's order within each group and for ties.
  const ordered = items.slice();
  switch (mode) {
    case "type": return ordered.sort((a, b) => groupRank(a.name) - groupRank(b.name));
    case "size": return ordered.sort((a, b) => b.bytes - a.bytes);
    case "name": {
      const names = new Intl.Collator([locale, "en"], { numeric: true, sensitivity: "base" });
      return ordered.sort((a, b) => names.compare(a.name, b.name));
    }
    default: throw new Error("invalid");
  }
}

export function sameOrder(left: readonly Item[], right: readonly Item[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (!left[i] || left[i] !== right[i]) return false;
  }
  return true;
}

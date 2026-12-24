import { invalid, object } from "../features/tasks/payloadJson";
import type { DraftContent, PayloadConverter } from "../features/tasks/payloadConverter";
import { MAX_TEXT_BYTES } from "../features/tasks/taskDraft";

const encoder = new TextEncoder();
const formatName = "cyanrex.ebpf-lesson";
const formatVersion = 1;
export const lessonFilename = "cyanrex-ebpf-lesson.json";

export function lessonDocument(title: string, source: string, notes?: string) {
  return JSON.stringify({ format: formatName, version: formatVersion, title, source, notes });
}

function lesson(input: unknown): DraftContent {
  const { format, version, title, source, notes = "" } =
    object(input, ["format", "version", "title", "source"], ["notes"]);
  if (format !== formatName || version !== formatVersion
    || typeof title !== "string" || typeof source !== "string" || !/\P{White_Space}/u.test(source)
    || typeof notes !== "string" || encoder.encode(notes).byteLength > MAX_TEXT_BYTES) invalid();
  const items = new Map([["source", source]]);
  // Omit only permitted whitespace. Common draft validation still sees disallowed controls.
  if (/[^\t\n\r\p{Z}]/u.test(notes)) items.set("notes", notes);
  return { title, items };
}

export const ebpfLessonConverter: PayloadConverter = {
  id: "ebpf", name: formatName, version: formatVersion, maxInputBytes: 2 * 1024 * 1024,
  titleKey: "taskDraft.payloadEbpf", integerFields: ["version"], project: lesson,
  slots: [{ id: "source", language: "c", suffix: ".bpf.c" }, { id: "notes", optional: true }],
  exchange: {
    filename: lessonFilename,
    example: t => lessonDocument(t("taskDraft.payloadEbpf"),
      "/* eBPF */\n/* " + t("taskDraft.lessonDiagram") + " */\n", t("taskDraft.lessonPrompt")),
    encode: (title, items) => lessonDocument(title, items.get("source") ?? invalid(), items.get("notes")),
  },
};

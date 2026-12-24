import { ebpfLessonConverter, lessonDocument, lessonFilename } from "../../domainPacks/ebpfTeaching";
import { MAX_TEXT_BYTES } from "../tasks/taskDraft";
import { prepareTaskPayload } from "../tasks/taskPayloadAdapters";
import { invalid } from "../tasks/payloadJson";

/** Reparse through the same pinned adapter used by the recipient before offering a download. */
export function prepareLessonExport(title: string, source: string, notes: string) {
  if (typeof title !== "string" || title.length > 256 || typeof source !== "string"
    || source.length > MAX_TEXT_BYTES || typeof notes !== "string" || notes.length > MAX_TEXT_BYTES) invalid();
  const { name: format, version } = ebpfLessonConverter;
  const text = lessonDocument(title, source, notes);
  const draft = prepareTaskPayload(format, version, new TextEncoder().encode(text));
  const json = draft.payload.length === 1 ? lessonDocument(title, source) : text;
  return { filename: lessonFilename, json, draft } as const;
}

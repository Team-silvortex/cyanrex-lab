import { invalid, object } from "../features/tasks/payloadJson";
import type { DraftContent, PayloadConverter } from "../features/tasks/payloadConverter";

function meetingMinutes(input: unknown): DraftContent {
  const { title, minutes, actions = "" } = object(input, ["title", "minutes"], ["actions"]);
  if (typeof title !== "string" || typeof minutes !== "string"
    || !/\P{White_Space}/u.test(minutes) || typeof actions !== "string") invalid();
  const items = new Map([["minutes", minutes]]);
  // Only omit allowed whitespace. Other controls must reach the common text validator.
  if (/[^\t\n\r\p{Z}]/u.test(actions)) items.set("actions", actions);
  return { title, items };
}

export const meetingMinutesConverter: PayloadConverter = {
  id: "minutes", name: "cyanrex.meeting-minutes", version: 1, maxInputBytes: 256 * 1024,
  titleKey: "taskDraft.payloadMinutes", integerFields: [], project: meetingMinutes,
  slots: [{ id: "minutes" }, { id: "actions", optional: true }],
};

// Shared exact bytes between the offline library and the three-session native test.
// The two suites do not exchange user files or use live credentials.
import { createHash } from "node:crypto";

const part = 4194304, original = Buffer.alloc(part + 19, 0x36);
original[part] = 99;
const digest = data => createHash("sha256").update(data).digest();
const root = digest(Buffer.concat([digest(original.subarray(0, part)), digest(original.subarray(part))]));
const chosen = { name: "Meeting.bin", bytes: original.length, chunksSha256: root.toString("hex"),
  note: "November <agenda>" };
const card = { format: "cyanrex.references", version: 1, title: "Handoff", entries: [chosen] };
const personal = Buffer.from("Only saved in the sender's library");
const source = { ...card, entries: [{ name: "Private.bin", bytes: personal.length,
  chunksSha256: digest(digest(personal)).toString("hex"), note: "Never share this." }, chosen] };
const file = (name, buffer) => ({ name, mimeType: "application/octet-stream", buffer });

export { part, original, personal, digest, chosen, card, source, file };

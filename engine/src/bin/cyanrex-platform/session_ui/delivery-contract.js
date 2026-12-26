// The check file supplies no transport, identity or access. The selected host Task and
// current Session supply those separately. All file formats are data, never instructions.
import { prepareFirstBodySave, prepareBodyAppend, decodeSaveReceipt } from './body-contract.js';
import { sameSavedVersion, metadataBaseline } from './task-contract.js';
import { record, integer, invalid, allocation } from './task-save/taskSaveContract.js';
import { MAX_HANDOFF_BYTES, decodeTextHandoff } from './task-save/taskTextHandoff.js';

const encoder = new TextEncoder();

async function readFile(file, limit) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > limit) return invalid();
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size || bytes.byteLength > limit) return invalid();
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

export async function readCopy(file) {
  return decodeTextHandoff(await readFile(file, MAX_HANDOFF_BYTES));
}

async function digest(text) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

// Same tuple as task_store/content_delivery.rs. The actor owns the private Task.
export function fingerprint(task, revision, payload) {
  const { workspace, task_id } = task.reference;
  return digest(JSON.stringify(["cyanrex.delivery", 1, workspace.authority_id, workspace.workspace_id,
    task.owner.principal_id, task_id, revision, task.title,
    payload.map(({ filename, language, artifact }) =>
      [filename, language, artifact.artifact_id, artifact.revision_id, artifact.sha256])]));
}

function hash(value) {
  if (typeof value !== "string" || value.length !== 64 || /[^0-9a-f]/.test(value)) return invalid();
  return value;
}

async function checkFile(task, revision, proof, origin) {
  const { workspace, task_id } = task.reference;
  if (task.owner.authority_id !== workspace.authority_id) return invalid();
  const check = { format: "cyanrex.delivery-check", version: 1, origin, authority_id: workspace.authority_id,
    workspace_id: workspace.workspace_id, principal_id: task.owner.principal_id, task_id,
    revision: integer(revision, 2), fingerprint: hash(proof) };
  const checksum = await digest(JSON.stringify(check));
  return Object.freeze({ ...check, checksum });
}

export async function readCheck(file, task, origin) {
  const raw = await readFile(file, 4096);
  const input = JSON.parse(raw);
  // Reconstruct from trusted context before accepting even the revision number.
  const check = await checkFile(task, input.revision, input.fingerprint, origin);
  if (raw !== JSON.stringify(check)) return invalid();
  return check;
}

export function compareReceipt(raw, check) {
  const reply = record(decodeSaveReceipt(raw), ["schema_version", "reference", "owner", "revision", "fingerprint"]);
  const reference = record(reply.reference, ["task_id", "workspace"]);
  const workspace = record(reference.workspace, ["authority_id", "workspace_id"]);
  const owner = record(reply.owner, ["authority_id", "principal_id"]);
  if (reply.schema_version !== 1 || reply.revision !== check.revision || reference.task_id !== check.task_id
    || workspace.authority_id !== check.authority_id || workspace.workspace_id !== check.workspace_id
    || owner.authority_id !== check.authority_id || owner.principal_id !== check.principal_id) return invalid();
  return reply.fingerprint !== null && hash(reply.fingerprint) === check.fingerprint ? "matched" : "conflict";
}

export async function prepareDelivery(snapshot, copy, ids, origin, epoch) {
  const { task, manifest } = metadataBaseline(snapshot);
  if (task.revision === Number.MAX_SAFE_INTEGER || manifest.payload.length >= 32) return invalid();
  const slot = allocation(ids);
  const guard = Object.freeze({ generation: epoch, revision: task.revision, contextEpoch: epoch });
  const items = manifest.payload.map((binding, index) => Object.freeze({
    filename: binding.filename, language: binding.language, text: snapshot.contents[index].text,
  }));
  items.push(Object.freeze({ filename: copy.filename, language: copy.language, text: copy.text }));
  const edits = Object.freeze({ title: task.title, items: Object.freeze(items) });
  const prepare = manifest.payload.length ? prepareBodyAppend : prepareFirstBodySave;
  const plan = await prepare(snapshot, edits, guard, [slot]);
  const tail = items.at(-1);
  const artifact = { ...slot, sha256: await digest(tail.text) };
  const proof = await fingerprint(task, task.revision + 1, [...manifest.payload,
    { filename: tail.filename, language: tail.language, artifact }]);
  const evidence = await checkFile(task, task.revision + 1, proof, origin);
  return Object.freeze({ snapshot, copy, edits, plan, guard, evidence, check: JSON.stringify(evidence) });
}

export async function sameTarget(raw, snapshot) {
  if (snapshot?.task?.status !== "draft") return invalid();
  return sameSavedVersion(raw, snapshot);
}

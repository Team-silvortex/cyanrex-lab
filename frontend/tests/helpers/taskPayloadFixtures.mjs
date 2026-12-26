import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";

// Resolve the bundler's relative TypeScript imports only while loading the test subjects.
export async function withPayloadImports(load) {
  const resolver = registerHooks({ resolve(specifier, context, nextResolve) {
    if (/\/src\/(features\/(tasks|ebpf|files|personal)|domainPacks)\//.test(context.parentURL ?? "")
      && /^\.{1,2}\/(?:\.{2}\/)*\w+(?:\/\w+)*$/.test(specifier)) {
      return nextResolve(specifier + ".ts", context);
    }
    return nextResolve(specifier, context);
  } });
  try { return await load(); }
  finally { resolver.deregister(); }
}

export const api = await withPayloadImports(() => import("../../src/features/tasks/taskPayloadAdapters.ts"));
export const { prepareTaskPayload: prepare, TASK_PAYLOAD_ADAPTERS: adapters } = api;
export const file = path => readFile(new URL("../../../" + path, import.meta.url));
export const json = value => Buffer.from(JSON.stringify(value));
export const invalid = fn => assert.throws(fn, { name: "Error", message: "taskDraft.invalid" });
export const reject = (name, text) => invalid(() => prepare(name, 1, Buffer.from(text)));

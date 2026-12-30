import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { withFeatureImports as withPayloadImports } from "./featureImports.mjs";

export { withPayloadImports };

export const api = await withPayloadImports(() => import("../../src/features/tasks/taskPayloadAdapters.ts"));
export const { prepareTaskPayload: prepare, TASK_PAYLOAD_ADAPTERS: adapters } = api;
export const file = path => readFile(new URL("../../../" + path, import.meta.url));
export const json = value => Buffer.from(JSON.stringify(value));
export const invalid = fn => assert.throws(fn, { name: "Error", message: "taskDraft.invalid" });
export const reject = (name, text) => invalid(() => prepare(name, 1, Buffer.from(text)));

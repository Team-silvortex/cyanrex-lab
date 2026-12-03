import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("script list declares its fixed uncached SQL decoding error without changing success", async () => {
  const document = JSON.parse(await readFile(new URL("../../engine/openapi/openapi.json", import.meta.url), "utf8"));
  const responses = document.paths["/scripts"].get.responses;
  assert.deepEqual(responses[200].content["application/json"].schema, {
    type: "array", items: { $ref: "#/components/schemas/UserScript" },
  });
  const failure = responses[503];
  assert.ok(failure, "SQL row decoding failure must not masquerade as empty success");
  assert.equal(failure.headers["Cache-Control"].schema.const, "no-store");
  assert.deepEqual(failure.content["application/json"].schema, {
    type: "object",
    properties: { error: { type: "string", const: "script storage unavailable" } },
    required: ["error"], additionalProperties: false,
  });
  assert.match(failure.description, /decod/i);
  assert.match(failure.description, /fallback/i);
});

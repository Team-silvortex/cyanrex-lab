import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("current bilingual resource runner inventory and total match the exact SQL selections", async () => {
  const runners = [
    "test-task-storage.sh", "test-task-content-storage.sh", "test-artifact-storage.sh",
    "test-review-storage.sh", "test-session-task-storage.sh", "test-session-artifact-storage.sh",
    "test-session-task-inputs.sh", "test-session-review-storage.sh", "test-session-catalog-tasks.sh",
    "test-session-task-revisions.sh", "test-session-task-content.sh", "test-platform-task-content-http.sh",
  ];
  let expectedTotal = 0;
  const counts = new Map();
  for (const runner of runners) {
    const source = await readFile(new URL(`../${runner}`, import.meta.url), "utf8");
    const count = [...source.matchAll(/^  (?:\w+::)*postgres_\w+\b/gm)].length;
    assert.ok(count > 0, runner);
    counts.set(runner, count);
    expectedTotal += count;
  }
  for (const [locale, totalPattern] of [
    ["en", /These twelve runners total \*\*(\d+) selected cases\*\*/],
    ["zh-CN", /十二个 runner 共选择 \*\*(\d+) 条用例\*\*/],
  ]) {
    const guide = await readFile(new URL(`../../docs/${locale}/testing-guide.md`, import.meta.url), "utf8");
    for (const [runner, count] of counts) {
      const rows = guide.split("\n").filter(line => line.startsWith(`| \`scripts/${runner}\` |`));
      assert.equal(rows.length, 1, `${locale}/${runner}: one current inventory row`);
      assert.equal(Number(rows[0].split("|")[2].trim()), count, `${locale}/${runner}`);
    }
    const total = guide.match(totalPattern);
    assert.ok(total, `${locale}: explicit current total`);
    assert.equal(Number(total[1]), expectedTotal, `${locale}: current total, not historical execution evidence`);
  }
});

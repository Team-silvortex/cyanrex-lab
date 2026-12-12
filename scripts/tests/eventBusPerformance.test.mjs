import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { compareRuns, summarizeRuns, validateRun } from "../performance/event-bus-results.mjs";

const config = { events: 200000, users: 8, concurrency: 32, payload_size: 128,
  max_records: 20000, broadcast_buffer: 1024, runtime_workers: 4,
  prefill_per_user: 20000, warmup_events: 10000 };
const run = (p50 = 1, throughput = 10000) => ({ measurement_version: 2, total_events: 200000,
  ...config, build_profile: "release", backend: "memory", policy: "drop_oldest", verify: false,
  throughput, p50_publish_latency_ms: p50, p95_publish_latency_ms: 2,
  p99_publish_latency_ms: 3, max_publish_latency_ms: 4, avg_publish_latency_ms: 1.5 });
const thresholds = { throughput: -5, p50: 15, p95: 20, p99: 30 };

test("performance results require the full release memory workload, not legacy or partial samples", () => {
  assert.doesNotThrow(() => validateRun(run(), config));
  for (const [key, value] of Object.entries({ measurement_version: undefined, total_events: 199999,
    users: 9, concurrency: 16, payload_size: 256, max_records: 500, broadcast_buffer: 32,
    runtime_workers: 1, prefill_per_user: 0, warmup_events: 0, build_profile: "dev",
    backend: "postgres", policy: "drop_new", verify: true })) {
    assert.throws(() => validateRun({ ...run(), [key]: value }, config), undefined, key);
  }
});

test("performance results reject missing, non-finite, negative and unordered measurements", () => {
  assert.throws(() => validateRun({ ...run(), runtime_workers: undefined },
    { ...config, runtime_workers: undefined }));
  for (const value of [undefined, null, "1", Number.NaN, Number.POSITIVE_INFINITY, -1, 0]) {
    assert.throws(() => validateRun({ ...run(), throughput: value }, config));
  }
  for (const key of ["p50_publish_latency_ms", "p95_publish_latency_ms", "p99_publish_latency_ms",
    "max_publish_latency_ms", "avg_publish_latency_ms"]) {
    for (const value of [undefined, null, "0", Number.NaN, Number.POSITIVE_INFINITY, -1])
      assert.throws(() => validateRun({ ...run(), [key]: value }, config), undefined, key);
  }
  assert.throws(() => validateRun({ ...run(), p50_publish_latency_ms: 3 }, config));
  assert.throws(() => validateRun({ ...run(), p99_publish_latency_ms: 5 }, config));
});

test("multi-run aggregation keeps medians and ranges without pretending to pool event samples", () => {
  const summary = summarizeRuns([run(1, 10000), run(1.4, 8000), run(1.1, 9500)], config);
  assert.equal(summary.runs, 3);
  assert.deepEqual(summary.metrics.p50, { median: 1.1, min: 1, max: 1.4 });
  assert.deepEqual(summary.metrics.throughput, { median: 9500, min: 8000, max: 10000 });
  assert.throws(() => summarizeRuns([run()], config));
  assert.throws(() => summarizeRuns([run(), run(), { ...run(), users: 99 }], config));
});

test("the original performance thresholds still fail worse medians and preserve tail checks", () => {
  const base = summarizeRuns([run(), run(), run()], config);
  const good = summarizeRuns([run(1.1), run(1.11), run(1.12)], config);
  assert.equal(compareRuns(base, good, thresholds).passed, true);
  const bad = summarizeRuns([run(1.3), run(1.4), run(1.5)], config);
  assert.deepEqual(compareRuns(base, bad, thresholds).failures, ["p50"]);
  const slow = summarizeRuns([run(1, 9000), run(1, 9100), run(1, 9200)], config);
  assert.deepEqual(compareRuns(base, slow, thresholds).failures, ["throughput"]);
  const tail = summarizeRuns([run(), run(), run()].map(item => ({ ...item,
    p99_publish_latency_ms: 4, max_publish_latency_ms: 5 })), config);
  assert.deepEqual(compareRuns(base, tail, thresholds).failures, ["p99"]);
});

test("incomparable and zero-denominator baselines are rejected, never silently accepted", () => {
  const base = summarizeRuns([run(), run(), run()], config);
  const changed = summarizeRuns([run(), run(), run()].map(item => ({ ...item, users: 16 })),
    { ...config, users: 16 });
  assert.throws(() => compareRuns(base, changed, thresholds));
  const zero = summarizeRuns([run(0), run(0), run(0)], config);
  assert.throws(() => compareRuns(zero, base, thresholds));
  assert.throws(() => compareRuns(base, base, { ...thresholds, p50: Number.NaN }));
});

test("scheduled performance uses paired release measurements and read-only pinned tooling", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/performance-regression.yml", import.meta.url), "utf8");
  assert.match(workflow, /contents: read/);
  assert.match(workflow, /runs-on: ubuntu-24\.04/);
  // Patch releases are rustup toolchains, not guaranteed GitHub Action refs.
  assert.doesNotMatch(workflow, /uses:\s*dtolnay\/rust-toolchain@/);
  assert.match(workflow, /^    env:\n      RUSTUP_TOOLCHAIN: "1\.100\.1"\n    steps:/m);
  const install = workflow.indexOf('rustup toolchain install "$RUSTUP_TOOLCHAIN" --profile minimal');
  const verify = workflow.indexOf('test "$(rustc --version | cut -d\' \' -f2)" = "$RUSTUP_TOOLCHAIN"');
  assert.ok(install >= 0 && install < verify && verify < workflow.indexOf("node scripts/check-event-bus-performance.mjs"));
  assert.match(workflow, /fetch-depth: 0/);
  assert.match(workflow, /node scripts\/check-event-bus-performance\.mjs/);
  assert.doesNotMatch(workflow, /run:.*perf-regression-check\.sh/);
  assert.match(workflow, /path:.*result\.json/);
});

test("the reviewed source baseline keeps the original regression limits", async () => {
  const profile = JSON.parse(await readFile(new URL("../perf-baseline/event-bus-release-profile.json", import.meta.url), "utf8"));
  assert.match(profile.baseline_ref, /^[a-f0-9]{40}$/);
  assert.ok(profile.repeats >= 3);
  assert.ok(profile.runtime_workers > 1);
  assert.equal(profile.warmup_events > 0, true);
  assert.deepEqual(profile.thresholds, thresholds);
});

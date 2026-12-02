const metrics = { throughput: "throughput", p50: "p50_publish_latency_ms",
  p95: "p95_publish_latency_ms", p99: "p99_publish_latency_ms" };
const fields = ["users", "concurrency", "payload_size", "max_records", "broadcast_buffer",
  "runtime_workers", "prefill_per_user", "warmup_events"];

export function validateRun(run, config) {
  if (!run || typeof run !== "object") throw new Error("missing benchmark result");
  const expected = { measurement_version: 2, total_events: config.events,
    build_profile: "release", backend: "memory", policy: "drop_oldest", verify: false,
    ...Object.fromEntries(fields.map(key => [key, config[key]])) };
  for (const [key, value] of Object.entries(expected))
    if (value === undefined || run[key] !== value) throw new Error(`incompatible benchmark field: ${key}`);
  for (const key of [...Object.values(metrics), "max_publish_latency_ms", "avg_publish_latency_ms"])
    if (typeof run[key] !== "number" || !Number.isFinite(run[key]) || run[key] < 0)
      throw new Error(`invalid benchmark metric: ${key}`);
  if (run.throughput === 0) throw new Error("empty benchmark throughput");
  if (run.p50_publish_latency_ms > run.p95_publish_latency_ms
    || run.p95_publish_latency_ms > run.p99_publish_latency_ms
    || run.p99_publish_latency_ms > run.max_publish_latency_ms
    || run.avg_publish_latency_ms > run.max_publish_latency_ms)
    throw new Error("unordered benchmark latency measurements");
}

export function summarizeRuns(runs, config) {
  if (runs.length < 3) throw new Error("at least three complete measurements are required");
  for (const run of runs) validateRun(run, config);
  return { measurement_version: 2, workload: { events: config.events,
    ...Object.fromEntries(fields.map(key => [key, config[key]])) }, runs: runs.length,
  metrics: Object.fromEntries(Object.entries(metrics).map(([name, key]) => {
    const values = runs.map(run => run[key]).sort((a, b) => a - b);
    const mid = Math.floor(values.length / 2);
    return [name, { median: values.length % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2,
      min: values[0], max: values.at(-1) }];
  })) };
}

export function compareRuns(baseline, current, thresholds) {
  if (baseline.measurement_version !== 2 || current.measurement_version !== 2
    || baseline.runs !== current.runs
    || JSON.stringify(baseline.workload) !== JSON.stringify(current.workload))
    throw new Error("incomparable benchmark summaries");
  const deltas = {};
  const failures = [];
  for (const name of Object.keys(metrics)) {
    if (!Number.isFinite(thresholds[name])) throw new Error(`invalid ${name} threshold`);
    const before = baseline.metrics[name].median;
    const after = current.metrics[name].median;
    if (!(before > 0) || !Number.isFinite(after) || after < 0)
      throw new Error(`unmeasurable ${name} comparison`);
    deltas[name] = (after - before) / before * 100;
    if (name === "throughput" ? deltas[name] < thresholds[name] : deltas[name] > thresholds[name])
      failures.push(name);
  }
  return { passed: failures.length === 0, deltas, failures, thresholds };
}

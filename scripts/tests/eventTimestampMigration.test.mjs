import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = path => readFile(new URL(`../../engine/src/${path}`, import.meta.url), "utf8");

test("live telemetry timestamps and bounds consume owned values without a Chrono bridge", async () => {
  for (const path of [
    "models/event.rs", "services/event_bus.rs", "services/event_bus_db.rs",
    "services/event_bus/reads.rs", "services/event_bus/delete_operation.rs",
    "services/event_bus/deletion.rs",
  ]) {
    const source = await read(path);
    assert.doesNotMatch(source, /\bchrono\s*::|\bDateTime\s*</, path);
  }
  assert.match(await read("models/event.rs"), /pub timestamp: UtcTimestamp/);
  for (const path of ["services/event_bus.rs", "services/event_bus_db.rs"]) {
    const source = await read(path);
    for (const field of ["start", "end"])
      assert.match(source, new RegExp(`pub ${field}: Option<UtcTimestamp>`), path);
  }
  // Test-only old-format oracles must not be mistaken for production dependencies.
  const filter = (await read("services/event_bus_filter.rs")).split("#[cfg(test)]")[0];
  assert.doesNotMatch(filter, /\bchrono\s*::|\bDateTime\s*</);
  assert.match(filter, /UtcTimestamp::now\(\) - TimestampSpan::minutes\(minutes\)/);
});

test("relative telemetry filters preserve checked spans and the original sampling sites", async () => {
  for (const path of [
    "services/event_bus/reads.rs", "services/event_bus/delete_operation.rs",
    "services/event_bus/deletion.rs",
  ]) {
    const source = await read(path);
    assert.match(source, /TimestampSpan::try_minutes\(minutes\)\s*\.and_then\(\|duration\| UtcTimestamp::now\(\)\.checked_sub\(duration\)\)/, path);
    assert.equal([...source.matchAll(/UtcTimestamp::now\(\)/g)].length, 1, path);
  }
  const reads = await read("services/event_bus/reads.rs");
  assert.ok(reads.indexOf("filters.checked_for_read()?") < reads.indexOf("self.authoritative_pool()?"));
  assert.ok(reads.indexOf("self.start = Some") < reads.indexOf("self.since_minutes = None"));
  const sql = await read("services/event_bus_db.rs");
  assert.equal([...sql.matchAll(/UtcTimestamp::now\(\) - TimestampSpan::minutes\(minutes\)/g)].length, 2);
  assert.match(sql, /ORDER BY timestamp DESC, id DESC/);
  assert.match(sql, /timestamp: row.try_get\("timestamp"\)\?/);
});

test("all sixteen existing teaching Event clocks sample owned time at their publication sites", async () => {
  assert.doesNotMatch(await read("routes/ebpf.rs"), /\bchrono\s*::/);
  let clocks = 0;
  for (const [name, expected] of [
    ["handlers", 6], ["learning", 1], ["attachments", 1], ["ringbuf", 5], ["stream", 3],
  ]) {
    const source = await read(`routes/ebpf/${name}.inc.rs`);
    assert.doesNotMatch(source, /\bUtc\s*::|\bchrono\s*::/, name);
    const samples = [...source.matchAll(/timestamp: UtcTimestamp::now\(\)/g)].length;
    assert.equal(samples, expected, name);
    clocks += samples;
  }
  assert.equal(clocks, 16);
});

test("telemetry HTTP keeps strict trimmed input and separate CSV JSON and filename profiles", async () => {
  const source = (await read("routes/events.rs")).split("#[cfg(test)]")[0];
  assert.doesNotMatch(source, /\bchrono\s*::|\bDateTime\s*</);
  assert.match(source, /UtcTimestamp::parse_rfc3339\(raw\)/);
  assert.doesNotMatch(source, /UtcTimestamp::parse_wire/);
  assert.match(source, /let raw = value\?\.trim\(\)/);
  assert.match(source, /event.timestamp.to_rfc3339_utc_offset\(\)/);
  assert.match(source, /UtcTimestamp::now\(\).to_compact_utc\(\)/);
  assert.equal([...source.matchAll(/UtcTimestamp::now\(\)/g)].length, 1);
});

test("the original event SQL CI loop explicitly selects each timestamp regression", async () => {
  const workflow = await readFile(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  const start = workflow.indexOf("- name: Run real PostgreSQL event ordering and retention");
  const end = workflow.indexOf("- name: Run real PostgreSQL collaboration identity integration", start);
  assert.ok(start >= 0 && end > start);
  const block = workflow.slice(start, end);
  for (const selector of [
    "postgres_event_legacy_times_keep_owner_bounds_precision_and_public_json",
    "postgres_event_public_time_writes_keep_legacy_precision_and_fifo",
    "postgres_event_bad_stored_times_are_unavailable_and_same_store_recovers",
  ]) {
    assert.equal(block.split(`services::event_bus::tests::persistence::timestamps::${selector}`).length - 1, 1, selector);
  }
  for (const command of [
    '"$task_event_pg_case" -- --ignored --list | grep -Fx "$task_event_pg_case: test"',
    '"$task_event_pg_case" -- --ignored --exact --nocapture',
  ]) assert.ok(block.includes(command), command);
  for (const original of [
    "postgres_equal_timestamp_latest_page_uses_publication_order",
    "postgres_equal_timestamp_retention_does_not_sort_by_event_type",
    "postgres_timestamp_decode_failure_is_unavailable_not_a_panic",
    "postgres_settings_success_reloads_and_preserves_read_flags_and_capacity",
  ]) assert.ok(block.includes(original), original);
});

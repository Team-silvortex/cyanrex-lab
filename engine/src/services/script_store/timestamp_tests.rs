//! Cold local JSON compatibility for the UserScript timestamp cutover.
//! Synthetic snapshots only: these exercise no PostgreSQL or route authorization boundary.
use super::*;
use crate::timestamp::UtcTimestamp;
use serde_json::{json, Value};
use std::fs;

struct Fixture {
    root: PathBuf,
    store: ScriptStore,
}

impl Fixture {
    fn new() -> Self {
        let root =
            std::env::temp_dir().join(format!("cyanrex-script-timestamp-{}", Uuid::new_v4()));
        fs::create_dir(&root).unwrap();
        let data_dir = root.join("scripts");
        fs::create_dir(&data_dir).unwrap();
        let store = ScriptStore {
            data_dir,
            db_pool: None,
            ..ScriptStore::default()
        };
        Self { root, store }
    }

    fn put(&self, username: &str, records: Value) -> Vec<u8> {
        let mut bytes = serde_json::to_vec_pretty(&records).unwrap();
        bytes.extend_from_slice(b"\n\n");
        fs::write(self.store.data_dir.join(format!("{username}.json")), &bytes).unwrap();
        bytes
    }

    fn bytes(&self, username: &str) -> Vec<u8> {
        fs::read(self.store.data_dir.join(format!("{username}.json"))).unwrap()
    }

    fn reload(&self) -> ScriptStore {
        ScriptStore {
            data_dir: self.store.data_dir.clone(),
            db_pool: None,
            ..ScriptStore::default()
        }
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.root).unwrap();
    }
}

fn snapshot_record(id: &str, username: &str, created: &str, updated: &str) -> Value {
    json!({
        "id": id,
        "username": username,
        "title": "historical snapshot",
        "script": "synthetic payload",
        "created_at": created,
        "updated_at": updated,
    })
}

// This typed boundary deliberately fails to compile while UserScript still exposes Chrono.
fn native_timestamp(value: UtcTimestamp) -> UtcTimestamp {
    value
}

fn assert_timestamps(record: &UserScript, created: &str, updated: &str) {
    assert_eq!(native_timestamp(record.created_at).to_utc_string(), created);
    assert_eq!(native_timestamp(record.updated_at).to_utc_string(), updated);
    let wire = serde_json::to_value(record).unwrap();
    assert_eq!(wire["created_at"], created);
    assert_eq!(wire["updated_at"], updated);
}

#[tokio::test]
async fn cold_local_timestamp_vectors_preserve_snapshot_bytes_and_use_native_fields() {
    let f = Fixture::new();
    // Literal old JSON spellings and their existing canonical output; no parser oracle is used.
    let vectors = [
        ("2026-12-03T09:02:03+08:00", "2026-12-03T01:02:03Z"),
        (
            "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
            "2026-12-03T01:02:03Z",
        ),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        (
            "2016-12-31T23:59:60.1234567899Z",
            "2016-12-31T23:59:60.123456789Z",
        ),
        ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
        ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
        (
            "1969-12-31T23:59:59.000000001Z",
            "1969-12-31T23:59:59.000000001Z",
        ),
    ];
    let records = vectors
        .iter()
        .enumerate()
        .map(|(index, (source, _))| {
            snapshot_record(&format!("old-{index}"), "alice", source, source)
        })
        .collect::<Vec<_>>();
    let original = f.put("alice", json!(records));
    assert!(f.store.in_memory.read().await.is_empty());

    let loaded = f.store.list_for_user("alice").await.unwrap();
    assert_eq!(loaded.len(), vectors.len());
    for (index, (record, (_, expected))) in loaded.iter().zip(vectors).enumerate() {
        assert_eq!(record.id, format!("old-{index}"));
        assert_eq!(record.username, "alice");
        assert_timestamps(record, expected, expected);
    }
    assert_eq!(
        native_timestamp(loaded[3].created_at).subsec_nanoseconds(),
        1_123_456_789
    );
    assert_eq!(f.bytes("alice"), original, "a cold read is not a rewrite");
    assert_eq!(f.store.in_memory.read().await["alice"].len(), vectors.len());
    assert_eq!(
        f.reload().list_for_user("alice").await.unwrap().len(),
        vectors.len()
    );
    assert_eq!(f.bytes("alice"), original);
    assert_eq!(fs::read_dir(&f.store.data_dir).unwrap().count(), 1);
}

#[tokio::test]
async fn invalid_cold_timestamps_block_mutation_without_caching_and_allow_repair() {
    let valid = "2026-12-03T01:02:03.123456789Z";
    for invalid in [
        "2026-02-30T01:02:03Z",
        "2026-12-03T01:02:03",
        "2026-12-03T01:02:03+24:00",
        "+262143-01-01T00:00:00Z",
        "2026-12-03T01:02:03Z private-invalid-suffix",
    ] {
        for field in ["created_at", "updated_at"] {
            let f = Fixture::new();
            let mut record = snapshot_record("keep", "alice", valid, valid);
            record[field] = json!(invalid);
            let original = f.put("alice", json!([record]));

            assert!(f.store.list_for_user("alice").await.unwrap().is_empty());
            assert!(f.store.in_memory.read().await.get("alice").is_none());
            assert!(f
                .store
                .save_for_user("alice", "new", "payload")
                .await
                .is_err());
            assert_eq!(f.bytes("alice"), original);
            assert!(f.store.in_memory.read().await.get("alice").is_none());
            assert!(f.store.delete_for_user("alice", "keep").await.is_err());
            assert_eq!(f.bytes("alice"), original);
            assert!(f.store.in_memory.read().await.get("alice").is_none());
            assert_eq!(fs::read_dir(&f.store.data_dir).unwrap().count(), 1);

            let repaired = f.put(
                "alice",
                json!([snapshot_record("keep", "alice", valid, valid)]),
            );
            let loaded = f.store.list_for_user("alice").await.unwrap();
            assert_eq!(loaded.len(), 1, "same store must retry a repaired file");
            assert_eq!(loaded[0].id, "keep");
            assert_timestamps(&loaded[0], valid, valid);
            assert_eq!(f.bytes("alice"), repaired);
            assert_eq!(f.store.in_memory.read().await["alice"].len(), 1);
        }
    }
}

#[tokio::test]
async fn timestamp_migration_keeps_local_snapshot_owner_boundary() {
    let f = Fixture::new();
    let old = "\u{2003}2026-1-2T1:2:3UTC\u{a0}";
    let records = json!([snapshot_record("private", "bob", old, old)]);
    let original = f.put("alice", records.clone());
    f.put("bob", records);

    assert!(f.store.list_for_user("alice").await.unwrap().is_empty());
    assert!(f
        .store
        .save_for_user("alice", "new", "payload")
        .await
        .is_err());
    assert!(f.store.delete_for_user("alice", "private").await.is_err());
    assert_eq!(f.bytes("alice"), original);
    assert!(f.store.in_memory.read().await.get("alice").is_none());
    let own = f.store.list_for_user("bob").await.unwrap();
    assert_eq!(own.len(), 1);
    assert_eq!(own[0].username, "bob");
    assert_timestamps(&own[0], "2026-01-02T01:02:03Z", "2026-01-02T01:02:03Z");
    assert_eq!(f.bytes("bob"), original);
    assert!(f.store.in_memory.read().await.get("alice").is_none());
}

#[tokio::test]
async fn new_local_script_native_timestamps_survive_cold_reload() {
    let f = Fixture::new();
    let saved = f
        .store
        .save_for_user("alice", "new", "payload")
        .await
        .unwrap();
    let created = native_timestamp(saved.created_at);
    let updated = native_timestamp(saved.updated_at);
    assert_eq!(created, updated);
    let original = f.bytes("alice");

    let loaded = f.reload().list_for_user("alice").await.unwrap();
    assert_eq!(loaded.len(), 1);
    assert_eq!(loaded[0].id, saved.id);
    assert_eq!(native_timestamp(loaded[0].created_at), created);
    assert_eq!(native_timestamp(loaded[0].updated_at), updated);
    assert_timestamps(
        &loaded[0],
        &created.to_utc_string(),
        &updated.to_utc_string(),
    );
    assert_eq!(f.bytes("alice"), original);
}

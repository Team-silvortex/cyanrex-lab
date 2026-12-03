//! Legacy Artifact JSON times are lossless TEXT payloads, not SQL TIMESTAMPTZ columns.
use super::*;
use cyanrex_engine::timestamp::UtcTimestamp;
use serde_json::{json, Value};
use std::{ffi::OsString, future::Future, os::unix::fs::MetadataExt};

async fn with_fixture<F, Fut>(body: F)
where
    F: FnOnce(PgPool, PgPool, PathBuf) -> Fut,
    Fut: Future<Output = ()> + Send + 'static,
{
    let fixture = Fixture::ready().await;
    let cold_pool = pool_for(
        &std::env::var("CYANREX_TEST_DATABASE_URL").unwrap(),
        fixture.schema.clone(),
        2,
    )
    .await;
    let outcome = tokio::spawn(body(
        fixture.pool.clone(),
        cold_pool.clone(),
        fixture.directory.clone(),
    ))
    .await;
    // Even an assertion panic is joined before removing this fixture's schema/private files.
    cold_pool.close().await;
    fixture.cleanup().await;
    outcome.expect("Artifact timestamp acceptance failed; owned fixture was cleaned up");
}

fn owned_time(revision: &ArtifactRevision) -> UtcTimestamp {
    revision.created_at
}

fn legacy_json(revision: &ArtifactRevision, time: Value) -> String {
    let mut value = serde_json::to_value(revision).unwrap();
    value["created_at"] = time;
    // Deliberately preserve whitespace and noncanonical old time spellings in stored TEXT.
    format!(" \n{}\n ", serde_json::to_string(&value).unwrap())
}

async fn replace_snapshot(pool: &PgPool, table: &str, revision: &ArtifactRevision, raw: &str) {
    assert!([
        "collaboration_artifact_revisions",
        "collaboration_artifact_outbox"
    ]
    .contains(&table));
    assert_eq!(
        query(&format!(
            "UPDATE {table} SET snapshot = $1 WHERE revision_id = $2"
        ))
        .bind(raw)
        .bind(revision.reference.revision_id.as_uuid())
        .execute(pool)
        .await
        .unwrap()
        .rows_affected(),
        1
    );
}

async fn database_state(pool: &PgPool) -> Vec<Vec<String>> {
    let mut state = Vec::new();
    for table in [
        "collaboration_artifacts",
        "collaboration_artifact_revisions",
        "collaboration_artifact_outbox",
    ] {
        state.push(
            query(&format!(
                "SELECT row_to_json(entry)::text AS raw FROM {table} AS entry ORDER BY raw"
            ))
            .fetch_all(pool)
            .await
            .unwrap()
            .into_iter()
            .map(|row| row.get("raw"))
            .collect(),
        );
    }
    state
}

fn blobs(directory: &std::path::Path) -> Vec<(OsString, u64, u64, Vec<u8>)> {
    let mut files: Vec<_> = fs::read_dir(directory)
        .unwrap()
        .map(|entry| {
            let entry = entry.unwrap();
            let metadata = entry.metadata().unwrap();
            (
                entry.file_name(),
                metadata.dev(),
                metadata.ino(),
                fs::read(entry.path()).unwrap(),
            )
        })
        .collect();
    files.sort_by(|left, right| left.0.cmp(&right.0));
    files
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_artifacts_owned_times_cold_read_legacy_snapshot_and_outbox_without_rewriting() {
    with_fixture(|pool, cold_pool, directory| async move {
        let store = ArtifactStore::open(pool.clone(), scope(), &directory).unwrap();
        let first = store
            .create(id(), id(), owner(), draft(b"old\0\xff"))
            .await
            .unwrap();
        let latest = store
            .revise(&first.reference, id(), owner(), draft(b"new bytes"))
            .await
            .unwrap();
        let files = blobs(&directory);
        assert_eq!(files.len(), 2);
        let another = PrincipalRef {
            principal_id: id(),
            ..owner()
        };
        for (snapshot_time, event_time, expected, nanos) in [
            (
                "1970-1-1T1:0:1.123400+01:00",
                "1970-01-01T00:00:01.123400Z",
                "1970-01-01T00:00:01.123400Z",
                123_400_000,
            ),
            (
                "2000-01-01T00:00:00.000000001Z",
                "2000-01-01T01:00:00.000000001+01:00",
                "2000-01-01T00:00:00.000000001Z",
                1,
            ),
            (
                "2016-12-31T23:59:60.250000000Z",
                "2016-12-31t23:59:60.250z",
                "2016-12-31T23:59:60.250Z",
                1_250_000_000,
            ),
            (
                "-262143-01-01T00:00:00Z",
                "-262143-01-01T00:00:00Z",
                "-262143-01-01T00:00:00Z",
                0,
            ),
            (
                "+262142-12-31T23:59:59.999999999Z",
                "+262142-12-31T23:59:59.999999999Z",
                "+262142-12-31T23:59:59.999999999Z",
                999_999_999,
            ),
            (
                " \u{2003}2026-1-2T3:4:5.123456789999 UTC ",
                "2026-01-02T03:04:05.123456789Z",
                "2026-01-02T03:04:05.123456789Z",
                123_456_789,
            ),
        ] {
            for revision in [&first, &latest] {
                replace_snapshot(
                    &pool,
                    "collaboration_artifact_revisions",
                    revision,
                    &legacy_json(revision, json!(snapshot_time)),
                )
                .await;
                replace_snapshot(
                    &pool,
                    "collaboration_artifact_outbox",
                    revision,
                    &legacy_json(revision, json!(event_time)),
                )
                .await;
            }
            let persisted = database_state(&pool).await;
            // New store + independently connected pool: neither previously returned metadata
            // nor the writer's connection can stand in for cold SQL/JSON and private-file reads.
            let cold = ArtifactStore::open(cold_pool.clone(), scope(), &directory).unwrap();
            for (revision, bytes) in [
                (&first, b"old\0\xff".as_slice()),
                (&latest, b"new bytes".as_slice()),
            ] {
                let content = cold
                    .read(&revision.reference, owner())
                    .await
                    .unwrap()
                    .unwrap();
                assert_eq!(content.bytes, bytes);
                assert_eq!(content.revision.reference, revision.reference);
                assert_eq!(content.revision.reference.sha256.to_string(), digest(bytes));
                assert_eq!(content.revision.sequence, revision.sequence);
                assert_eq!(content.revision.parent, revision.parent);
                let time = owned_time(&content.revision);
                assert_eq!(time.to_utc_string(), expected);
                assert_eq!(time.subsec_nanoseconds(), nanos);
                assert_eq!(
                    serde_json::to_value(&content.revision).unwrap()["created_at"],
                    expected
                );
                assert_eq!(cold.read(&revision.reference, another).await.unwrap(), None);
            }
            assert_eq!(
                database_state(&pool).await,
                persisted,
                "reads must not canonicalize stored JSON bytes"
            );
            assert_eq!(
                blobs(&directory),
                files,
                "raw blob bytes and inodes must be unchanged"
            );
        }
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_artifacts_bad_or_unequal_json_times_reject_read_and_revise_without_writes() {
    with_fixture(|pool, cold_pool, directory| async move {
        let store = ArtifactStore::open(pool.clone(), scope(), &directory).unwrap();
        let first = store
            .create(id(), id(), owner(), draft(b"immutable\0\xff"))
            .await
            .unwrap();
        let another = PrincipalRef {
            principal_id: id(),
            ..owner()
        };
        let other = store
            .create(id(), id(), another, draft(b"other owner"))
            .await
            .unwrap();
        let original = legacy_json(&first, json!("2016-12-31T23:59:60.250Z"));
        for table in [
            "collaboration_artifact_revisions",
            "collaboration_artifact_outbox",
        ] {
            replace_snapshot(&pool, table, &first, &original).await;
        }
        let files = blobs(&directory);
        let cold = ArtifactStore::open(cold_pool, scope(), &directory).unwrap();
        for table in [
            "collaboration_artifact_revisions",
            "collaboration_artifact_outbox",
        ] {
            for invalid in [
                Value::Null,
                json!(0),
                json!([]),
                json!({}),
                json!("infinity"),
                json!("-infinity"),
                json!("+262143-01-01T00:00:00Z"),
                json!("-262144-01-01T00:00:00Z"),
                json!("2026-02-30T00:00:00Z"),
                json!("2016-12-31T23:59:60.250"),
                // Both are valid times, but neither equals the independent raw leap value.
                // The first shares its flattened POSIX nanoseconds: flattening is not equality.
                json!("2017-01-01T00:00:00.250Z"),
                json!("2016-12-31T23:59:60.251Z"),
            ] {
                replace_snapshot(&pool, table, &first, &legacy_json(&first, invalid)).await;
                let persisted = database_state(&pool).await;
                assert_eq!(
                    cold.read(&first.reference, owner()).await,
                    Err(ArtifactStoreError::InvalidRecord)
                );
                assert_eq!(
                    cold.revise(&first.reference, id(), owner(), draft(b"must not publish"))
                        .await,
                    Err(ArtifactStoreError::InvalidRecord)
                );
                assert_eq!(cold.read(&first.reference, another).await.unwrap(), None);
                assert_eq!(
                    cold.read(&other.reference, another)
                        .await
                        .unwrap()
                        .unwrap()
                        .bytes,
                    b"other owner"
                );
                assert_eq!(
                    database_state(&pool).await,
                    persisted,
                    "rejection must not rewrite any head, snapshot or outbox row"
                );
                assert_eq!(
                    blobs(&directory),
                    files,
                    "rejection must not create, replace or modify content files"
                );
                replace_snapshot(&pool, table, &first, &original).await;
                let repaired = cold.read(&first.reference, owner()).await.unwrap().unwrap();
                assert_eq!(repaired.bytes, b"immutable\0\xff");
                assert_eq!(
                    owned_time(&repaired.revision).to_utc_string(),
                    "2016-12-31T23:59:60.250Z"
                );
                assert_eq!(
                    owned_time(&repaired.revision).subsec_nanoseconds(),
                    1_250_000_000
                );
                assert_eq!(blobs(&directory), files);
            }
        }
    })
    .await;
}

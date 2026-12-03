//! Review times remain immutable JSON/TEXT values, not SQL clock columns or authority.
use super::*;
use cyanrex_engine::timestamp::UtcTimestamp;
use serde_json::{json, Value};
use std::future::Future;

async fn with_fixture<F, Fut>(body: F)
where
    F: FnOnce(PgPool, PgPool) -> Fut,
    Fut: Future<Output = ()> + Send + 'static,
{
    let fixture = Fixture::ready().await;
    let cold_pool = pool_for(
        &std::env::var("CYANREX_TEST_DATABASE_URL").unwrap(),
        fixture.schema.clone(),
        2,
    )
    .await;
    let outcome = tokio::spawn(body(fixture.pool.clone(), cold_pool.clone())).await;
    // Join before cleanup even when an assertion panics; remove only this owned namespace.
    cold_pool.close().await;
    fixture.cleanup().await;
    outcome.expect("Review timestamp acceptance failed; owned fixture was cleaned up");
}

fn owned_time(record: &ReviewRecord) -> UtcTimestamp {
    record.created_at
}

fn legacy_json(record: &ReviewRecord, time: Value) -> String {
    let mut value = serde_json::to_value(record).unwrap();
    value["created_at"] = time;
    // An ordinary read must not rewrite either these JSON bytes or old timestamp spelling.
    format!(" \n{}\n ", serde_json::to_string(&value).unwrap())
}

async fn replace_snapshot(pool: &PgPool, table: &str, record: &ReviewRecord, raw: &str) {
    assert!([
        "collaboration_review_revisions",
        "collaboration_review_outbox"
    ]
    .contains(&table));
    assert_eq!(
        query(&format!(
            "UPDATE {table} SET snapshot = $1 WHERE review_id = $2 AND revision = $3"
        ))
        .bind(raw)
        .bind(record.reference.review_id.as_uuid())
        .bind(u64::from(record.reference.revision) as i64)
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
        "collaboration_reviews",
        "collaboration_review_revisions",
        "collaboration_review_outbox",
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

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_reviews_owned_times_cold_read_legacy_history_and_outbox_without_rewriting() {
    with_fixture(|pool, cold_pool| async move {
        let store = ReviewStore::new(pool.clone(), scope());
        let first = store
            .create(id(), reviewer(), draft(artifact()))
            .await
            .unwrap();
        let latest = store
            .revise(
                first.reference,
                reviewer(),
                edit(
                    HumanReviewVerdict::ChangesRequested,
                    "Clarify the pinned text",
                ),
            )
            .await
            .unwrap();
        let rule = store
            .create(
                id(),
                reviewer(),
                ReviewDraft::rule(vec![artifact()], vec![], assessment()).unwrap(),
            )
            .await
            .unwrap();
        let another = PrincipalRef {
            principal_id: id(),
            ..reviewer()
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
            for record in [&first, &latest, &rule] {
                replace_snapshot(
                    &pool,
                    "collaboration_review_revisions",
                    record,
                    &legacy_json(record, json!(snapshot_time)),
                )
                .await;
                replace_snapshot(
                    &pool,
                    "collaboration_review_outbox",
                    record,
                    &legacy_json(record, json!(event_time)),
                )
                .await;
            }
            let persisted = database_state(&pool).await;
            // Independently connected pool + new store: metadata is decoded from real SQL,
            // including the older outbox/history, never reused from the creation result.
            let cold = ReviewStore::new(cold_pool.clone(), scope());
            for original in [&first, &latest, &rule] {
                let record = cold
                    .read(original.reference, reviewer())
                    .await
                    .unwrap()
                    .unwrap();
                assert_eq!(record.reference, original.reference);
                assert_eq!(record.reviewer, original.reviewer);
                assert_eq!(record.targets, original.targets);
                assert_eq!(record.evidence, original.evidence);
                assert_eq!(record.judgment, original.judgment);
                assert_eq!(record.supersedes, original.supersedes);
                let time = owned_time(&record);
                assert_eq!(time.to_utc_string(), expected);
                assert_eq!(time.subsec_nanoseconds(), nanos);
                assert_eq!(
                    serde_json::to_value(&record).unwrap()["created_at"],
                    expected
                );
                assert_eq!(cold.read(original.reference, another).await.unwrap(), None);
            }
            assert_eq!(first.supersedes, None);
            assert_eq!(latest.supersedes, Some(first.reference));
            assert_eq!(
                cold.revise(
                    rule.reference,
                    reviewer(),
                    edit(HumanReviewVerdict::Approved, "")
                )
                .await,
                Err(ReviewStoreError::NotAmendable)
            );
            assert_eq!(
                database_state(&pool).await,
                persisted,
                "reads and rejected rule amendments cannot rewrite any JSON, head or event"
            );
        }
        // Revision/supersedes, not wall-clock order, defines history. A later-looking old
        // timestamp cannot become current or authorize amending that old revision.
        for (record, time) in [
            (&first, "+262142-12-31T23:59:59.999999999Z"),
            (&latest, "-262143-01-01T00:00:00Z"),
        ] {
            for table in [
                "collaboration_review_revisions",
                "collaboration_review_outbox",
            ] {
                replace_snapshot(&pool, table, record, &legacy_json(record, json!(time))).await;
            }
        }
        let persisted = database_state(&pool).await;
        let cold = ReviewStore::new(cold_pool, scope());
        let historical = cold
            .read(first.reference, reviewer())
            .await
            .unwrap()
            .unwrap();
        let current = cold
            .read(latest.reference, reviewer())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(
            owned_time(&historical).to_utc_string(),
            "+262142-12-31T23:59:59.999999999Z"
        );
        assert_eq!(
            owned_time(&current).to_utc_string(),
            "-262143-01-01T00:00:00Z"
        );
        assert_eq!(historical.reference, first.reference);
        assert_eq!(current.reference, latest.reference);
        assert_eq!(current.supersedes, Some(first.reference));
        assert_eq!(
            cold.revise(
                first.reference,
                reviewer(),
                edit(HumanReviewVerdict::Commented, "stale history")
            )
            .await,
            Err(ReviewStoreError::StaleRevision)
        );
        assert_eq!(database_state(&pool).await, persisted);
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_reviews_bad_or_unequal_json_times_reject_read_and_revise_without_writes() {
    with_fixture(|pool, cold_pool| async move {
        let store = ReviewStore::new(pool.clone(), scope());
        let first = store.create(id(), reviewer(), draft(artifact())).await.unwrap();
        let another = PrincipalRef { principal_id: id(), ..reviewer() };
        let other = store.create(id(), another, draft(artifact())).await.unwrap();
        let original = legacy_json(&first, json!("2016-12-31T23:59:60.250Z"));
        for table in ["collaboration_review_revisions", "collaboration_review_outbox"] {
            replace_snapshot(&pool, table, &first, &original).await;
        }
        let cold = ReviewStore::new(cold_pool, scope());
        for table in ["collaboration_review_revisions", "collaboration_review_outbox"] {
            for invalid in [
                Value::Null, json!(0), json!([]), json!({}), json!("infinity"),
                json!("-infinity"), json!("+262143-01-01T00:00:00Z"),
                json!("-262144-01-01T00:00:00Z"), json!("2026-02-30T00:00:00Z"),
                json!("2016-12-31T23:59:60.250"),
                // Valid but unequal: flattening the raw leap and midnight must not equate them.
                json!("2017-01-01T00:00:00.250Z"), json!("2016-12-31T23:59:60.251Z"),
            ] {
                replace_snapshot(&pool, table, &first, &legacy_json(&first, invalid)).await;
                let persisted = database_state(&pool).await;
                assert_eq!(cold.read(first.reference, reviewer()).await, Err(ReviewStoreError::InvalidRecord));
                assert_eq!(cold.revise(first.reference, reviewer(), edit(HumanReviewVerdict::Commented, "must not publish")).await,
                           Err(ReviewStoreError::InvalidRecord));
                assert_eq!(cold.read(first.reference, another).await.unwrap(), None);
                assert_eq!(cold.revise(first.reference, another, edit(HumanReviewVerdict::Approved, "")).await,
                           Err(ReviewStoreError::NotFound));
                assert_eq!(cold.read(other.reference, another).await.unwrap(), Some(other.clone()));
                assert_eq!(database_state(&pool).await, persisted,
                           "bad JSON time cannot change a head, revision, outbox or another reviewer's row");
                replace_snapshot(&pool, table, &first, &original).await;
                let repaired = cold.read(first.reference, reviewer()).await.unwrap().unwrap();
                assert_eq!(repaired.reference, first.reference);
                assert_eq!(repaired.targets, first.targets);
                assert_eq!(repaired.judgment, first.judgment);
                assert_eq!(repaired.supersedes, None);
                assert_eq!(owned_time(&repaired).to_utc_string(), "2016-12-31T23:59:60.250Z");
                assert_eq!(owned_time(&repaired).subsec_nanoseconds(), 1_250_000_000);
            }
        }
    }).await;
}

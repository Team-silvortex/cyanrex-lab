//! Schema-2 timestamp JSON compatibility; no new clock-order or authorization policy.
use super::*;
use std::future::Future;
#[path = "../task_timestamps/support.rs"]
mod timestamp_support;
use timestamp_support::*;

async fn with_fixture<F, Fut>(body: F)
where
    F: FnOnce(PgPool, PgPool) -> Fut,
    Fut: Future<Output = ()> + Send + 'static,
{
    let fixture = Fixture::ready().await;
    let cold = cold_pool(fixture.schema.clone()).await;
    let outcome = tokio::spawn(body(fixture.pool.clone(), cold.clone())).await;
    cold.close().await;
    fixture.cleanup().await;
    outcome.expect("schema-2 Task timestamp acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_tasks_owned_times_cold_read_old_json_without_rewriting_or_clock_order_rules() {
    with_fixture(|pool, cold| async move {
        let store = TaskStore::new(pool.clone(), scope());
        let original = store
            .create(reference().task_id, owner(), manual())
            .await
            .unwrap();
        let other = PrincipalRef {
            principal_id: id(),
            ..owner()
        };
        let cold = TaskStore::new(cold, scope());
        for (created, updated, expected) in pairs() {
            for (side, table) in ["collaboration_tasks", "collaboration_task_outbox"]
                .into_iter()
                .enumerate()
            {
                replace_snapshot(
                    &pool,
                    table,
                    &original,
                    &time_json(&original, created[side], updated[side]),
                )
                .await;
            }
            let before = rows(&pool).await;
            let saved = cold
                .get(original.reference, owner())
                .await
                .unwrap()
                .unwrap();
            assert_times(&saved, expected);
            assert_eq!(saved.reference, original.reference);
            assert_eq!(saved.revision, original.revision);
            assert_eq!(saved.input_refs, original.input_refs);
            assert_eq!(saved.status, original.status);
            assert_eq!(cold.get(original.reference, other).await.unwrap(), None);
            assert_eq!(
                rows(&pool).await,
                before,
                "cold reads cannot normalize stored TEXT or append events"
            );
        }
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_tasks_bad_or_unequal_times_reject_reads_and_transition_without_writes() {
    with_fixture(|pool, cold| async move {
        let store = TaskStore::new(pool.clone(), scope());
        let original = store
            .create(reference().task_id, owner(), manual())
            .await
            .unwrap();
        let other = PrincipalRef {
            principal_id: id(),
            ..owner()
        };
        let healthy = store.create(id(), other, manual()).await.unwrap();
        let original_raw = leap_json(&original);
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            replace_snapshot(&pool, table, &original, &original_raw).await;
        }
        let cold = TaskStore::new(cold, scope());
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            for field in ["created_at", "updated_at"] {
                for invalid in bad_values() {
                    replace_snapshot(
                        &pool,
                        table,
                        &original,
                        &corrupt_json(&original, field, invalid),
                    )
                    .await;
                    let before = rows(&pool).await;
                    assert_eq!(
                        cold.get(original.reference, owner()).await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(
                        cold.transition(
                            original.reference,
                            owner(),
                            original.revision,
                            TaskStatus::Ready
                        )
                        .await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(cold.get(original.reference, other).await.unwrap(), None);
                    assert_eq!(
                        cold.get(healthy.reference, other).await.unwrap(),
                        Some(healthy.clone())
                    );
                    assert_eq!(rows(&pool).await, before);
                    replace_snapshot(&pool, table, &original, &original_raw).await;
                    let repaired = cold
                        .get(original.reference, owner())
                        .await
                        .unwrap()
                        .unwrap();
                    assert_times(&repaired, ["2016-12-31T23:59:60.250Z"; 2]);
                }
            }
        }
    })
    .await;
}

//! Schema-3 timestamps are JSON metadata; manifests, schema admission and ownership stay intact.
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
    outcome.expect("schema-3 Task timestamp acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_task_content_owned_times_cold_read_old_json_and_manifest_without_rewriting() {
    with_fixture(|pool, cold| async move {
        let store = TaskContentStore::new(pool.clone(), scope());
        let original = store
            .create(reference().task_id, owner(), manifest())
            .await
            .unwrap();
        let other = PrincipalRef {
            principal_id: id(),
            ..owner()
        };
        let cold = TaskContentStore::new(cold, scope());
        for (created, updated, expected) in pairs() {
            for (side, table) in ["collaboration_tasks", "collaboration_task_outbox"]
                .into_iter()
                .enumerate()
            {
                replace_snapshot(
                    &pool,
                    table,
                    &original.task,
                    &time_json(&original.task, created[side], updated[side]),
                )
                .await;
            }
            let before = rows(&pool).await;
            let saved = cold
                .get(original.task.reference, owner())
                .await
                .unwrap()
                .unwrap();
            assert_times(&saved.task, expected);
            assert_eq!(saved.manifest, original.manifest);
            assert_eq!(saved.task.input_refs, original.task.input_refs);
            assert_eq!(saved.task.reference, original.task.reference);
            assert_eq!(saved.task.revision, original.task.revision);
            assert_eq!(saved.task.status, original.task.status);
            assert_eq!(
                cold.get(original.task.reference, other).await.unwrap(),
                None
            );
            assert_eq!(
                rows(&pool).await,
                before,
                "no snapshot, manifest or outbox rewrite on read"
            );
        }
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_task_content_bad_or_unequal_times_reject_reads_and_edits_without_writes() {
    with_fixture(|pool, cold| async move {
        let store = TaskContentStore::new(pool.clone(), scope());
        let original = store
            .create(reference().task_id, owner(), manifest())
            .await
            .unwrap();
        let other = PrincipalRef {
            principal_id: id(),
            ..owner()
        };
        let healthy = store.create(id(), other, manifest()).await.unwrap();
        let original_raw = leap_json(&original.task);
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            replace_snapshot(&pool, table, &original.task, &original_raw).await;
        }
        let cold = TaskContentStore::new(cold, scope());
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            for field in ["created_at", "updated_at"] {
                for invalid in bad_values() {
                    replace_snapshot(
                        &pool,
                        table,
                        &original.task,
                        &corrupt_json(&original.task, field, invalid),
                    )
                    .await;
                    let before = rows(&pool).await;
                    assert_eq!(
                        cold.get(original.task.reference, owner()).await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(
                        cold.replace(
                            original.task.reference,
                            owner(),
                            original.task.revision,
                            content("must not publish", vec![artifact()])
                        )
                        .await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(
                        cold.transition(
                            original.task.reference,
                            owner(),
                            original.task.revision,
                            TaskStatus::Ready
                        )
                        .await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(
                        cold.get(original.task.reference, other).await.unwrap(),
                        None
                    );
                    assert_eq!(
                        cold.get(healthy.task.reference, other).await.unwrap(),
                        Some(healthy.clone())
                    );
                    assert_eq!(rows(&pool).await, before);
                    replace_snapshot(&pool, table, &original.task, &original_raw).await;
                    let repaired = cold
                        .get(original.task.reference, owner())
                        .await
                        .unwrap()
                        .unwrap();
                    assert_times(&repaired.task, ["2016-12-31T23:59:60.250Z"; 2]);
                    assert_eq!(repaired.manifest, original.manifest);
                }
            }
        }
    })
    .await;
}

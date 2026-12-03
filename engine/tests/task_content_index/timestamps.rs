//! Timestamp faults cannot be hidden by metadata projection, owner filtering or lookahead.
use super::*;
use cyanrex_engine::services::task_store::TaskContentStore;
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
    outcome.expect("Task index timestamp acceptance failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_content_index_owned_times_project_old_json_without_rewriting_or_time_ordering() {
    with_fixture(|pool, cold| async move {
        let store = TaskContentStore::new(pool.clone(), scope());
        let first = store
            .create(task(1).task_id, owner(), manifest(1))
            .await
            .unwrap();
        let second = store
            .create(task(2).task_id, owner(), manifest(2))
            .await
            .unwrap();
        let index = TaskContentIndexStore::new(cold.clone(), scope());
        let cold = TaskContentStore::new(cold, scope());
        for (created, updated, expected) in pairs() {
            for original in [&first, &second] {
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
            }
            let before = rows(&pool).await;
            let page = index.list(owner(), None, Some(1)).await.unwrap();
            assert_eq!(page.entries.len(), 1);
            assert_eq!(page.entries[0].reference, task(1));
            assert_eq!(page.next_after, Some(task(1)));
            assert_eq!(page.entries[0].updated_at.to_utc_string(), expected[1]);
            let tail = index.list(owner(), page.next_after, Some(1)).await.unwrap();
            assert_eq!(tail.entries.len(), 1);
            assert_eq!(tail.entries[0].reference, task(2));
            assert_eq!(tail.entries[0].updated_at.to_utc_string(), expected[1]);
            assert_eq!(tail.next_after, None);
            for original in [&first, &second] {
                let saved = cold
                    .get(original.task.reference, owner())
                    .await
                    .unwrap()
                    .unwrap();
                assert_times(&saved.task, expected);
                assert_eq!(saved.manifest, original.manifest);
                assert_eq!(saved.task.revision, original.task.revision);
            }
            assert_eq!(rows(&pool).await, before);
        }
        // UUID, not a wall-clock reading, orders pages across different records.
        for (original, updated) in [
            (&first, "+262142-12-31T23:59:59.999999999Z"),
            (&second, "-262143-01-01T00:00:00Z"),
        ] {
            for table in ["collaboration_tasks", "collaboration_task_outbox"] {
                replace_snapshot(
                    &pool,
                    table,
                    &original.task,
                    &time_json(&original.task, "2000-01-01T00:00:00Z", updated),
                )
                .await;
            }
        }
        let before = rows(&pool).await;
        let page = index.list(owner(), None, Some(1)).await.unwrap();
        assert_eq!(page.entries.len(), 1);
        assert_eq!(page.entries[0].reference, task(1));
        assert_eq!(page.next_after, Some(task(1)));
        assert_eq!(
            page.entries[0].updated_at.to_utc_string(),
            "+262142-12-31T23:59:59.999999999Z"
        );
        let tail = index.list(owner(), page.next_after, Some(1)).await.unwrap();
        assert_eq!(tail.entries.len(), 1);
        assert_eq!(tail.entries[0].reference, task(2));
        assert_eq!(
            tail.entries[0].updated_at.to_utc_string(),
            "-262143-01-01T00:00:00Z"
        );
        assert_eq!(tail.next_after, None);
        assert_eq!(
            rows(&pool).await,
            before,
            "reverse cross-record clocks cannot reorder or rewrite UUID pages"
        );
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_content_index_bad_times_fail_selected_and_lookahead_without_skipping_owned_rows()
{
    with_fixture(|pool, cold| async move {
        let store = TaskContentStore::new(pool.clone(), scope());
        let first = store
            .create(task(1).task_id, owner(), manifest(1))
            .await
            .unwrap();
        let bad = store
            .create(task(2).task_id, owner(), manifest(2))
            .await
            .unwrap();
        let tail = store
            .create(task(3).task_id, owner(), manifest(3))
            .await
            .unwrap();
        let other = store
            .create(task(4).task_id, other_owner(), manifest(4))
            .await
            .unwrap();
        let raw = leap_json(&bad.task);
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            replace_snapshot(&pool, table, &bad.task, &raw).await;
        }
        let index = TaskContentIndexStore::new(cold.clone(), scope());
        let cold = TaskContentStore::new(cold, scope());
        for table in ["collaboration_tasks", "collaboration_task_outbox"] {
            for field in ["created_at", "updated_at"] {
                for invalid in bad_values() {
                    replace_snapshot(
                        &pool,
                        table,
                        &bad.task,
                        &corrupt_json(&bad.task, field, invalid),
                    )
                    .await;
                    let before = rows(&pool).await;
                    for (after, limit) in [
                        (None, Some(1)),
                        (Some(first.task.reference), Some(1)),
                        (None, Some(32)),
                    ] {
                        assert_eq!(
                            index.list(owner(), after, limit).await,
                            Err(TaskStoreError::InvalidRecord)
                        );
                    }
                    assert_eq!(
                        cold.get(bad.task.reference, owner()).await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(
                        cold.transition(
                            bad.task.reference,
                            owner(),
                            bad.task.revision,
                            TaskStatus::Ready
                        )
                        .await,
                        Err(TaskStoreError::InvalidRecord)
                    );
                    assert_eq!(
                        cold.get(bad.task.reference, other_owner()).await.unwrap(),
                        None
                    );
                    let other_page = index.list(other_owner(), None, Some(1)).await.unwrap();
                    assert_eq!(other_page.entries, vec![projected(&other)]);
                    assert_eq!(
                        index
                            .list(owner(), Some(bad.task.reference), Some(32))
                            .await
                            .unwrap()
                            .entries,
                        vec![projected(&tail)]
                    );
                    assert_eq!(rows(&pool).await, before);
                    replace_snapshot(&pool, table, &bad.task, &raw).await;
                    let repaired = cold
                        .get(bad.task.reference, owner())
                        .await
                        .unwrap()
                        .unwrap();
                    assert_times(&repaired.task, ["2016-12-31T23:59:60.250Z"; 2]);
                    assert_eq!(
                        index.list(owner(), None, Some(1)).await.unwrap().entries,
                        vec![projected(&first)]
                    );
                }
            }
        }
    })
    .await;
}

use super::{fixture::*, *};
use std::time::Duration;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_concurrent_duplicate_issue_and_revoke_have_one_cas_winner() {
    let f = Fixture::ready(8).await;
    let (left, right) = tokio::join!(
        f.store.issue(id(1), intent(1, 0)),
        f.store.issue(id(1), intent(1, 0))
    );
    let (first, second) = tokio::join!(
        f.store.revoke(id(1), owner(), revision(1)),
        f.store.revoke(id(1), owner(), revision(1))
    );
    let final_row = f.store.get(id(1), owner()).await;
    let snapshot = f.snapshot().await;
    f.cleanup().await;
    assert_eq!(usize::from(left.is_ok()) + usize::from(right.is_ok()), 1);
    assert_eq!(
        left.err().or(right.err()),
        Some(ReviewDelegationStoreError::Conflict)
    );
    assert_eq!(usize::from(first.is_ok()) + usize::from(second.is_ok()), 1);
    assert_eq!(
        first.as_ref().err().or(second.as_ref().err()),
        Some(&ReviewDelegationStoreError::Conflict)
    );
    assert_eq!(final_row.unwrap().unwrap().revision(), revision(2));
    assert_eq!(rows(&snapshot, HEADS).len(), 1);
    assert_eq!(rows(&snapshot, CHANGES).len(), 2);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_concurrent_quota_has_no_eviction_or_overflow() {
    let f = Fixture::ready(1).await;
    let (left, right) = tokio::join!(
        f.store.issue(id(1), intent(1, 0)),
        f.store.issue(id(2), intent(2, 0))
    );
    let snapshot = f.snapshot().await;
    f.cleanup().await;
    assert_eq!(usize::from(left.is_ok()) + usize::from(right.is_ok()), 1);
    assert_eq!(
        left.err().or(right.err()),
        Some(ReviewDelegationStoreError::QuotaExceeded)
    );
    assert_eq!(rows(&snapshot, HEADS).len(), 1);
    assert_eq!(rows(&snapshot, CHANGES).len(), 1);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_canceled_deferred_wait_rolls_back_pending_mutation() {
    let f = Fixture::ready(8).await;
    f.sql("CREATE SEQUENCE deferred_calls").await;
    f.sql(&format!("CREATE FUNCTION wait_deferred() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM nextval('{}.deferred_calls'); PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA), 829); RETURN NEW; END $$", f.schema)).await;
    f.sql(&format!("CREATE CONSTRAINT TRIGGER wait_deferred AFTER INSERT ON {CHANGES} DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION wait_deferred()")).await;
    let before = f.snapshot().await;
    let mut holder = f.pool.begin().await.unwrap();
    query("SELECT pg_advisory_xact_lock(hashtext($1),829)")
        .bind(&f.schema)
        .execute(&mut *holder)
        .await
        .unwrap();
    let store = f.store.clone();
    let running = tokio::spawn(async move { store.issue(id(1), intent(1, 0)).await });
    let mut reached = false;
    for _ in 0..200 {
        reached = query("SELECT is_called FROM deferred_calls")
            .fetch_one(&f.pool)
            .await
            .unwrap()
            .get("is_called");
        if reached {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    running.abort();
    let aborted = matches!(running.await, Err(error) if error.is_cancelled());
    holder.rollback().await.unwrap();
    // The canceled business transaction retains no committed row once its connection returns.
    let observed = f.store.get(id(1), owner()).await;
    let after = f.snapshot().await;
    f.cleanup().await;
    assert!(
        reached,
        "the actual deferred-trigger wait must have begun before cancellation"
    );
    assert!(aborted);
    assert_eq!(observed.unwrap(), None);
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_queued_writer_observes_fresh_retained_quota_after_real_wait() {
    let f = Fixture::ready(1).await;
    f.store.issue(id(1), intent(1, 0)).await.unwrap();
    let original = f.snapshot().await;
    // Make the pre-wait committed inventory empty. Restore the exact original rows only
    // after the queued business transaction has really reached its writer-fence wait.
    f.sql(&format!("DELETE FROM {CHANGES}")).await;
    f.sql(&format!("DELETE FROM {HEADS}")).await;
    let mut holder = f.pool.begin().await.unwrap();
    query(&format!(
        "LOCK TABLE {}.{MARKER},{}.{HEADS},{}.{CHANGES} IN SHARE ROW EXCLUSIVE MODE",
        f.schema, f.schema, f.schema
    ))
    .execute(&mut *holder)
    .await
    .unwrap();
    let store = f.store.clone();
    let mut running = tokio::spawn(async move { store.issue(id(2), intent(2, 0)).await });
    let mut waited = false;
    for _ in 0..200 {
        waited = query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND state='active' AND wait_event_type='Lock' AND query LIKE '%LOCK TABLE collaboration_review_delegation_schema%') AS waiting")
            .bind(&f.schema).fetch_one(&f.admin).await.unwrap().get("waiting");
        if waited {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    for table in [HEADS, CHANGES] {
        for row in rows(&original, table) {
            query(&format!("INSERT INTO {}.{table} SELECT * FROM json_populate_record(NULL::{}.{table},$1::json)", f.schema, f.schema)).bind(row).execute(&mut *holder).await.unwrap();
        }
    }
    holder.commit().await.unwrap();
    let result = tokio::time::timeout(Duration::from_secs(5), &mut running).await;
    if result.is_err() {
        running.abort();
        let _ = running.await;
    }
    let after = f.snapshot().await;
    let retained = f.store.get(id(1), owner()).await;
    let missing = f.store.get(id(2), owner()).await;
    f.cleanup().await;
    assert!(
        waited,
        "writer must actually queue behind the explicit retained table fence"
    );
    assert_eq!(
        result.unwrap().unwrap(),
        Err(ReviewDelegationStoreError::QuotaExceeded)
    );
    assert_eq!(after, original);
    assert_eq!(retained.unwrap().unwrap().id(), id(1));
    assert_eq!(missing.unwrap(), None);
}

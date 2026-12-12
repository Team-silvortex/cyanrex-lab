use super::*;
mod fixture;
use fixture::{id, Fixture};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_borrowed_read_fences_exact_owner_without_resource_lookup() {
    let f = Fixture::new().await;
    let selected_id = id();
    let original = f.issue(selected_id).await;
    sqlx::query(&format!("DROP SCHEMA {} CASCADE", f.tasks))
        .execute(&f.admin)
        .await
        .unwrap();
    let mut tx = f.pool.begin().await.unwrap();
    let pending = f
        .store
        .read_owned_in_transaction(&mut tx, selected_id, f.owner)
        .await
        .unwrap();
    f.store
        .verify_read_in_transaction(&mut tx, &pending)
        .await
        .unwrap();
    let fences: i64 = sqlx::query(
        "SELECT count(*) AS count FROM pg_catalog.pg_locks l
        JOIN pg_catalog.pg_class c ON c.oid=l.relation
        WHERE l.pid=pg_backend_pid() AND l.granted AND l.mode='ShareLock'
        AND c.relnamespace=current_schema()::regnamespace AND c.relname IN
        ('collaboration_review_delegation_schema','collaboration_review_delegations',
        'collaboration_review_delegation_changes')",
    )
    .fetch_one(&mut *tx)
    .await
    .unwrap()
    .get("count");
    tx.commit().await.unwrap();
    let actual = pending.into_record();
    sqlx::query("UPDATE collaboration_review_delegations SET intent_payload='corrupt'::bytea")
        .execute(&f.pool)
        .await
        .unwrap();
    let mut tx = f.pool.begin().await.unwrap();
    let foreign = f
        .store
        .read_owned_in_transaction(&mut tx, selected_id, f.other)
        .await
        .unwrap();
    f.store
        .verify_read_in_transaction(&mut tx, &foreign)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let same_principal_other_account =
        ReviewParticipantRef::new(f.owner.principal(), f.other.account_id());
    let mut tx = f.pool.begin().await.unwrap();
    let wrong_account = f
        .store
        .read_owned_in_transaction(&mut tx, selected_id, same_principal_other_account)
        .await
        .unwrap();
    f.store
        .verify_read_in_transaction(&mut tx, &wrong_account)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    f.cleanup().await;
    assert_eq!(actual, Some(original));
    assert_eq!(fences, 3, "all three tables must retain the read fence");
    assert_eq!(
        foreign.into_record(),
        None,
        "foreign corrupt payload is not decoded"
    );
    assert_eq!(
        wrong_account.into_record(),
        None,
        "exact account generation is required"
    );
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_borrowed_read_rejects_stale_snapshots_and_unbound_store() {
    let f = Fixture::new().await;
    let selected_id = id();
    f.issue(selected_id).await;
    let mut tx = f.pool.begin().await.unwrap();
    let pending = f
        .store
        .read_owned_in_transaction(&mut tx, selected_id, f.owner)
        .await
        .unwrap();
    tx.commit().await.unwrap();
    let mut outcomes = Vec::new();
    for isolation in ["repeatable read", "serializable"] {
        let mut tx = f.pool.begin().await.unwrap();
        sqlx::query(&format!("SET TRANSACTION ISOLATION LEVEL {isolation}"))
            .execute(&mut *tx)
            .await
            .unwrap();
        sqlx::query("SELECT count(*) FROM collaboration_review_delegations")
            .fetch_one(&mut *tx)
            .await
            .unwrap();
        let read = matches!(
            f.store
                .read_owned_in_transaction(&mut tx, selected_id, f.owner)
                .await,
            Err(ReviewDelegationStoreError::InvalidInput)
        );
        let verify = matches!(
            f.store.verify_read_in_transaction(&mut tx, &pending).await,
            Err(ReviewDelegationStoreError::InvalidInput)
        );
        let unchanged: String =
            sqlx::query("SELECT current_setting('transaction_isolation') AS value")
                .fetch_one(&mut *tx)
                .await
                .unwrap()
                .get("value");
        tx.rollback().await.unwrap();
        outcomes.push(read && verify && unchanged == isolation);
    }
    let unbound = ReviewDelegationStore::new(
        f.pool.clone(),
        f.store.scope,
        f.store.installation_id,
        &f.namespace,
        8,
    )
    .unwrap();
    let mut tx = f.pool.begin().await.unwrap();
    let rejected = matches!(
        unbound
            .read_owned_in_transaction(&mut tx, selected_id, f.owner)
            .await,
        Err(ReviewDelegationStoreError::UnsupportedSchema)
    );
    tx.rollback().await.unwrap();
    f.cleanup().await;
    assert!(outcomes.into_iter().all(|value| value));
    assert!(
        rejected,
        "metadata Session borrowing cannot adopt an unbound ledger"
    );
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_borrowed_read_retains_original_selected_and_absence() {
    let f = Fixture::new().await;
    let selected_id = id();
    f.issue(selected_id).await;
    let mut tx = f.pool.begin().await.unwrap();
    let pending = f
        .store
        .read_owned_in_transaction(&mut tx, selected_id, f.owner)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE collaboration_review_delegations SET issued_at=issued_at+1 WHERE delegation_id=$1",
    )
    .bind(selected_id.as_uuid())
    .execute(&mut *tx)
    .await
    .unwrap();
    sqlx::query("UPDATE collaboration_review_delegation_changes SET recorded_at=recorded_at+1 WHERE delegation_id=$1")
        .bind(selected_id.as_uuid()).execute(&mut *tx).await.unwrap();
    let original_rejected = matches!(
        f.store.verify_read_in_transaction(&mut tx, &pending).await,
        Err(ReviewDelegationStoreError::InvalidRecord)
    );
    tx.rollback().await.unwrap();
    let absent_id = id();
    let mut tx = f.pool.begin().await.unwrap();
    let absent = f
        .store
        .read_owned_in_transaction(&mut tx, absent_id, f.owner)
        .await
        .unwrap();
    sqlx::query(
        "UPDATE collaboration_review_delegations SET delegation_id=$1 WHERE delegation_id=$2",
    )
    .bind(absent_id.as_uuid())
    .bind(selected_id.as_uuid())
    .execute(&mut *tx)
    .await
    .unwrap();
    sqlx::query("UPDATE collaboration_review_delegation_changes SET delegation_id=$1 WHERE delegation_id=$2")
        .bind(absent_id.as_uuid()).bind(selected_id.as_uuid()).execute(&mut *tx).await.unwrap();
    let absence_rejected = matches!(
        f.store.verify_read_in_transaction(&mut tx, &absent).await,
        Err(ReviewDelegationStoreError::InvalidRecord)
    );
    tx.rollback().await.unwrap();
    let mut tx = f.pool.begin().await.unwrap();
    let absent = f
        .store
        .read_owned_in_transaction(&mut tx, absent_id, f.owner)
        .await
        .unwrap();
    sqlx::query("UPDATE collaboration_review_delegation_schema SET max_delegations=7")
        .execute(&mut *tx)
        .await
        .unwrap();
    let schema_rejected = matches!(
        f.store.verify_read_in_transaction(&mut tx, &absent).await,
        Err(ReviewDelegationStoreError::UnsupportedSchema)
    );
    tx.rollback().await.unwrap();
    f.cleanup().await;
    assert!(
        original_rejected,
        "final read may not adopt a different valid record/history"
    );
    assert!(
        absence_rejected,
        "an initially absent selection remains pinned"
    );
    assert!(
        schema_rejected,
        "absence must still retain the original schema pin"
    );
}

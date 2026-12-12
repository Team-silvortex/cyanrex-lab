use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_filters_foreign_corrupt_payload_before_decode() {
    let f = Fixture::ready(8).await;
    f.store.issue(id(1), intent(1, 0)).await.unwrap();
    f.sql(&format!(
        "UPDATE {HEADS} SET intent_payload=decode('ff','hex')"
    ))
    .await;
    f.sql(&format!(
        "UPDATE {CHANGES} SET intent_payload=decode('ff','hex')"
    ))
    .await;
    let before = f.snapshot().await;
    let foreign = participant_for(scope(), 3);
    let hidden = f.store.get(id(1), foreign).await;
    let hidden_revoke = f.store.revoke(id(1), foreign, revision(1)).await;
    let own = f.store.get(id(1), owner()).await;
    let own_revoke = f.store.revoke(id(1), owner(), revision(1)).await;
    let after = f.snapshot().await;
    f.cleanup().await;
    assert_eq!(hidden.unwrap(), None);
    assert_eq!(hidden_revoke.unwrap(), None);
    assert_eq!(own, Err(ReviewDelegationStoreError::InvalidRecord));
    assert_eq!(own_revoke, Err(ReviewDelegationStoreError::InvalidRecord));
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_selected_head_scalar_payload_and_history_must_agree() {
    let faults = [
        format!("UPDATE {HEADS} SET task_revision=task_revision+1"),
        format!("UPDATE {HEADS} SET reviewer_account_id='{}'", participant_for(scope(), 9).account_id()),
        format!("UPDATE {HEADS} SET not_before=not_before+1"),
        format!("UPDATE {HEADS} SET expires_at=expires_at+1"),
        format!("UPDATE {HEADS} SET intent_payload=convert_to('{{}}','UTF8')"),
        format!("UPDATE {CHANGES} SET intent_payload=convert_to('{{}}','UTF8')"),
        format!("UPDATE {CHANGES} SET actor_account_id='{}'", participant_for(scope(), 9).account_id()),
        format!("UPDATE {CHANGES} SET recorded_at=recorded_at+1"),
        format!("DELETE FROM {CHANGES}"),
        format!("INSERT INTO {CHANGES} SELECT delegation_id,2,actor_id,actor_account_id,recorded_at,intent_payload FROM {CHANGES}"),
    ];
    for sql in faults {
        let f = Fixture::ready(8).await;
        f.store.issue(id(1), intent(1, 0)).await.unwrap();
        f.sql(&sql).await;
        let before = f.snapshot().await;
        let get = f.store.get(id(1), owner()).await;
        let revoke = f.store.revoke(id(1), owner(), revision(1)).await;
        let after = f.snapshot().await;
        f.cleanup().await;
        assert_eq!(get, Err(ReviewDelegationStoreError::InvalidRecord), "{sql}");
        assert_eq!(
            revoke,
            Err(ReviewDelegationStoreError::InvalidRecord),
            "{sql}"
        );
        assert_eq!(after, before, "{sql}");
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_unowned_orphan_history_is_hidden_but_blocks_authorized_writes()
{
    let f = Fixture::ready(8).await;
    f.store.issue(id(1), intent(1, 0)).await.unwrap();
    f.store.issue(id(2), intent(2, 0)).await.unwrap();
    f.sql(&format!(
        "DELETE FROM {HEADS} WHERE delegation_id='{}'",
        id(1)
    ))
    .await;
    let before = f.snapshot().await;
    let missing = f.store.get(id(1), owner()).await;
    let missing_revoke = f.store.revoke(id(1), owner(), revision(1)).await;
    let fresh_write = f.store.issue(id(3), intent(3, 0)).await;
    let owned_write = f.store.revoke(id(2), owner(), revision(1)).await;
    let after = f.snapshot().await;
    f.cleanup().await;
    assert_eq!(missing.unwrap(), None);
    assert_eq!(missing_revoke.unwrap(), None);
    assert_eq!(fresh_write, Err(ReviewDelegationStoreError::InvalidRecord));
    assert_eq!(owned_write, Err(ReviewDelegationStoreError::InvalidRecord));
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_noncanonical_payload_and_revoked_chain_are_rejected() {
    for sql in [
        format!("UPDATE {HEADS} SET intent_payload=convert_to(' ','UTF8') || intent_payload; UPDATE {CHANGES} SET intent_payload=convert_to(' ','UTF8') || intent_payload"),
        format!("DELETE FROM {CHANGES} WHERE revision=1"),
        format!("UPDATE {CHANGES} SET recorded_at=recorded_at+1 WHERE revision=2"),
        format!("UPDATE {HEADS} SET issued_at=issued_at-1"),
    ] {
        let f = Fixture::ready(8).await;
        f.store.issue(id(1), intent(1, 0)).await.unwrap();
        f.store.revoke(id(1), owner(), revision(1)).await.unwrap();
        for statement in sql.split(';').map(str::trim).filter(|s| !s.is_empty()) { f.sql(statement).await; }
        let before = f.snapshot().await;
        let failed = f.store.get(id(1), owner()).await;
        let after = f.snapshot().await;
        f.cleanup().await;
        assert_eq!(failed, Err(ReviewDelegationStoreError::InvalidRecord), "{sql}");
        assert_eq!(after, before);
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_revision_order_allows_coherent_backward_clock_observations() {
    let f = Fixture::ready(8).await;
    f.store.issue(id(1), intent(1, 0)).await.unwrap();
    f.store.revoke(id(1), owner(), revision(1)).await.unwrap();
    // Fresh clock observations are not a monotonic clock. Sequence comes from revisions.
    f.sql(&format!("UPDATE {HEADS} SET revoked_at=issued_at-1"))
        .await;
    f.sql(&format!(
        "UPDATE {CHANGES} SET recorded_at=(SELECT issued_at-1 FROM {HEADS}) WHERE revision=2"
    ))
    .await;
    let before = f.snapshot().await;
    let observed = f.store.get(id(1), owner()).await;
    let after = f.snapshot().await;
    f.cleanup().await;
    let observed = observed.unwrap().unwrap();
    assert_eq!(observed.revision(), revision(2));
    assert_eq!(observed.state(), ReviewDelegationState::Revoked);
    assert_eq!(
        observed.revoked_at().unwrap().unix_seconds(),
        observed.issued_at().unix_seconds() - 1
    );
    assert_eq!(after, before);
}

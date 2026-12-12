use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_role_free_owner_reads_expired_trusted_metadata() {
    let f = Fixture::ready().await;
    let policy = f.auth.current(f.owner().principal().principal_id).await;
    let issued = f.issue(1).await;
    let before = f.snapshot().await;
    let observed = f.get(1).await;
    let after = f.snapshot().await;
    f.cleanup().await;
    assert!(policy.policy.membership.role_refs.is_empty());
    assert!(!policy.policy.deployment_granted);
    assert_eq!(observed.unwrap(), Some(issued));
    assert_eq!(after, before);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_owner_revoke_cas_preserves_exact_history() {
    let f = Fixture::ready().await;
    let issued = f.issue(1).await;
    let before = f.snapshot().await;
    assert_eq!(
        f.revoke(1, 2).await,
        Err(store_error(ReviewDelegationStoreError::Conflict))
    );
    assert_eq!(f.snapshot().await, before);
    let revoked = f.revoke(1, 1).await.unwrap().unwrap();
    let after = f.snapshot().await;
    assert_eq!(f.get(1).await.unwrap(), Some(revoked.clone()));
    assert_eq!(
        f.revoke(1, 1).await,
        Err(store_error(ReviewDelegationStoreError::Conflict))
    );
    assert_eq!(f.snapshot().await, after);
    for (name, oid, old) in &before.0 {
        let (_, new_oid, new) = after.0.iter().find(|(n, _, _)| n == name).unwrap();
        assert_eq!(new_oid, oid);
        if name == &format!("{}.{HEADS}", f.ledger.schema) {
            assert_eq!(new.len(), old.len());
        } else if name == &format!("{}.{CHANGES}", f.ledger.schema) {
            assert_eq!(new.len(), old.len() + 1);
            assert!(old.iter().all(|r| new.contains(r)));
        } else {
            assert_eq!(
                new, old,
                "unrelated Source/Registry/resource/marker rows stay exact"
            );
        }
    }
    f.cleanup().await;
    assert_eq!(revoked.id(), issued.id());
    assert_eq!(revoked.revision(), rev(2));
    assert_eq!(revoked.state(), ReviewDelegationState::Revoked);
    assert_eq!(revoked.intent(), issued.intent());
    assert_eq!(revoked.issued_at(), issued.issued_at());
    assert!(revoked.revoked_at().is_some());
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_reviewer_manager_and_missing_are_indistinguishable() {
    let f = Fixture::ready().await;
    f.issue(1).await;
    let before = f.snapshot().await;
    // The reviewer is also the deployment manager, neither grants ownership of this ledger record.
    for seed in [1, 999] {
        assert_eq!(f.get_as(&f.auth.manager_token, seed).await.unwrap(), None);
        assert_eq!(
            f.revoke_as(&f.auth.manager_token, seed, 1).await.unwrap(),
            None
        );
    }
    assert_eq!(f.get(999).await.unwrap(), None);
    assert_eq!(f.revoke(999, 1).await.unwrap(), None);
    assert_eq!(f.snapshot().await, before);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_foreign_corrupt_body_is_filtered_before_decode() {
    let f = Fixture::ready().await;
    f.issue(1).await;
    query(&format!(
        "UPDATE {}.{HEADS} SET intent_payload=$1",
        f.ledger.schema
    ))
    .bind(b"{".as_slice())
    .execute(&f.ledger.admin)
    .await
    .unwrap();
    let before = f.snapshot().await;
    assert_eq!(f.get_as(&f.auth.manager_token, 1).await.unwrap(), None);
    assert_eq!(
        f.revoke_as(&f.auth.manager_token, 1, 1).await.unwrap(),
        None
    );
    assert_eq!(
        f.get(1).await,
        Err(store_error(ReviewDelegationStoreError::InvalidRecord))
    );
    assert_eq!(
        f.revoke(1, 1).await,
        Err(store_error(ReviewDelegationStoreError::InvalidRecord))
    );
    assert_eq!(f.snapshot().await, before);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_requires_both_owner_principal_and_account_generation() {
    let f = Fixture::ready().await;
    for (seed, owner) in [
        (
            1,
            ReviewParticipantRef::new(f.owner().principal(), f.reviewer().account_id()),
        ),
        (
            2,
            ReviewParticipantRef::new(f.reviewer().principal(), f.owner().account_id()),
        ),
    ] {
        f.ledger
            .store
            .issue(delegation(seed), f.intent(seed, owner))
            .await
            .unwrap();
    }
    let before = f.snapshot().await;
    for seed in [1, 2] {
        assert_eq!(f.get(seed).await.unwrap(), None);
        assert_eq!(f.revoke(seed, 1).await.unwrap(), None);
    }
    assert_eq!(f.snapshot().await, before);
    f.cleanup().await;
}

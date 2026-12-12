use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_empty_payload_history_reopens_and_revokes_once() {
    let f = Fixture::ready(16).await;
    let initial = f.snapshot().await;
    // Deliberately expired supplied metadata: this ledger does not grant current authority.
    let supplied = intent(1, 0);
    let issued = f.store.issue(id(1), supplied.clone()).await;
    let after_issue = f.snapshot().await;
    let observed = f.store.get(id(1), owner()).await;
    let (reopened, pool) = f.reopen().await;
    let reopened_row = reopened.get(id(1), owner()).await;
    let revoked = f.store.revoke(id(1), owner(), revision(1)).await;
    let again = f.store.revoke(id(1), owner(), revision(1)).await;
    let after_revoke = f.snapshot().await;
    pool.close().await;
    f.cleanup().await;
    let issued = issued.unwrap();
    assert_eq!(issued.id(), id(1));
    assert_eq!(issued.revision(), revision(1));
    assert_eq!(issued.state(), ReviewDelegationState::Issued);
    assert_eq!(issued.intent(), &supplied);
    assert_eq!(issued.revoked_at(), None);
    assert_eq!(issued.issued_at().subsec_nanoseconds(), 0);
    assert_eq!(observed.unwrap(), Some(issued.clone()));
    assert_eq!(reopened_row.unwrap(), Some(issued.clone()));
    let revoked = revoked.unwrap().unwrap();
    assert_eq!(revoked.revision(), revision(2));
    assert_eq!(revoked.state(), ReviewDelegationState::Revoked);
    assert_eq!(revoked.intent(), &supplied);
    assert_eq!(revoked.issued_at(), issued.issued_at());
    assert_eq!(revoked.revoked_at().unwrap().subsec_nanoseconds(), 0);
    assert_eq!(again, Err(ReviewDelegationStoreError::Conflict));
    assert_eq!(initial.oids, after_issue.oids);
    assert_eq!(initial.oids, after_revoke.oids);
    assert_eq!(rows(&initial, MARKER), rows(&after_issue, MARKER));
    assert_eq!(rows(&initial, MARKER), rows(&after_revoke, MARKER));
    assert_eq!(rows(&after_issue, HEADS).len(), 1);
    assert_eq!(rows(&after_issue, CHANGES).len(), 1);
    assert_eq!(rows(&after_revoke, HEADS).len(), 1);
    assert_eq!(rows(&after_revoke, CHANGES).len(), 2);
    assert!(rows(&after_revoke, CHANGES).contains(&rows(&after_issue, CHANGES)[0]));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_exact_32_targets_owner_account_filters_and_quota_retain_history(
) {
    let f = Fixture::ready(2).await;
    let supplied = intent(1, 32);
    let first = f.store.issue(id(1), supplied.clone()).await;
    let before_duplicate = f.snapshot().await;
    let duplicate = f.store.issue(id(1), intent(9, 0)).await;
    let after_duplicate = f.snapshot().await;
    let different_principal = participant_for(scope(), 3);
    let recycled_account =
        ReviewParticipantRef::new(owner().principal(), different_principal.account_id());
    let remapped_principal =
        ReviewParticipantRef::new(different_principal.principal(), owner().account_id());
    let mut hidden = Vec::new();
    for foreign in [different_principal, recycled_account, remapped_principal] {
        hidden.push((
            f.store.get(id(1), foreign).await,
            f.store.revoke(id(1), foreign, revision(1)).await,
        ));
    }
    let missing = f.store.revoke(id(999), owner(), revision(1)).await;
    let stale = f.store.revoke(id(1), owner(), revision(2)).await;
    let revoked = f.store.revoke(id(1), owner(), revision(1)).await;
    let second = f.store.issue(id(2), intent(2, 0)).await;
    let before_quota = f.snapshot().await;
    let full = f.store.issue(id(3), intent(3, 0)).await;
    let after_quota = f.snapshot().await;
    let final_first = f.store.get(id(1), owner()).await;
    f.cleanup().await;
    assert_eq!(first.unwrap().intent(), &supplied);
    assert_eq!(duplicate, Err(ReviewDelegationStoreError::Conflict));
    assert_eq!(before_duplicate, after_duplicate);
    for (get, revoke) in hidden {
        assert_eq!(get.unwrap(), None);
        assert_eq!(revoke.unwrap(), None);
    }
    assert_eq!(missing.unwrap(), None);
    assert_eq!(stale, Err(ReviewDelegationStoreError::Conflict));
    assert_eq!(final_first.unwrap(), revoked.unwrap());
    assert!(second.is_ok());
    assert_eq!(full, Err(ReviewDelegationStoreError::QuotaExceeded));
    assert_eq!(after_quota, before_quota);
    assert_eq!(rows(&after_quota, HEADS).len(), 2);
    assert_eq!(rows(&after_quota, CHANGES).len(), 3);
}

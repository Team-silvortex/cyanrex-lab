use super::{fixture::*, *};
use cyanrex_engine::services::collaboration_identity_store::{
    LegacyIdentityAction, LegacyIdentityCommand,
};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_owner_logout_then_retirement() {
    let f = Fixture::ready().await;
    let task = f.create(vec![f.artifact(b"Memo").await]).await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    f.auth.source.logout(&f.auth.learner_token).await.unwrap();
    assert!(f.read(key).await.unwrap().is_some());
    f.auth
        .store
        .apply_legacy_identity_command(&LegacyIdentityCommand {
            command_id: id(),
            actor: f.auth.manager.principal.reference,
            workspace: scope(),
            action: LegacyIdentityAction::Retire {
                username: f.auth.learner.binding.username.clone(),
                account_id: f.owner.account_id(),
                expected_principal: f.owner.principal().principal_id,
            },
        })
        .await
        .unwrap();
    assert!(f.read(key).await.unwrap().is_none());
    let (_, replacement) = f.replace_retired_learner().await;
    assert_ne!(replacement, f.owner.principal());
    assert!(f.read(key).await.unwrap().is_none());
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_reviewer_session_and_membership() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    assert!(f.read_as("invalid", key, origins::rev(1)).await.is_err());
    assert!(f.read(key).await.unwrap().is_some());
    for status in [MembershipStatus::Suspended, MembershipStatus::Active] {
        let current = f.auth.current(f.reviewer.principal().principal_id).await;
        let mut desired = current.policy;
        desired.membership.status = status;
        f.auth
            .source
            .apply_session_policy_command(
                &f.auth.manager_token,
                &SessionPolicyCommand {
                    command_id: id(),
                    expected_revision: Some(current.revision),
                    desired,
                },
            )
            .await
            .unwrap();
        let result = f.read(key).await;
        if status == MembershipStatus::Suspended {
            assert!(result.is_err());
        } else {
            assert!(result.unwrap().is_some());
        }
    }
    f.auth.source.logout(&f.auth.target_token).await.unwrap();
    assert!(f.read(key).await.is_err());
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_foreign_corrupt_record_is_filtered() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    let other = id();
    f.issue(other, f.intent(&task.task)).await.unwrap();
    // A different incarnation of the same reviewer must not match, even if the record would
    // fail full decoding. Keep both records in the ledger to detect an accidental global scan.
    f.sql(&format!(
        "UPDATE {HEADS} SET reviewer_account_id='{}' WHERE delegation_id='{key}'",
        Uuid::new_v4()
    ))
    .await;
    assert!(f.read(key).await.unwrap().is_none());
    f.sql(&format!(
        "UPDATE {HEADS} SET reviewer_account_id='{}' WHERE delegation_id='{key}'",
        f.reviewer.account_id().as_uuid()
    ))
    .await;
    assert!(f.read(key).await.unwrap().is_some());

    for table in [CHANGES, HEADS] {
        // First damage the history alone, then the head. Non-recipients cannot use corruption
        // as an oracle for the record's existence, and the selected reviewer gets no work.
        f.sql(&format!(
            "UPDATE {table} SET intent_payload=decode('00','hex') WHERE delegation_id='{key}'"
        ))
        .await;
        for token in [&f.auth.manager_token, &f.auth.learner_token] {
            assert!(f
                .read_as(token, key, origins::rev(1))
                .await
                .unwrap()
                .is_none());
        }
        assert!(f.read(key).await.is_err());
        assert!(f.read(other).await.unwrap().is_some());
    }
    f.assert_pool_restored().await;
    f.cleanup().await;
}

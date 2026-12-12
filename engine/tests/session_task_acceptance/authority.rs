use super::*;
use cyanrex_engine::services::collaboration_identity_store::{
    LegacyIdentityAction, LegacyIdentityCommand,
};

async fn membership(f: &Fixture, status: MembershipStatus) {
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
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_owner_only_and_membership() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let request = f.approved(&task.task).await;
    let pending = f.approved(&f.create(vec![]).await.task).await;
    for token in [&f.auth.target_token, &f.auth.manager_token] {
        assert!(f.accept_as(token, &request).await.unwrap().is_none());
    }
    assert!(f.accept_as("invalid", &request).await.is_err());
    assert!(f.inspect_as("invalid", &request).await.is_err());
    assert_eq!(f.accepted_count().await, 0);
    membership(&f, MembershipStatus::Suspended).await;
    f.absent(&request).await;
    membership(&f, MembershipStatus::Active).await;
    // Reviewers may sign out after submitting their opinion.
    f.auth.source.logout(&f.auth.target_token).await.unwrap();
    f.check(&f.accept(&request).await.unwrap().unwrap(), &request);
    f.check(&f.inspect(&request).await.unwrap().unwrap(), &request);
    assert!(f
        .inspect_as(&f.auth.manager_token, &request)
        .await
        .unwrap()
        .is_none());
    membership(&f, MembershipStatus::Suspended).await;
    f.absent(&request).await;
    // Restore the reviewer to isolate the subsequent owner change.
    membership(&f, MembershipStatus::Active).await;
    f.check(&f.inspect(&request).await.unwrap().unwrap(), &request);
    f.auth.source.logout(&f.auth.learner_token).await.unwrap();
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
    let (token, replacement) = f.replace_retired_learner().await;
    assert_ne!(replacement, f.owner.principal());
    assert!(f.inspect_as(&token, &request).await.unwrap().is_none());
    assert!(f.accept_as(&token, &pending).await.unwrap().is_none());
    assert_eq!(f.accepted_count().await, 1);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_revoked_preserves_history() {
    let f = Fixture::ready().await;
    let work = f.create(vec![]).await;
    let request = f.approved(&work.task).await;
    f.accept(&request).await.unwrap().unwrap();
    assert!(f
        .inspect_as(&f.auth.target_token, &request)
        .await
        .unwrap()
        .is_none());
    f.revoke(request.delegation_id).await;
    f.absent(&request).await;
    let alternate = f.approved(&work.task).await;
    assert!(matches!(
        f.accept(&alternate).await,
        Err(AcceptError::AlreadyAccepted)
    ));
    assert!(f.inspect(&alternate).await.unwrap().is_none());
    assert_eq!(f.accepted_count().await, 1);
    let stored: Uuid = query(&format!("SELECT review_id FROM {ACCEPTANCES}"))
        .fetch_one(&f.ledger)
        .await
        .unwrap()
        .get(0);
    assert_eq!(stored, request.review.review_id.as_uuid());
    f.unchanged(&work, 1).await;
    f.cleanup().await;
}

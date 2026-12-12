use super::*;
use cyanrex_engine::services::collaboration_identity_store::{
    LegacyIdentityAction, LegacyIdentityCommand,
};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_owner_offline_then_retired() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let key = f.invite(&task).await;
    let pending = f.invite(&task).await;
    f.auth.source.logout(&f.auth.learner_token).await.unwrap();
    assert!(f.submit(key).await.unwrap().is_some());
    assert!(f.opinion(key).await.is_err());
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
    assert!(f.submit(pending).await.unwrap().is_none());
    let (token, replacement) = f.replace_retired_learner().await;
    assert_ne!(replacement, f.owner.principal());
    assert!(f.submit(pending).await.unwrap().is_none());
    assert!(f.opinion_as(&token, key, rev(1)).await.unwrap().is_none());
    assert_eq!(f.totals().await, (2, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_reviewer_session_and_membership() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let key = f.invite(&task).await;
    let pending = f.invite(&task).await;
    assert!(f.submit(key).await.unwrap().is_some());
    assert!(f
        .submit_as("invalid", pending, rev(1), HumanReviewVerdict::Approved, "")
        .await
        .is_err());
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
        if status == MembershipStatus::Suspended {
            assert!(f.submit(pending).await.is_err());
            assert!(f.opinion(key).await.unwrap().is_none());
        } else {
            assert!(f.opinion(key).await.unwrap().is_some());
        }
    }
    f.auth.source.logout(&f.auth.target_token).await.unwrap();
    assert!(f.submit(pending).await.is_err());
    assert!(f.opinion(key).await.unwrap().is_some());
    assert_eq!(f.totals().await, (2, 1));
    f.cleanup().await;
}

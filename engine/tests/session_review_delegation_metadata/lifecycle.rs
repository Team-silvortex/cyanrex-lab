use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_rechecks_current_owner_session_human_membership_and_audits(
) {
    for mode in [
        "logout",
        "expired",
        "suspended",
        "retired",
        "agent",
        "identityaudit",
        "policyaudit",
    ] {
        let f = Fixture::ready().await;
        let issued = f.issue(1).await;
        let expected = match mode {
            "logout" => {
                f.auth.source.logout(&f.auth.learner_token).await.unwrap();
                session_error(SessionCommandError::InvalidSession)
            }
            "expired" => {
                query("UPDATE sessions SET expires_at=clock_timestamp()-INTERVAL '1 second' WHERE token=$1")
                    .bind(source_fixture::token_hash(&f.auth.learner_token)).execute(&f.auth.base.pool).await.unwrap();
                session_error(SessionCommandError::InvalidSession)
            }
            "suspended" => {
                let current = f.auth.current(f.owner().principal().principal_id).await;
                let mut desired = current.policy;
                desired.membership.status = MembershipStatus::Suspended;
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
                session_error(SessionCommandError::Identity(
                    IdentityStoreError::AccessDenied,
                ))
            }
            "retired" => {
                f.auth
                    .store
                    .apply_legacy_identity_command(&LegacyIdentityCommand {
                        command_id: id(),
                        actor: f.auth.manager.principal.reference,
                        workspace: scope(),
                        action: LegacyIdentityAction::Retire {
                            username: f.auth.learner.binding.username.clone(),
                            account_id: f.auth.learner.account_id,
                            expected_principal: f.auth.learner.binding.principal_id,
                        },
                    })
                    .await
                    .unwrap();
                session_error(SessionCommandError::Identity(
                    IdentityStoreError::AccessDenied,
                ))
            }
            "agent" => {
                f.auth.sql("UPDATE collaboration_principals SET kind='agent' WHERE display_name='source-learner'").await;
                session_error(SessionCommandError::Identity(
                    IdentityStoreError::InvalidRecord,
                ))
            }
            "identityaudit" => {
                f.auth
                    .sql("UPDATE collaboration_identity_schema SET version=1")
                    .await;
                session_error(SessionCommandError::Identity(
                    IdentityStoreError::IdentityAuditNotEnabled,
                ))
            }
            _ => {
                f.auth
                    .sql("UPDATE collaboration_access_schema SET version=1")
                    .await;
                session_error(SessionCommandError::Identity(
                    IdentityStoreError::AuditNotEnabled,
                ))
            }
        };
        let before = f.snapshot().await;
        assert_eq!(f.get(1).await, Err(expected), "{mode}");
        assert_eq!(f.revoke(1, 1).await, Err(expected), "{mode}");
        assert_eq!(f.snapshot().await, before);
        assert_eq!(
            f.ledger.store.get(delegation(1), f.owner()).await.unwrap(),
            Some(issued)
        );
        f.cleanup().await;
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_recreated_username_cannot_adopt_old_owner_record() {
    let f = Fixture::ready().await;
    let issued = f.issue(1).await;
    f.auth
        .store
        .apply_legacy_identity_command(&LegacyIdentityCommand {
            command_id: id(),
            actor: f.auth.manager.principal.reference,
            workspace: scope(),
            action: LegacyIdentityAction::Retire {
                username: f.auth.learner.binding.username.clone(),
                account_id: f.auth.learner.account_id,
                expected_principal: f.auth.learner.binding.principal_id,
            },
        })
        .await
        .unwrap();
    query("DELETE FROM users WHERE username=$1")
        .bind(f.auth.learner.binding.username.as_str())
        .execute(&f.auth.base.pool)
        .await
        .unwrap();
    let created = f
        .auth
        .source
        .register(&f.auth.learner.binding.username, PASSWORD)
        .await
        .unwrap();
    let token = f
        .auth
        .source
        .login(
            &created.account.username,
            PASSWORD,
            &otp(&created.bootstrap.secret),
        )
        .await
        .unwrap()
        .token;
    let rebound = f
        .auth
        .source
        .bind_session_account(
            &f.auth.manager_token,
            &SessionBindCommand {
                command_id: id(),
                workspace: scope(),
                target: created.account,
            },
        )
        .await
        .unwrap()
        .entry
        .after;
    f.auth
        .source
        .apply_session_policy_command(
            &f.auth.manager_token,
            &SessionPolicyCommand {
                command_id: id(),
                expected_revision: None,
                desired: LegacyAccessPolicy {
                    membership: Membership {
                        workspace: scope(),
                        principal_id: rebound.binding.principal_id,
                        role_refs: vec![],
                        status: MembershipStatus::Active,
                    },
                    deployment_granted: false,
                },
            },
        )
        .await
        .unwrap();
    assert_ne!(rebound.account_id, f.owner().account_id());
    assert_ne!(rebound.principal.reference, f.owner().principal());
    let before = f.snapshot().await;
    assert_eq!(f.get_as(&token, 1).await.unwrap(), None);
    assert_eq!(f.revoke_as(&token, 1, 1).await.unwrap(), None);
    assert_eq!(f.snapshot().await, before);
    assert_eq!(
        f.ledger.store.get(delegation(1), f.owner()).await.unwrap(),
        Some(issued)
    );
    f.cleanup().await;
}

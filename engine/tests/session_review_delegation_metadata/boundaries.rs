use super::{fixture::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_rejects_schema_one_without_adoption() {
    let f = Fixture::with_schema(false).await;
    f.issue(1).await;
    let before = f.snapshot().await;
    for result in [f.get(1).await, f.revoke(1, 1).await] {
        assert_eq!(
            result,
            Err(store_error(ReviewDelegationStoreError::UnsupportedSchema))
        );
    }
    assert_eq!(f.snapshot().await, before);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_revoke_survives_missing_resources_and_retired_reviewer() {
    let f = Fixture::ready().await;
    let reviewer = f.auth.bind_target().await;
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
                        principal_id: reviewer.binding.principal_id,
                        role_refs: vec![],
                        status: MembershipStatus::Active,
                    },
                    deployment_granted: false,
                },
            },
        )
        .await
        .unwrap();
    let intent = TaskReviewDelegationIntent::new(
        TaskRef {
            workspace: scope(),
            task_id: id(),
        },
        rev(17),
        f.owner(),
        ReviewParticipantRef::new(reviewer.principal.reference, reviewer.account_id),
        vec![],
        VersionedName {
            name: "sample.review".parse().unwrap(),
            version: rev(1),
        },
        ReviewDelegationValidity::new(100, 200).unwrap(),
    )
    .unwrap();
    let issued = f.ledger.store.issue(delegation(1), intent).await.unwrap();
    f.auth
        .store
        .apply_legacy_identity_command(&LegacyIdentityCommand {
            command_id: id(),
            actor: f.auth.manager.principal.reference,
            workspace: scope(),
            action: LegacyIdentityAction::Retire {
                username: reviewer.binding.username.clone(),
                account_id: reviewer.account_id,
                expected_principal: reviewer.binding.principal_id,
            },
        })
        .await
        .unwrap();
    for schema in [&f.ledger.task_schema, &f.ledger.artifact_schema] {
        f.ledger.sql(&format!("DROP SCHEMA {schema} CASCADE")).await;
    }
    assert_eq!(f.get(1).await.unwrap(), Some(issued.clone()));
    let revoked = f.revoke(1, 1).await.unwrap().unwrap();
    f.cleanup().await;
    assert_eq!(revoked.intent(), issued.intent());
    assert_eq!(revoked.state(), ReviewDelegationState::Revoked);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_rejects_wrong_source_authority_and_source_namespace() {
    let f = Fixture::ready().await;
    f.issue(1).await;
    let before = f.snapshot().await;
    let wrong = DurableAuthSource::new(f.auth.base.pool.clone(), id());
    for result in [
        wrong
            .get_session_review_delegation_metadata(
                &f.auth.learner_token,
                &f.workspace,
                delegation(1),
            )
            .await,
        wrong
            .revoke_session_review_delegation_metadata(
                &f.auth.learner_token,
                &f.workspace,
                delegation(1),
                rev(1),
            )
            .await,
    ] {
        assert_eq!(
            result,
            Err(store_error(ReviewDelegationStoreError::ScopeMismatch))
        );
    }
    let alias = f
        .auth
        .source
        .review_delegation_metadata_workspace(
            scope(),
            f.ledger.installation,
            &f.auth.base.schema,
            8,
            f.ledger.origins.mapping(true),
        )
        .unwrap();
    assert_eq!(
        f.auth
            .source
            .get_session_review_delegation_metadata(&f.auth.learner_token, &alias, delegation(1))
            .await,
        Err(SessionReviewDelegationMetadataError::InvalidNamespace)
    );
    assert_eq!(
        f.auth
            .source
            .revoke_session_review_delegation_metadata(
                &f.auth.learner_token,
                &alias,
                delegation(1),
                rev(1)
            )
            .await,
        Err(SessionReviewDelegationMetadataError::InvalidNamespace)
    );
    assert_eq!(f.snapshot().await, before);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_does_not_override_read_only_source() {
    let f = Fixture::ready().await;
    f.issue(1).await;
    let before = f.snapshot().await;
    let schema = f.auth.base.schema.clone();
    let pool = PgPoolOptions::new().max_connections(1).after_connect(move |connection, _| {
        let schema = schema.clone();
        Box::pin(async move {
            query("SELECT set_config('search_path',$1,false),set_config('default_transaction_read_only','on',false)")
                .bind(schema).execute(connection).await?;
            Ok(())
        })
    }).connect(&f.ledger.url).await.unwrap();
    let source = DurableAuthSource::new(pool.clone(), authority());
    assert!(source
        .get_session_review_delegation_metadata(&f.auth.learner_token, &f.workspace, delegation(1))
        .await
        .is_err());
    assert!(source
        .revoke_session_review_delegation_metadata(
            &f.auth.learner_token,
            &f.workspace,
            delegation(1),
            rev(1)
        )
        .await
        .is_err());
    let read_only: String = query("SHOW default_transaction_read_only")
        .fetch_one(&pool)
        .await
        .unwrap()
        .get(0);
    assert_eq!(read_only, "on");
    assert_eq!(f.snapshot().await, before);
    pool.close().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_frozen_origin_payload_drift_is_not_rebound() {
    let f = Fixture::ready().await;
    f.issue(1).await;
    f.ledger
        .sql(&format!(
            "UPDATE {}.{MARKER} SET sql_origin_payload=decode('7b7d','hex')",
            f.ledger.schema
        ))
        .await;
    let before = f.snapshot().await;
    assert_eq!(
        f.get(1).await,
        Err(store_error(ReviewDelegationStoreError::SqlOriginMismatch))
    );
    assert_eq!(
        f.revoke(1, 1).await,
        Err(store_error(ReviewDelegationStoreError::SqlOriginMismatch))
    );
    assert_eq!(f.snapshot().await, before);
    f.cleanup().await;
}

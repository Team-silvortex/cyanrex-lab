use super::*;

fn origins() -> ReviewDelegationSqlOrigins {
    ReviewDelegationSqlOrigins::new(
        ReviewSqlDatabaseOrigin::new(1, 2, 3).unwrap(),
        ReviewTaskSqlOrigin::new("private_tasks", 4, 5, 3, [6, 7, 8], [5; 3]).unwrap(),
        None,
    )
    .unwrap()
}
async fn closed() -> DurableAuthSource {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://synthetic@127.0.0.1/unused")
        .unwrap();
    pool.close().await;
    DurableAuthSource::new(pool, authority())
}
fn config(source: &DurableAuthSource) -> SessionReviewDelegationMetadataWorkspace {
    source
        .review_delegation_metadata_workspace(
            scope(),
            Uuid::new_v4(),
            "private_delegations",
            8,
            origins(),
        )
        .unwrap()
}

#[tokio::test]
async fn review_delegation_metadata_configuration_is_inert_and_source_scoped() {
    let source = closed().await;
    let _ = config(&source);
    let mut foreign = scope();
    foreign.authority_id = id();
    assert!(matches!(
        source.review_delegation_metadata_workspace(
            foreign,
            Uuid::new_v4(),
            "private_delegations",
            8,
            origins(),
        ),
        Err(SessionReviewDelegationMetadataError::Store(
            ReviewDelegationStoreError::ScopeMismatch
        ))
    ));
    for namespace in ["", "public", "pg_catalog", "bad.name"] {
        assert!(source
            .review_delegation_metadata_workspace(scope(), Uuid::new_v4(), namespace, 8, origins(),)
            .is_err());
    }
}

#[tokio::test]
async fn review_delegation_metadata_invalid_sessions_precede_storage() {
    let source = closed().await;
    let workspace = config(&source);
    for token in [
        "",
        "invalid",
        "00000000-0000-0000-0000-000000000000",
        "ABCDEF01-0000-4000-8000-000000000001",
    ] {
        let expected = Err(SessionReviewDelegationMetadataError::Session(
            SessionCommandError::InvalidSession,
        ));
        assert_eq!(
            source
                .get_session_review_delegation_metadata(token, &workspace, origin_fixture::id(1),)
                .await,
            expected
        );
        assert_eq!(
            source
                .revoke_session_review_delegation_metadata(
                    token,
                    &workspace,
                    origin_fixture::id(1),
                    origin_fixture::rev(1),
                )
                .await,
            expected
        );
    }
}

#[tokio::test]
async fn review_delegation_metadata_valid_session_dispatches_to_closed_source() {
    let source = closed().await;
    let workspace = config(&source);
    let token = Uuid::new_v4().to_string();
    let expected = Err(SessionReviewDelegationMetadataError::Session(
        SessionCommandError::Authentication(DurableAuthError::StorageUnavailable),
    ));
    assert_eq!(
        source
            .get_session_review_delegation_metadata(&token, &workspace, origin_fixture::id(1),)
            .await,
        expected
    );
    assert_eq!(
        source
            .revoke_session_review_delegation_metadata(
                &token,
                &workspace,
                origin_fixture::id(1),
                origin_fixture::rev(1),
            )
            .await,
        expected
    );
}

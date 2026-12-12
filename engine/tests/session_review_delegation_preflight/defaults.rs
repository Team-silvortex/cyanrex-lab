use super::*;

fn mapping(version: i32, artifacts: bool) -> ReviewDelegationSqlOrigins {
    ReviewDelegationSqlOrigins::new(
        ReviewSqlDatabaseOrigin::new(1, 2, 3).unwrap(),
        ReviewTaskSqlOrigin::new("private_tasks", 4, 5, version, [6, 7, 8], [5; 3]).unwrap(),
        artifacts.then(|| {
            ReviewArtifactSqlOrigin::new("private_artifacts", 9, 5, [10, 11, 12, 13], [5; 4])
                .unwrap()
        }),
    )
    .unwrap()
}

#[tokio::test]
async fn preflight_requires_exact_artifact_routing_even_before_connecting() {
    let source = input_fixture::unavailable_source().await;
    let directory = input_fixture::private_directory();
    let make = |name, scope| {
        source
            .open_artifact_workspace(name, scope, &directory)
            .unwrap()
    };
    let valid = make("private_artifacts", scope());
    let foreign = WorkspaceRef {
        workspace_id: id(),
        ..scope()
    };
    let (definitions, _) = support::catalog("Catalogue metadata");
    assert!(matches!(
        source.review_delegation_preflight_workspace(
            scope(),
            mapping(2, false),
            None,
            policy(),
            Some(&definitions)
        ),
        Err(Error::InvalidConfiguration)
    ));
    assert!(matches!(
        source.review_delegation_preflight_workspace(
            WorkspaceRef {
                authority_id: id(),
                ..scope()
            },
            mapping(2, false),
            None,
            policy(),
            None
        ),
        Err(Error::InvalidConfiguration)
    ));
    for (version, declared, handle) in [
        (3, false, None),
        (3, true, None),
        (3, true, Some(make("other_artifacts", scope()))),
        (2, true, Some(make("private_artifacts", foreign))),
        (2, false, Some(valid.clone())),
        (2, true, None),
    ] {
        assert!(matches!(
            source.review_delegation_preflight_workspace(
                scope(),
                mapping(version, declared),
                handle,
                policy(),
                None
            ),
            Err(Error::InvalidConfiguration)
        ));
    }
    let workspace: Workspace = source
        .review_delegation_preflight_workspace(
            scope(),
            mapping(3, true),
            Some(valid),
            policy(),
            None,
        )
        .unwrap();
    drop(workspace);
    fs::remove_dir(directory).unwrap();
}

#[tokio::test]
async fn preflight_rejects_invalid_sessions_and_never_falls_back_from_a_closed_source() {
    let source = input_fixture::unavailable_source().await;
    let workspace = source
        .review_delegation_preflight_workspace(scope(), mapping(2, false), None, policy(), None)
        .unwrap();
    let participant = || {
        ReviewParticipantRef::new(
            PrincipalRef {
                authority_id: authority(),
                principal_id: id(),
            },
            id(),
        )
    };
    let intent = TaskReviewDelegationIntent::new(
        TaskRef {
            workspace: scope(),
            task_id: id(),
        },
        1.try_into().unwrap(),
        participant(),
        participant(),
        vec![],
        policy(),
        ReviewDelegationValidity::new(1, 100).unwrap(),
    )
    .unwrap();
    for (token, expected) in [
        ("invalid".to_owned(), SessionCommandError::InvalidSession),
        (
            Uuid::new_v4().to_string(),
            SessionCommandError::Authentication(DurableAuthError::StorageUnavailable),
        ),
    ] {
        assert_eq!(
            source
                .preflight_session_review_delegation(&token, &workspace, &intent)
                .await,
            Err(Error::Session(expected))
        );
    }
}

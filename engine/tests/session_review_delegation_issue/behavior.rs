use super::{fixture::*, *};
use cyanrex_engine::services::collaboration_identity_store::{
    LegacyIdentityAction, LegacyIdentityCommand,
};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_role_free_empty_and_pinned_work() {
    let f = Fixture::ready().await;
    let source = &f.auth.source;
    source.logout(&f.auth.target_token).await.unwrap();
    // A misrouted database must fail before consulting the caller's Session there.
    let mut wrong = f.origins(3).await;
    wrong.database += 1;
    let mismatched = source
        .review_delegation_metadata_workspace(
            scope(),
            f.installation,
            &f.namespace,
            8,
            wrong.mapping(true),
        )
        .unwrap()
        .with_session_binding(f.issue_workspace.binding())
        .unwrap();
    assert!(matches!(
        source
            .get_session_review_delegation_metadata(&f.auth.target_token, &mismatched, id())
            .await,
        Err(MetadataError::Store(
            ReviewDelegationStoreError::SqlOriginMismatch
        ))
    ));
    let empty = f.create(vec![]).await;
    let old = f.artifact(b"Original").await;
    let text = f
        .create(vec![old.clone(), f.artifact("讨论记录".as_bytes()).await])
        .await;
    let newer = source
        .revise_session_artifact(
            &f.auth.learner_token,
            &f.artifact_workspace,
            &old,
            id(),
            input_fixture::draft(b"Incoming"),
        )
        .await
        .unwrap();
    // Matching sizes and permissions with the newer bytes are insufficient for the old pin.
    let saved = f.directory.join("saved");
    fs::rename(f.blob(&old), &saved).unwrap();
    fs::rename(f.blob(&newer.reference), f.blob(&old)).unwrap();
    let refusal = f.issue(id(), f.intent(&text.task)).await;
    fs::rename(f.blob(&old), f.blob(&newer.reference)).unwrap();
    fs::rename(saved, f.blob(&old)).unwrap();
    assert!(refusal.is_err());
    assert_eq!(f.counts().await, (0, 0));
    for work in [empty, text] {
        let intent = f.intent(&work.task);
        let key = id();
        let record = f.issue(key, intent.clone()).await.unwrap();
        assert_eq!(record.id(), key);
        assert_eq!(record.intent(), &intent);
        assert_eq!(record.state(), ReviewDelegationState::Issued);
        assert_eq!(record.revision(), origins::rev(1));
        assert_eq!(f.get(key).await, Some(record));
        f.unchanged(&work, 2).await;
    }
    assert_eq!(f.counts().await, (2, 2));
    assert_eq!(f.count_artifact("collaboration_artifact_outbox").await, 3);
    assert_eq!(f.files(), 3);
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_manual_task_without_artifacts() {
    let f = Fixture::install(false).await;
    let token = &f.auth.learner_token;
    let empty = f
        .auth
        .source
        .create_session_manual_task(token, &f.task_workspace, id(), "Meeting")
        .await
        .unwrap();
    let binary = f
        .work
        .base
        .create(token, vec![f.artifact(&[0, 255, 3]).await])
        .await;
    assert!(f.issue(id(), f.intent(&binary)).await.is_err());
    let key = id();
    let issued = f.issue(key, f.intent(&empty)).await.unwrap();
    assert_eq!(f.get(key).await, Some(issued));
    assert_eq!(f.counts().await, (1, 1));
    check_event_batches(&f, &empty).await;
    f.cleanup().await;
}

async fn check_event_batches(f: &Fixture, task: &TaskSnapshot) {
    let source = &f.auth.source;
    let token = &f.auth.learner_token;
    let workspace = f.issue_workspace.metadata();
    let mut keys: [ReviewDelegationId; 5] = std::array::from_fn(|_| id());
    keys.sort();
    for &key in &keys[1..] {
        let issued = f.issue(key, f.intent(task)).await.unwrap();
        source
            .revoke_session_review_delegation_metadata(token, workspace, key, issued.revision())
            .await
            .unwrap()
            .unwrap();
    }
    let first = source
        .read_session_review_delegation_outbox(token, workspace, &[])
        .await
        .unwrap();
    assert!(first.has_more());
    assert_eq!(first.events().len(), 8);
    assert!(first.events().windows(2).all(|pair| {
        let key =
            |event: &ReviewDelegationEvent| (event.delegation_id(), u64::from(event.revision()));
        key(&pair[0]) < key(&pair[1])
    }));
    let mut done: Vec<_> = first
        .events()
        .iter()
        .map(ReviewDelegationEvent::id)
        .collect();
    let tail = source
        .read_session_review_delegation_outbox(token, workspace, &done)
        .await
        .unwrap();
    assert_eq!(tail.events().len(), 1);
    assert!(!tail.has_more());
    done.push(tail.events()[0].id());
    // A newly committed UUID sorts before keys already seen. A high-water UUID cursor
    // would have skipped it, while acknowledging exact IDs must still find it.
    f.issue(keys[0], f.intent(task)).await.unwrap();
    let late = source
        .read_session_review_delegation_outbox(token, workspace, &done)
        .await
        .unwrap();
    assert_eq!(late.events().len(), 1);
    assert_eq!(late.events()[0].delegation_id(), keys[0]);
    assert!(!late.has_more());
    assert_eq!(f.counts().await, (6, 10));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_rejects_invalid_claims_and_expiry() {
    let f = Fixture::ready().await;
    let task = f
        .create(vec![
            f.artifact(b"first").await,
            f.artifact(b"second").await,
        ])
        .await
        .task;
    let key = id();
    let valid = f.intent(&task);
    assert!(matches!(
        f.auth
            .source
            .issue_session_review_delegation("invalid", &f.issue_workspace, key, valid.clone())
            .await,
        Err(IssueError::Session(SessionCommandError::InvalidSession))
    ));
    for token in [&f.auth.manager_token, &f.auth.target_token] {
        assert!(f
            .auth
            .source
            .issue_session_review_delegation(token, &f.issue_workspace, key, valid.clone())
            .await
            .is_err());
    }
    let proposed = |owner, reviewer, policy, window| {
        TaskReviewDelegationIntent::new(
            task.reference,
            task.revision,
            owner,
            reviewer,
            task.input_refs.clone(),
            policy,
            window,
        )
        .unwrap()
    };
    let mut stale = task.clone();
    stale.revision = origins::rev(2);
    let mut reordered = task.clone();
    reordered.input_refs.reverse();
    for intent in [
        f.intent(&stale),
        f.intent(&reordered),
        proposed(
            ReviewParticipantRef::new(f.owner.principal(), id()),
            f.reviewer,
            policy(),
            f.window,
        ),
        proposed(
            f.owner,
            ReviewParticipantRef::new(f.reviewer.principal(), id()),
            policy(),
            f.window,
        ),
        proposed(
            f.owner,
            f.reviewer,
            VersionedName {
                version: origins::rev(2),
                ..policy()
            },
            f.window,
        ),
        proposed(
            f.owner,
            f.reviewer,
            policy(),
            ReviewDelegationValidity::new(1, 2).unwrap(),
        ),
    ] {
        assert!(f.issue(key, intent).await.is_err());
    }
    // A valid policy change in both the intent and a freshly built workspace still cannot
    // silently repurpose this installation. Restoring the original settings can reopen it.
    let source = &f.auth.source;
    let changed = VersionedName {
        version: origins::rev(2),
        ..policy()
    };
    let preflight = source
        .review_delegation_preflight_workspace(
            scope(),
            f.origins(3).await.mapping(true),
            Some(f.artifact_workspace.clone()),
            changed.clone(),
            None,
        )
        .unwrap();
    let altered = proposed(f.owner, f.reviewer, changed, f.window);
    f.check(&preflight, &altered).await.unwrap();
    let mismatched = source
        .review_delegation_issue_workspace(f.installation, &f.namespace, 8, preflight)
        .await
        .unwrap();
    assert!(matches!(
        source
            .issue_session_review_delegation(&f.auth.learner_token, &mismatched, key, altered)
            .await,
        Err(IssueError::Store(
            ReviewDelegationStoreError::SqlOriginMismatch
        ))
    ));
    assert_eq!(f.counts().await, (0, 0));
    let reopened = source
        .review_delegation_issue_workspace(
            f.installation,
            &f.namespace,
            8,
            f.workspace_for(3, None).await,
        )
        .await
        .unwrap();
    let record = source
        .issue_session_review_delegation(&f.auth.learner_token, &reopened, key, valid)
        .await
        .unwrap();
    assert_eq!(f.get(key).await, Some(record));
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_revoke_after_reviewer_and_resource_loss() {
    let f = Fixture::ready().await;
    let task = f.create(vec![f.artifact(b"private").await]).await;
    let key = id();
    let issued = f.issue(key, f.intent(&task.task)).await.unwrap();
    let origins = f.origins(3).await.mapping(true);
    let binding = f.issue_workspace.binding();
    f.auth
        .store
        .apply_legacy_identity_command(&LegacyIdentityCommand {
            command_id: id(),
            actor: f.auth.manager.principal.reference,
            workspace: scope(),
            action: LegacyIdentityAction::Retire {
                username: f.auth.target.username.clone(),
                account_id: f.reviewer.account_id(),
                expected_principal: f.reviewer.principal().principal_id,
            },
        })
        .await
        .unwrap();
    f.sql_task("DROP TABLE collaboration_task_outbox").await;
    f.sql_artifact("DROP TABLE collaboration_artifact_outbox")
        .await;
    let saved = f.directory.with_extension("removed");
    fs::rename(&f.directory, &saved).unwrap();
    // Re-open using only persisted installation metadata. No content reader may be required.
    let source = f.auth.base.reopen().await;
    let metadata = |binding| {
        source
            .review_delegation_metadata_workspace(
                scope(),
                f.installation,
                &f.namespace,
                8,
                origins.clone(),
            )
            .unwrap()
            .with_session_binding(binding)
            .unwrap()
    };
    let token = &f.auth.learner_token;
    let workspace = metadata(binding);
    let event = {
        let batch = f
            .auth
            .source
            .read_session_review_delegation_outbox(token, f.issue_workspace.metadata(), &[])
            .await
            .unwrap();
        assert_eq!(batch.events().len(), 1);
        let event = batch.events()[0];
        assert_eq!(event.delegation_id(), key);
        assert_eq!(event.revision(), origins::rev(1));
        assert_eq!(event.state(), ReviewDelegationState::Issued);
        assert_eq!(event.recorded_at(), issued.issued_at());
        event
    };
    for index in [0, 32] {
        let mut wrong = binding;
        wrong[index] ^= 1;
        let invalid = metadata(wrong);
        assert!(source
            .read_session_review_delegation_outbox(token, &invalid, &[])
            .await
            .is_err());
        assert!(source
            .get_session_review_delegation_metadata(token, &invalid, key)
            .await
            .is_err());
        assert!(source
            .revoke_session_review_delegation_metadata(token, &invalid, key, issued.revision())
            .await
            .is_err());
    }
    assert_eq!(
        source
            .get_session_review_delegation_metadata(token, &workspace, key)
            .await
            .unwrap(),
        Some(issued.clone())
    );
    let revoked = source
        .revoke_session_review_delegation_metadata(token, &workspace, key, issued.revision())
        .await
        .unwrap()
        .unwrap();
    fs::rename(saved, &f.directory).unwrap();
    assert_eq!(revoked.state(), ReviewDelegationState::Revoked);
    assert_eq!(revoked.revision(), origins::rev(2));
    assert_eq!(revoked.intent(), issued.intent());
    let replay = source
        .read_session_review_delegation_outbox(token, &workspace, &[])
        .await
        .unwrap();
    assert_eq!(replay.events().len(), 2);
    assert!(replay.events()[0] == event);
    let second = replay.events()[1];
    assert!(second.id() != event.id());
    assert_eq!(second.delegation_id(), key);
    assert_eq!(second.state(), ReviewDelegationState::Revoked);
    assert_eq!(second.revision(), origins::rev(2));
    assert_eq!(Some(second.recorded_at()), revoked.revoked_at());
    let pending = source
        .read_session_review_delegation_outbox(token, &workspace, &[event.id()])
        .await
        .unwrap();
    assert!(pending.events() == [second]);
    let acked = source
        .read_session_review_delegation_outbox(token, &workspace, &[second.id(), event.id()])
        .await
        .unwrap();
    assert!(acked.events().is_empty() && !acked.has_more());
    for invalid in [
        vec![event.id(); 2],
        vec![second.id()],
        vec![[0; 32]],
        vec![[0; 32]; 17],
    ] {
        assert!(matches!(
            source
                .read_session_review_delegation_outbox(token, &workspace, &invalid)
                .await,
            Err(MetadataError::Store(
                ReviewDelegationStoreError::InvalidInput
            ))
        ));
    }
    assert_eq!(f.get(key).await, Some(revoked));
    assert_eq!(f.counts().await, (1, 2));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_concurrent_same_id() {
    let f = Fixture::ready().await;
    let first = f.create(vec![]).await;
    let second = f.create(vec![]).await;
    let key = id();
    let (a, b) = tokio::join!(
        f.issue(key, f.intent(&first.task)),
        f.issue(key, f.intent(&second.task))
    );
    let (winner, loser) = match (a, b) {
        (Ok(record), Err(error)) | (Err(error), Ok(record)) => (record, error),
        _ => panic!("one concurrent writer must own this exact delegation ID"),
    };
    assert!(matches!(
        loser,
        IssueError::Store(ReviewDelegationStoreError::Conflict)
    ));
    assert_eq!(f.get(key).await, Some(winner));
    assert_eq!(f.counts().await, (1, 1));
    let source = &f.auth.source;
    let owner = &f.auth.learner_token;
    let workspace = f.issue_workspace.metadata();
    let events = source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .unwrap();
    assert_eq!(events.events().len(), 1);
    let first = events.events()[0];
    assert_eq!(first.delegation_id(), key);
    let foreign = source
        .read_session_review_delegation_outbox(&f.auth.target_token, workspace, &[])
        .await
        .unwrap();
    assert!(foreign.events().is_empty() && !foreign.has_more());
    let (a, b) = tokio::join!(
        source.revoke_session_review_delegation_metadata(owner, workspace, key, origins::rev(1)),
        source.revoke_session_review_delegation_metadata(owner, workspace, key, origins::rev(1))
    );
    match (a, b) {
        (Ok(Some(_)), Err(MetadataError::Store(ReviewDelegationStoreError::Conflict)))
        | (Err(MetadataError::Store(ReviewDelegationStoreError::Conflict)), Ok(Some(_))) => (),
        _ => panic!("one revocation must commit"),
    }
    let events = source
        .read_session_review_delegation_outbox(owner, workspace, &[first.id()])
        .await
        .unwrap();
    assert_eq!(events.events().len(), 1);
    assert_eq!(events.events()[0].state(), ReviewDelegationState::Revoked);
    source.logout(owner).await.unwrap();
    assert!(source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .is_err());
    f.assert_pool_restored().await;
    f.cleanup().await;
}

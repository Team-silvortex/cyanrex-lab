use super::{fixture::Fixture, *};
use cyanrex_engine::services::auth_service::durable_source::SessionCatalogTaskContentWorkspace;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_manual_task_only() {
    let f = Fixture::install(false).await;
    let task = f
        .auth
        .source
        .create_session_manual_task(&f.auth.learner_token, &f.task_workspace, id(), "Meeting")
        .await
        .unwrap();
    let key = id();
    f.issue(key, f.intent(&task)).await.unwrap();
    let result = f.read(key).await.unwrap().unwrap();
    assert!(result.task() == &task);
    assert!(result.manifest().is_none());
    assert!(result.inputs().is_empty());
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_exact_manifest_and_historical_inputs() {
    let f = Fixture::ready().await;
    let empty = f.create(vec![]).await;
    let empty_key = id();
    f.issue(empty_key, f.intent(&empty.task)).await.unwrap();
    let result = f.read(empty_key).await.unwrap().unwrap();
    assert!(result.task() == &empty.task);
    assert!(result.manifest() == Some(&empty.manifest));
    assert!(result.inputs().is_empty());

    // Deliberately oppose the Artifact lock order, independent of random IDs.
    let mut ordered = vec![
        (f.artifact(b"Original").await, b"Original".to_vec()),
        (
            f.artifact("第一次讨论".as_bytes()).await,
            "第一次讨论".as_bytes().to_vec(),
        ),
    ];
    ordered.sort_by_key(|(item, _)| std::cmp::Reverse(item.artifact_id.as_uuid()));
    let (pins, expected): (Vec<_>, Vec<_>) = ordered.into_iter().unzip();
    let task = f.create(pins.clone()).await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    f.auth
        .source
        .revise_session_artifact(
            &f.auth.learner_token,
            &f.artifact_workspace,
            &pins[0],
            id(),
            input_fixture::draft(b"Later revision"),
        )
        .await
        .unwrap();

    let result = f.read(key).await.unwrap().unwrap();
    assert!(result.task() == &task.task);
    assert!(result.manifest() == Some(&task.manifest));
    assert!(result.inputs() == expected.as_slice());
    assert_eq!(f.counts().await, (2, 2));
    assert_eq!(f.count_artifact("collaboration_artifact_outbox").await, 3);
    assert_eq!(f.count_task("collaboration_task_outbox").await, 2);
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_exact_catalog_only() {
    let (catalog, reference) = support::catalog("Meeting notes");
    let f = Fixture::configured(Some(3), Some(&catalog)).await;
    let source = &f.auth.source;
    let tasks = SessionCatalogTaskContentWorkspace::from_definitions(
        &f.task_schema,
        scope(),
        f.artifact_workspace.clone(),
        &catalog,
    )
    .unwrap();
    let task = source
        .create_session_catalog_content_task(
            &f.auth.learner_token,
            &tasks,
            id(),
            &reference,
            content::manifest("Planning", vec![f.artifact(b"Agenda").await]),
        )
        .await
        .unwrap();
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    let (changed, _) = support::catalog("Different meaning under the same reference");
    for alternate in [None, Some(&changed)] {
        let other = source
            .review_delegation_issue_workspace(
                f.installation,
                &f.namespace,
                8,
                f.workspace_for(3, alternate).await,
            )
            .await
            .unwrap();
        assert!(matches!(
            source
                .read_session_review_delegation(&f.auth.target_token, &other, key, origins::rev(1))
                .await,
            Err(SessionReviewReadError::Unavailable)
        ));
    }
    let result = f.read(key).await.unwrap().unwrap();
    assert!(result.task() == &task.task);
    assert!(result.manifest() == Some(&task.manifest));
    assert!(result.inputs().len() == 1 && result.inputs()[0] == b"Agenda");
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_binary_inputs_in_original_order() {
    let f = Fixture::configured(Some(2), None).await;
    let mut inputs = Vec::new();
    for bytes in [vec![0, 255, 3], vec![240, 0, 155]] {
        let draft = ArtifactDraft::new(
            "sample.data".parse().unwrap(),
            "Binary",
            "application/octet-stream",
            bytes.clone(),
        )
        .unwrap();
        let revision = f
            .auth
            .source
            .create_session_artifact(
                &f.auth.learner_token,
                &f.artifact_workspace,
                id(),
                id(),
                draft,
            )
            .await
            .unwrap();
        inputs.push((revision.reference, bytes));
    }
    inputs.sort_by_key(|(r, _)| std::cmp::Reverse(r.artifact_id.as_uuid()));
    let (pins, expected): (Vec<_>, Vec<_>) = inputs.into_iter().unzip();
    let task = f.work.base.create(&f.auth.learner_token, pins).await;
    let key = id();
    f.issue(key, f.intent(&task)).await.unwrap();
    let result = f.read(key).await.unwrap().unwrap();
    assert!(result.task() == &task);
    assert!(result.manifest().is_none());
    assert!(result.inputs() == expected.as_slice());
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_requires_selected_reviewer_and_active_revision() {
    let f = Fixture::ready().await;
    let task = f.create(vec![f.artifact(b"Notes").await]).await;
    let token = &f.auth.target_token;
    let key = id();
    let issued = f.issue(key, f.intent(&task.task)).await.unwrap();
    assert!(f.read(id()).await.unwrap().is_none());
    for other in [&f.auth.manager_token, &f.auth.learner_token] {
        assert!(f
            .read_as(other, key, issued.revision())
            .await
            .unwrap()
            .is_none());
    }
    assert!(f
        .read_as(token, key, origins::rev(2))
        .await
        .unwrap()
        .is_none());
    assert!(f.read(key).await.unwrap().is_some());
    // Neither a private Task read nor the owner-only ledger commands become reviewer APIs.
    assert!(f
        .work
        .get(token, task.task.reference.task_id)
        .await
        .unwrap()
        .is_none());
    let metadata = f.issue_workspace.metadata();
    let source = &f.auth.source;
    assert!(source
        .get_session_review_delegation_metadata(token, metadata, key)
        .await
        .unwrap()
        .is_none());
    assert!(source
        .revoke_session_review_delegation_metadata(token, metadata, key, issued.revision())
        .await
        .unwrap()
        .is_none());
    assert!(f.read(key).await.unwrap().is_some());
    let revoked = source
        .revoke_session_review_delegation_metadata(
            &f.auth.learner_token,
            metadata,
            key,
            issued.revision(),
        )
        .await
        .unwrap()
        .unwrap();
    for revision in [issued.revision(), revoked.revision()] {
        assert!(f.read_as(token, key, revision).await.unwrap().is_none());
    }
    assert_eq!(f.counts().await, (1, 2));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_stale_task_is_hidden() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Memo").await;
    let old = f.create(vec![pin.clone()]).await;
    let old_key = id();
    f.issue(old_key, f.intent(&old.task)).await.unwrap();
    assert!(f.read(old_key).await.unwrap().is_some());
    // Changing only the title advances the Task revision. A matching set of bytes is insufficient.
    let new = f
        .replace(
            &f.auth.learner_token,
            &old,
            content::manifest("Changed title", vec![pin]),
        )
        .await
        .unwrap();
    assert!(f.read(old_key).await.unwrap().is_none());
    let new_key = id();
    f.issue(new_key, f.intent(&new.task)).await.unwrap();
    let reopened = f.read(new_key).await.unwrap().unwrap();
    assert!(reopened.task() == &new.task);
    assert!(reopened.manifest() == Some(&new.manifest));
    assert!(f.read(old_key).await.unwrap().is_none());
    assert_eq!(f.counts().await, (2, 2));
    f.cleanup().await;
}

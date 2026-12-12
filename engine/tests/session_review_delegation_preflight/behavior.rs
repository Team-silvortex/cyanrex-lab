use super::{support::*, *};

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_role_free_empty_and_text() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let empty = f.create(vec![]).await;
    let text = f
        .create(vec![
            f.artifact("一份文档".as_bytes()).await,
            f.artifact(b"").await,
        ])
        .await;
    for task in [empty, text] {
        let result: Result<(), Error> = f.check(&workspace, &f.intent(&task.task)).await;
        assert_eq!(result, Ok(()));
        f.unchanged(&task, 2).await;
    }
    assert_eq!(f.count_artifact("collaboration_artifact_outbox").await, 2);
    assert_eq!(f.files(), 2);
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_generic_empty_and_binary() {
    let f = Fixture::ready().await;
    let token = &f.auth.learner_token;
    let empty = f
        .auth
        .source
        .create_session_manual_task(token, &f.task_workspace, id(), "Payload-free meeting")
        .await
        .unwrap();
    let bare = f
        .auth
        .source
        .review_delegation_preflight_workspace(
            scope(),
            f.origins(2).await.mapping(false),
            None,
            policy(),
            None,
        )
        .unwrap();
    f.check(&bare, &f.intent(&empty)).await.unwrap();

    let bytes = f.artifact(&[0, 255, 3]).await;
    let task = f.work.base.create(token, vec![bytes.clone()]).await;
    let generic = f.workspace_for(2, None).await;
    f.check(&generic, &f.intent(&task)).await.unwrap();
    assert_eq!(
        f.check(&bare, &f.intent(&task)).await,
        Err(Error::InvalidConfiguration)
    );
    // The same binary data must still fail the schema-3 text contract despite a valid digest.
    let invalid = f
        .tasks
        .create(
            id(),
            f.owner.principal(),
            content::manifest("Text", vec![bytes]),
        )
        .await
        .unwrap();
    let text = f.workspace_for(3, None).await;
    assert_eq!(
        f.check(&text, &f.intent(&invalid.task)).await,
        Err(Error::Task(SessionTaskError::Task(
            TaskStoreError::InvalidRecord
        )))
    );
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_catalog_definition_pins() {
    let f = Fixture::ready().await;
    let (values, reference) = catalog("Approved definition");
    let (drift, _) = catalog("Different definition under the same coordinates");
    let tasks = SessionCatalogTaskWorkspace::from_definitions(
        f.task_workspace.clone(),
        f.artifact_workspace.clone(),
        &values,
    )
    .unwrap();
    let content_tasks = SessionCatalogTaskContentWorkspace::from_definitions(
        &f.task_schema,
        scope(),
        f.artifact_workspace.clone(),
        &values,
    )
    .unwrap();
    let token = &f.auth.learner_token;
    let task2 = f
        .auth
        .source
        .create_session_catalog_task(token, &tasks, id(), &reference, "Prepare", vec![])
        .await
        .unwrap();
    let task3 = f
        .auth
        .source
        .create_session_catalog_content_task(
            token,
            &content_tasks,
            id(),
            &reference,
            content::manifest("Prepare", vec![f.artifact(b"Notes").await]),
        )
        .await
        .unwrap();
    for (version, task) in [(2, &task2), (3, &task3.task)] {
        let intent = f.intent(task);
        let configured = f.workspace_for(version, Some(&values)).await;
        let changed = f.workspace_for(version, Some(&drift)).await;
        let manual = f.workspace_for(version, None).await;
        f.check(&configured, &intent).await.unwrap();
        let mismatch = if version == 2 {
            SessionTaskError::DefinitionMismatch
        } else {
            SessionTaskError::Task(TaskStoreError::InvalidRecord)
        };
        assert_eq!(f.check(&changed, &intent).await, Err(Error::Task(mismatch)));
        assert_eq!(f.check(&manual, &intent).await, Err(Error::Task(mismatch)));
    }
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_version_order_and_digest() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let a = f.artifact(b"Equal content").await;
    let b = f.artifact(b"Equal content").await;
    let task = f.create(vec![a.clone(), b.clone()]).await;
    let mut altered = a.clone();
    altered.sha256 = "0".repeat(64).parse().unwrap();
    for references in [
        vec![b.clone(), a.clone()],
        vec![a.clone()],
        vec![altered, b.clone()],
        vec![],
    ] {
        let mut changed = task.task.clone();
        changed.input_refs = references;
        assert_eq!(
            f.check(&workspace, &f.intent(&changed)).await,
            Err(Error::TaskMismatch)
        );
    }
    let intent = f.intent(&task.task);
    f.check(&workspace, &intent).await.unwrap();
    let renamed = f
        .replace(
            &f.auth.learner_token,
            &task,
            content::manifest("Renamed", vec![a, b]),
        )
        .await
        .unwrap();
    assert_eq!(f.check(&workspace, &intent).await, Err(Error::TaskMismatch));
    f.check(&workspace, &f.intent(&renamed.task)).await.unwrap();
    f.unchanged(&renamed, 2).await;
    f.cleanup().await;
}

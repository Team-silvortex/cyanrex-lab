use super::{support::*, *};
use std::os::unix::fs::DirBuilderExt;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_frozen_sql_origins() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let task = f.create(vec![]).await;
    let intent = f.intent(&task.task);
    f.check(&workspace, &intent).await.unwrap();
    // With no payload, even an identical replacement of the Artifact outbox must be refused.
    f.sql_artifact("ALTER TABLE collaboration_artifact_outbox RENAME TO original_outbox")
        .await;
    f.sql_artifact(
        "CREATE TABLE collaboration_artifact_outbox (LIKE original_outbox INCLUDING ALL)",
    )
    .await;
    assert_eq!(
        f.check(&workspace, &intent).await,
        Err(Error::Origin(ReviewDelegationStoreError::SqlOriginMismatch))
    );
    f.sql_artifact("DROP TABLE collaboration_artifact_outbox")
        .await;
    f.sql_artifact("ALTER TABLE original_outbox RENAME TO collaboration_artifact_outbox")
        .await;
    f.check(&workspace, &intent).await.unwrap();
    f.sql_task("ALTER TABLE collaboration_task_outbox RENAME TO original_outbox")
        .await;
    f.sql_task("CREATE TABLE collaboration_task_outbox (LIKE original_outbox INCLUDING ALL)")
        .await;
    f.sql_task("INSERT INTO collaboration_task_outbox SELECT * FROM original_outbox")
        .await;
    assert_eq!(
        f.check(&workspace, &intent).await,
        Err(Error::Origin(ReviewDelegationStoreError::SqlOriginMismatch))
    );
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_original_root_even_without_payload() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let task = f.create(vec![]).await;
    let intent = f.intent(&task.task);
    let saved = f.directory.with_extension("original");
    fs::rename(&f.directory, &saved).unwrap();
    let missing = f.check(&workspace, &intent).await;
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&f.directory)
        .unwrap();
    let replacement = f.check(&workspace, &intent).await;
    fs::remove_dir(&f.directory).unwrap();
    fs::rename(saved, &f.directory).unwrap();
    let healthy = f.check(&workspace, &intent).await;
    f.cleanup().await;
    for result in [missing, replacement] {
        assert_eq!(
            result,
            Err(Error::Task(SessionTaskError::Artifact(
                ArtifactStoreError::BlobUnavailable
            )))
        );
    }
    assert_eq!(healthy, Ok(()));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_exact_historical_bytes() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let old = f.artifact(b"Original").await;
    let task = f.create(vec![old.clone()]).await;
    let new = f
        .auth
        .source
        .revise_session_artifact(
            &f.auth.learner_token,
            &f.artifact_workspace,
            &old,
            id(),
            input_fixture::draft(b"Incoming"),
        )
        .await
        .unwrap();
    let intent = f.intent(&task.task);
    f.check(&workspace, &intent).await.unwrap();
    // Keep both blobs' sizes, modes and owners. Only the exact pinned digest can detect the swap.
    fs::rename(f.blob(&new.reference), f.blob(&old)).unwrap();
    let result = f.check(&workspace, &intent).await;
    f.cleanup().await;
    assert_eq!(
        result,
        Err(Error::Task(SessionTaskError::Artifact(
            ArtifactStoreError::BlobUnavailable
        )))
    );
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_foreign_artifact() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(2, None).await;
    let mine = f.artifact(b"Same digest").await;
    let foreign = f
        .create_artifact(&f.auth.target_token, b"Same digest")
        .await;
    assert_eq!(mine.sha256, foreign.reference.sha256);
    let draft = TaskDraft::manual("Private task", vec![mine, foreign.reference]).unwrap();
    // Seed trusted store metadata without going through the owner's validated input command.
    let task = f
        .work
        .base
        .tasks
        .create(id(), f.owner.principal(), draft)
        .await
        .unwrap();
    let result = f.check(&workspace, &f.intent(&task)).await;
    f.cleanup().await;
    assert_eq!(
        result,
        Err(Error::Task(SessionTaskError::Artifact(
            ArtifactStoreError::NotFound
        )))
    );
}

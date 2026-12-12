use super::{fixture::Fixture, *};
use std::os::unix::fs::DirBuilderExt;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_missing_or_replaced_bytes() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Original").await;
    let other = f.artifact(b"Altered!").await;
    let task = f
        .create(vec![f.artifact(b"Valid").await, pin.clone()])
        .await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    let saved = f.directory.join("hidden");
    fs::rename(f.blob(&pin), &saved).unwrap();
    let missing = f.read(key).await;
    // Preserve length and ownership. Even well-formed text bytes must match the digest.
    fs::rename(f.blob(&other), f.blob(&pin)).unwrap();
    let replaced = f.read(key).await;
    fs::rename(f.blob(&pin), f.blob(&other)).unwrap();
    fs::rename(saved, f.blob(&pin)).unwrap();
    let restored = f.read(key).await.unwrap().unwrap();
    assert!(missing.is_err() && replaced.is_err());
    assert!(restored.inputs().len() == 2 && restored.inputs()[1] == b"Original");
    assert_eq!(f.files(), 3);
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_replaced_root_even_for_empty_task() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    let saved = f.directory.with_extension("retained");
    fs::rename(&f.directory, &saved).unwrap();
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&f.directory)
        .unwrap();
    let retained = f.read(key).await;
    let source = &f.auth.source;
    let current = source
        .open_artifact_workspace(&f.artifact_schema, scope(), &f.directory)
        .unwrap();
    let settings = source
        .review_delegation_preflight_workspace(
            scope(),
            f.origins(3).await.mapping(true),
            Some(current),
            policy(),
            None,
        )
        .unwrap();
    let changed = source
        .review_delegation_issue_workspace(f.installation, &f.namespace, 8, settings)
        .await
        .unwrap();
    let reopened = source
        .read_session_review_delegation(&f.auth.target_token, &changed, key, origins::rev(1))
        .await;
    fs::remove_dir(&f.directory).unwrap();
    fs::rename(saved, &f.directory).unwrap();
    assert!(retained.is_err() && reopened.is_err());
    assert!(f.read(key).await.unwrap().is_some());
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

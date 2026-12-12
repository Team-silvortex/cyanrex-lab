use super::*;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_missing_or_substituted_bytes() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Original").await;
    let other = f.artifact(b"Altered!").await;
    let task = f
        .create(vec![f.artifact(b"Valid").await, pin.clone()])
        .await;
    let pending = f.invite(&task.task).await;
    let submitted = f.invite(&task.task).await;
    let confirmed = f.submit(submitted).await.unwrap().unwrap();
    let saved = f.directory.join("hidden");
    fs::rename(f.blob(&pin), &saved).unwrap();
    let missing = f.submit(pending).await;
    let missing_read = f.opinion(submitted).await;
    fs::rename(f.blob(&other), f.blob(&pin)).unwrap();
    let replaced = f.submit(pending).await;
    let replaced_read = f.opinion(submitted).await;
    fs::rename(f.blob(&pin), f.blob(&other)).unwrap();
    fs::rename(saved, f.blob(&pin)).unwrap();
    assert!(missing.is_err() && replaced.is_err());
    assert!(missing_read.is_err() && replaced_read.is_err());
    assert_eq!(f.totals().await, (2, 1));
    assert!(f.opinion(submitted).await.unwrap().unwrap().review() == confirmed.review());
    assert!(f.opinion(pending).await.unwrap().is_none());
    f.unchanged(&task, 1).await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_corrupt_or_copied_opinion() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let first = f.invite(&task).await;
    let second = f.invite(&task).await;
    let independent = f.invite(&task).await;
    let expected = f.submit(independent).await.unwrap().unwrap();
    assert!(f.submit(first).await.unwrap().is_some());
    // Move a complete, internally consistent reply to a second invitation for the same work.
    f.sql(&format!(
        "DELETE FROM {REVIEWS} WHERE delegation_id='{second}'"
    ))
    .await;
    f.sql(&format!(
        "UPDATE {REVIEWS} SET delegation_id='{second}' WHERE delegation_id='{first}'"
    ))
    .await;
    assert!(f.opinion(second).await.is_err());
    assert!(f
        .opinion_as(&f.auth.manager_token, second, rev(1))
        .await
        .unwrap()
        .is_none());
    assert!(f.opinion(independent).await.unwrap().unwrap().review() == expected.review());
    f.sql(&format!(
        "UPDATE {REVIEWS} SET delegation_id='{first}' WHERE delegation_id='{second}'"
    ))
    .await;
    assert!(f.opinion(first).await.unwrap().is_some());
    // A valid opinion with an altered comment must never be returned to the owner.
    f.sql(&format!(
        "UPDATE {REVIEWS} SET comment=convert_to('Changed','UTF8') WHERE delegation_id='{first}'"
    ))
    .await;
    assert!(f.opinion(first).await.is_err());
    assert!(f
        .opinion_as(&f.auth.manager_token, first, rev(1))
        .await
        .unwrap()
        .is_none());
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_read_only_skips_unshared_opinion_resources() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Minutes").await;
    let task = f.create(vec![pin.clone()]).await;
    let share = id();
    f.issue(share, f.intent(&task.task)).await.unwrap();
    let saved = f.directory.join("hidden");
    fs::rename(f.blob(&pin), &saved).unwrap();
    let submission = f.submit(share).await;
    let inspection = f.opinion(share).await;
    fs::rename(saved, f.blob(&pin)).unwrap();
    assert_eq!(f.totals().await, (0, 0));
    f.cleanup().await;
    assert!(matches!(submission, Ok(None)));
    assert!(matches!(inspection, Ok(None)));
}

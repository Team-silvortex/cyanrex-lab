use super::*;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_missing_content() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Original").await;
    let substitute = f.artifact(b"Altered!").await;
    let request = f.approved(&f.create(vec![pin.clone()]).await.task).await;
    let first = f.approved(&f.create(vec![pin.clone()]).await.task).await;
    f.accept(&first).await.unwrap().unwrap();
    let saved = f.directory.join("hidden");
    fs::rename(f.blob(&pin), &saved).unwrap();
    let missing = f.accept(&request).await;
    let missing_read = f.inspect(&first).await;
    fs::rename(f.blob(&substitute), f.blob(&pin)).unwrap();
    let different = f.accept(&request).await;
    let different_read = f.inspect(&first).await;
    fs::rename(f.blob(&pin), f.blob(&substitute)).unwrap();
    fs::rename(saved, f.blob(&pin)).unwrap();
    assert!(missing.is_err() && missing_read.is_err());
    assert!(different.is_err() && different_read.is_err());
    assert_eq!(f.accepted_count().await, 1);
    assert!(f.inspect(&request).await.unwrap().is_none());
    f.check(&f.inspect(&first).await.unwrap().unwrap(), &first);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_inconsistent_record() {
    let f = Fixture::ready().await;
    let request = f.approved(&f.create(vec![]).await.task).await;
    let other = f.approved(&f.create(vec![]).await.task).await;
    f.accept(&request).await.unwrap().unwrap();
    f.accept(&other).await.unwrap().unwrap();
    f.sql(&format!(
        "UPDATE {ACCEPTANCES} SET binding=(SELECT binding FROM {ACCEPTANCES} WHERE review_id='{}')
         WHERE review_id='{}'",
        other.review.review_id, request.review.review_id
    ))
    .await;
    assert!(matches!(
        f.inspect(&request).await,
        Err(AcceptError::Unavailable)
    ));
    assert!(matches!(
        f.accept(&request).await,
        Err(AcceptError::Unavailable)
    ));
    assert!(f
        .inspect_as(&f.auth.manager_token, &request)
        .await
        .unwrap()
        .is_none());
    f.check(&f.inspect(&other).await.unwrap().unwrap(), &other);
    assert_eq!(f.accepted_count().await, 2);
    f.cleanup().await;
}

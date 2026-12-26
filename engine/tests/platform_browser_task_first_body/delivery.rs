//! Browser loses the real PUT response, then confirms the historical receipt with fresh
//! authorization. SQL checks independently verify the bytes, head, events and read-only queries.
use super::{
    body_storage,
    child::{safe_threads, stopped},
    fixture::*,
    login_fixture,
    process::Browser,
    storage,
};
use cyanrex_engine::models::collaboration::TaskContentManifest;
use serde_json::json;

#[tokio::test]
#[ignore = "requires explicit disposable SQL, Playwright/Chromium and non-root capless children"]
async fn postgres_platform_browser_task_delivery_checks_original_after_lost_reply() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let p = Prepared::new(f, false).await;
            body_storage::exact_profile(f).await;
            let catalog = f.snapshot().await;
            let original = storage::current(f).await;
            assert_eq!(u64::from(original.task.revision), 1);
            assert!(original.manifest.payload().is_empty());
            let tasks = storage::task_rows(f).await;
            let artifacts = body_storage::artifact_rows(f).await;
            let immutable = storage::immutable_rows(f).await;
            let files = p.files();
            let mut host = p.spawn();
            assert!(host.ready().await);
            assert!(safe_threads(host.pid(), &p.identity));
            let mut browser = Browser::delivery(p.input()).await;
            browser.phase("ready_login").await;
            let current = ::time::OffsetDateTime::now_utc()
                .unix_timestamp()
                .div_euclid(30);
            browser
                .send(json!({"otp":login_fixture::otp_for_counter(current as u64)}))
                .await;
            let prepared = browser.phase("reviewed").await;
            let first_session = prepared["digest"].as_str().unwrap();
            exact_session(f, first_session).await;
            let first_counter = counter(f).await;
            assert!(first_counter >= current);
            assert_eq!(tasks, storage::task_rows(f).await);
            assert_eq!(artifacts, body_storage::artifact_rows(f).await);
            assert_eq!(files, p.files());

            browser.advance().await;
            let uncertain = browser.phase("unknown").await;
            let reference = storage::assert_artifact(
                &p,
                &original,
                &artifacts,
                &files,
                &uncertain["reference"],
            )
            .await;
            storage::assert_task_named(f, &original, &reference, true, &original.task.title).await;
            let delivered = storage::current(f).await;
            let original_rows = storage::task_rows(f).await;
            let final_artifacts = body_storage::artifact_rows(f).await;
            let final_files = p.files();
            revoke(f, first_session).await;
            browser.advance().await;
            browser.phase("denied").await;
            assert_eq!(original_rows, storage::task_rows(f).await);
            assert_eq!(p.initial_sessions, sessions(f).await);

            // Move the head with an independent, authorized edit. Receipt 2 must still
            // identify this append after revision 3 becomes the visible Task.
            let (source, workspace) = p.base.base.base.pooled();
            let newer = source
                .replace_session_content_task(
                    &p.base.base.base.tokens[0],
                    &workspace,
                    original.task.reference.task_id,
                    delivered.task.revision,
                    TaskContentManifest::new(ADMIN_TITLE, delivered.manifest.payload().to_vec())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(u64::from(newer.task.revision), 3);
            assert_eq!(newer, storage::current(f).await);
            let final_rows = storage::task_rows(f).await;
            browser.advance().await;
            browser.phase("reauthorize").await;
            browser.send(json!({"otp":login_fixture::otp()})).await;
            let confirmed = browser.phase("confirmed").await;
            let second_session = confirmed["digest"].as_str().unwrap();
            assert_ne!(first_session, second_session);
            assert!(counter(f).await > first_counter);
            exact_session(f, second_session).await;
            assert_eq!(final_rows, storage::task_rows(f).await);
            assert_eq!(final_artifacts, body_storage::artifact_rows(f).await);
            assert_eq!(final_files, p.files());
            assert_eq!(immutable, storage::immutable_rows(f).await);
            body_storage::exact_profile(f).await;
            assert!(catalog == f.snapshot().await);
            browser.advance().await;
            browser.phase("complete").await;
            browser.finish().await;
            assert!(stopped(&host.stop().await));
            assert!(within(tokio::net::TcpStream::connect(p.bind))
                .await
                .is_err());
            assert!(super::storage_helpers::no_connections(f).await);
            assert!(p.finish());
        })
    })
    .await;
}

use super::{
    child::{safe_threads, stopped},
    fixture::*,
    process::Browser,
};
use serde_json::json;

#[tokio::test]
#[ignore = "requires explicit disposable SQL, Playwright/Chromium and non-root capless children"]
async fn postgres_platform_browser_task_create_plain_empty_draft_reopen_and_revocation() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let p = Prepared::new(f).await;
            exact_profile(f).await;
            let catalog = f.snapshot().await;
            let original = task_rows(f).await;
            let immutable = immutable_rows(f).await;
            let files = p.files();
            let initial_sessions = sessions(f).await;
            let initial_counter = counter(f).await;
            let mut host = p.spawn();
            assert!(host.ready().await);
            assert!(safe_threads(host.pid(), &p.identity));
            let mut browser = Browser::start(p.input()).await;
            browser.phase("ready_login").await;
            assert_eq!(initial_sessions, sessions(f).await);
            assert_eq!(initial_counter, counter(f).await);
            browser
                .send(json!({"otp":super::login_fixture::otp()}))
                .await;
            let digest = browser.phase("authenticated").await["digest"]
                .as_str()
                .unwrap()
                .to_owned();
            exact_session(f, &digest).await;
            let issued_sessions = sessions(f).await;
            let consumed = counter(f).await;
            assert!(consumed > initial_counter);
            assert_ne!(initial_sessions, issued_sessions);
            browser.advance().await;
            browser.phase("cancelled").await;
            assert_eq!(original, task_rows(f).await);
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(files, p.files());
            browser.advance().await;
            let created = browser.phase("created").await;
            p.assert_created(&created["receipt"], &original).await;
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(files, p.files());
            assert_eq!(issued_sessions, sessions(f).await);
            let committed = task_rows(f).await;
            browser.advance().await;
            browser.phase("reopened").await;
            assert_eq!(committed, task_rows(f).await);
            p.assert_created(&created["receipt"], &original).await;
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(files, p.files());
            browser.advance().await;
            let denied = browser.phase("revoked_ready").await;
            p.assert_absent(denied["task_id"].as_str().unwrap()).await;
            exact_session(f, &digest).await;
            revoke(f, &digest).await;
            let revoked_sessions = sessions(f).await;
            assert_eq!(revoked_sessions, initial_sessions);
            browser.advance().await;
            browser.phase("denied").await;
            p.assert_absent(denied["task_id"].as_str().unwrap()).await;
            assert_eq!(committed, task_rows(f).await);
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(files, p.files());
            assert_eq!(revoked_sessions, sessions(f).await);
            assert_eq!(consumed, counter(f).await);
            exact_profile(f).await;
            assert!(catalog == f.snapshot().await);
            browser.advance().await;
            browser.phase("complete").await;
            browser.finish().await;
            assert_eq!(committed, task_rows(f).await);
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(files, p.files());
            assert_eq!(revoked_sessions, sessions(f).await);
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

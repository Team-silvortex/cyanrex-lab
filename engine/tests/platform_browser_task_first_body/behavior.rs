use super::{
    body_storage,
    child::{safe_threads, stopped},
    fixture::*,
    process::Browser,
    storage, waits,
};
use serde_json::json;

#[tokio::test]
#[ignore = "requires explicit disposable SQL, Playwright/Chromium and non-root capless children"]
async fn postgres_platform_browser_task_first_body_plain_confirms_artifact_then_empty_task_replacement(
) {
    exercise(false).await;
}
#[tokio::test]
#[ignore = "requires explicit disposable SQL, Playwright/Chromium and non-root capless children"]
async fn postgres_platform_browser_task_first_body_plain_revoked_put_retains_artifact_and_empty_task(
) {
    exercise(true).await;
}

async fn exercise(revoked: bool) {
    Fixture::checked(|f| {
        Box::pin(async move {
            let p = Prepared::new(f, false).await;
            body_storage::exact_profile(f).await;
            let catalog = f.snapshot().await;
            let original = storage::current(f).await;
            assert_eq!(u64::from(original.task.revision), 1);
            assert!(original.manifest.payload().is_empty() && original.task.input_refs.is_empty());
            let tasks = storage::task_rows(f).await;
            let artifacts = body_storage::artifact_rows(f).await;
            let immutable = storage::immutable_rows(f).await;
            let files = p.files();
            let initial_counter = counter(f).await;
            let mut host = p.spawn();
            assert!(host.ready().await);
            assert!(safe_threads(host.pid(), &p.identity));
            let mut input = p.input();
            input["revoked"] = json!(revoked);
            input["first_title"] = json!(storage::TITLE);
            input["first_filename"] = json!(storage::FILENAME);
            input["first_language"] = json!(storage::LANGUAGE);
            input["first_text"] = json!(storage::TEXT);
            let mut browser = Browser::start(input).await;
            browser.phase("ready_login").await;
            assert_eq!(sessions(f).await, p.initial_sessions);
            assert_eq!(counter(f).await, initial_counter);
            browser
                .send(json!({"otp":super::login_fixture::otp()}))
                .await;
            let digest = browser.phase("authenticated").await["digest"]
                .as_str()
                .unwrap()
                .to_owned();
            exact_session(f, &digest).await;
            let consumed = counter(f).await;
            assert!(consumed > initial_counter);
            let issued_sessions = sessions(f).await;
            assert_ne!(issued_sessions, p.initial_sessions);
            browser.advance().await;
            browser.phase("prepared").await;
            assert_eq!(tasks, storage::task_rows(f).await);
            assert_eq!(artifacts, body_storage::artifact_rows(f).await);
            assert_eq!(files, p.files());
            // Queue an owner Session-row waiter behind the real first POST while that POST
            // holds current authority and waits on this original empty Task. No API is intercepted.
            let gate = waits::task_gate(f).await;
            browser.advance().await;
            let first = waits::platform_wait(f, gate.pid, waits::TASK_STATEMENT).await;
            let queued = waits::queue_session_after_first(f, first, &digest).await;
            gate.release().await;
            let next = queued.acquire().await;
            let replacement = waits::platform_wait(f, next.pid, waits::SESSION_STATEMENT).await;
            assert_ne!(first, replacement);
            // The child observes the strict 201 and the actual PUT request before this IPC.
            // Its UI still reports Task unconfirmed while this different backend waits on Session.
            let prefix = browser.phase("artifact_confirmed_put_pending").await;
            let reference =
                storage::assert_artifact(&p, &original, &artifacts, &files, &prefix["reference"])
                    .await;
            assert_eq!(tasks, storage::task_rows(f).await);
            storage::assert_task(f, &original, &reference, false).await;
            assert_eq!(immutable, storage::immutable_rows(f).await);
            if revoked {
                next.revoke(f, &digest).await;
            } else {
                next.release().await;
            }
            browser.advance().await;
            browser
                .phase(if revoked { "denied" } else { "saved" })
                .await;
            storage::assert_task(f, &original, &reference, !revoked).await;
            storage::assert_artifact(&p, &original, &artifacts, &files, &prefix["reference"]).await;
            assert_eq!(immutable, storage::immutable_rows(f).await);
            let final_sessions = sessions(f).await;
            assert_eq!(
                final_sessions,
                if revoked {
                    &p.initial_sessions
                } else {
                    &issued_sessions
                }
                .to_owned()
            );
            if !revoked {
                exact_session(f, &digest).await;
            }
            assert_eq!(counter(f).await, consumed);
            let final_tasks = storage::task_rows(f).await;
            let final_artifacts = body_storage::artifact_rows(f).await;
            let final_files = p.files();
            browser.advance().await;
            browser.phase("terminal").await;
            assert_eq!(final_tasks, storage::task_rows(f).await);
            assert_eq!(final_artifacts, body_storage::artifact_rows(f).await);
            assert_eq!(final_files, p.files());
            assert_eq!(immutable, storage::immutable_rows(f).await);
            assert_eq!(final_sessions, sessions(f).await);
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

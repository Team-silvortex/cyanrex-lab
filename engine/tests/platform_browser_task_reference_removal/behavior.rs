use super::{
    child::{safe_threads, stopped},
    fixture::*,
    process::Browser,
    storage,
};
use serde_json::json;

#[tokio::test]
#[ignore = "requires disposable SQL, explicit browser tooling and non-root capless children"]
async fn postgres_platform_browser_task_reference_removal_plain_middle_and_only_preserve_artifacts()
{
    for count in [3, 1] {
        exercise(count, false).await;
    }
}

#[tokio::test]
#[ignore = "requires disposable SQL, explicit browser tooling and non-root capless children"]
async fn postgres_platform_browser_task_reference_removal_plain_revoked_session_preserves_task_and_artifacts(
) {
    exercise(3, true).await;
}

async fn exercise(count: usize, revoked: bool) {
    Fixture::checked(|f| {
        Box::pin(async move {
            let p = Prepared::new(f).await;
            let original = storage::seed(&p, count).await;
            let index = if count == 3 { 1 } else { 0 };
            assert_eq!(original.manifest.payload().len(), count);
            assert_eq!(u64::from(original.task.revision), 2);
            exact_profile(f).await;
            let catalog = f.snapshot().await;
            let immutable = immutable_rows(f).await;
            let artifacts = storage::artifact_rows(f).await;
            let files = p.files();
            storage::files(&p, &original);
            let outbox = storage::rows(f, &f.task, &["collaboration_task_outbox"]).await;
            let initial_tasks = storage::rows(f, &f.task, &["collaboration_tasks"]).await;
            let initial_counter = counter(f).await;
            let initial_sessions = sessions(f).await;
            let mut host = p.spawn();
            assert!(host.ready().await);
            assert!(safe_threads(host.pid(), &p.identity));
            let mut input = p.base.browser_input();
            input["revoked"] = json!(revoked);
            input["removed_index"] = json!(index);
            input["initial_count"] = json!(count);
            input["third_text"] = json!(storage::THIRD_TEXT);
            let mut browser = Browser::start(input).await;
            browser.phase("ready_login").await;
            assert_eq!(initial_counter, counter(f).await);
            assert_eq!(initial_sessions, sessions(f).await);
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
            assert_ne!(initial_sessions, issued_sessions);
            browser.advance().await;
            browser.phase("reviewed").await;
            // Cancel leaves the complete original draft untouched; no mutation has been dispatched.
            storage::assert_task(&p, &original, index, false).await;
            assert_eq!(
                outbox,
                storage::rows(f, &f.task, &["collaboration_task_outbox"]).await
            );
            assert_eq!(
                initial_tasks,
                storage::rows(f, &f.task, &["collaboration_tasks"]).await
            );
            assert_eq!(artifacts, storage::artifact_rows(f).await);
            assert_eq!(files, p.files());
            if revoked {
                revoke(f, &digest).await;
                assert_eq!(initial_sessions, sessions(f).await);
            }
            browser.advance().await;
            browser
                .phase(if revoked { "denied" } else { "saved" })
                .await;
            storage::assert_task(&p, &original, index, !revoked).await;
            let final_outbox = storage::rows(f, &f.task, &["collaboration_task_outbox"]).await;
            if revoked {
                assert_eq!(final_outbox, outbox);
                assert_eq!(
                    initial_tasks,
                    storage::rows(f, &f.task, &["collaboration_tasks"]).await
                );
            } else {
                assert_eq!(final_outbox.len(), outbox.len() + 1);
                assert!(
                    outbox.iter().all(|row| final_outbox.contains(row)),
                    "old Task outbox rows stay byte exact"
                );
            }
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(artifacts, storage::artifact_rows(f).await);
            assert_eq!(files, p.files());
            storage::files(&p, &original);
            let final_sessions = sessions(f).await;
            assert_eq!(
                final_sessions,
                if revoked {
                    initial_sessions
                } else {
                    issued_sessions
                }
            );
            assert_eq!(counter(f).await, consumed);
            browser.advance().await;
            browser.phase("terminal").await;
            storage::assert_task(&p, &original, index, !revoked).await;
            assert_eq!(
                final_outbox,
                storage::rows(f, &f.task, &["collaboration_task_outbox"]).await
            );
            assert_eq!(immutable, immutable_rows(f).await);
            assert_eq!(artifacts, storage::artifact_rows(f).await);
            assert_eq!(files, p.files());
            assert_eq!(final_sessions, sessions(f).await);
            exact_profile(f).await;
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

use super::{
    child::{safe_threads, stopped},
    fixture::*,
    login_fixture,
    process::Browser,
    storage, storage_helpers,
};
use serde_json::json;

mod files;
mod provision;
mod tls;

#[tokio::test]
#[ignore = "requires explicit disposable PostgreSQL, Playwright/Chrome and non-root capless hosts"]
async fn postgres_platform_collaboration_handoff_three_sessions() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let role = f.additional_role().await;
            let p = Prepared::new(f, false).await;
            let original = storage::current(f).await;
            assert!(original.task.input_refs.is_empty());
            let config = provision::configure(&p, &role).await;
            let path = provision::write(&p, &config, "collaboration");
            let mut host = p.spawn_with("--review-config", &path);
            assert!(
                host.ready().await,
                "explicit collaboration host should be available"
            );
            assert!(safe_threads(host.pid(), &p.identity));
            let mut browser = Browser::start_fixture(
                p.input(),
                concat!(
                    env!("CARGO_MANIFEST_DIR"),
                    "/tests/platform_browser_collaboration/collaboration.mjs"
                ),
            )
            .await;
            browser.phase("ready_login").await;
            let counter = ::time::OffsetDateTime::now_utc()
                .unix_timestamp()
                .div_euclid(30) as u64;
            browser
                .send(json!({"otp": login_fixture::otp_for_counter(counter)}))
                .await;
            browser.phase("delivered").await;
            let delivered = storage::current(f).await;
            assert_eq!(u64::from(delivered.task.revision), 2);
            assert_eq!(delivered.task.input_refs.len(), 1);
            provision::counts(f, [0, 0, 0, 0, 0]).await;
            browser.advance().await;
            browser.phase("discussed").await;
            provision::counts(f, [3, 5, 0, 0, 2]).await;
            browser.advance().await;
            browser.phase("reviewed").await;
            provision::counts(f, [3, 5, 1, 0, 2]).await;
            browser.advance().await;
            browser.phase("decided").await;
            provision::counts(f, [3, 5, 1, 1, 2]).await;
            assert_eq!(storage::current(f).await, delivered);
            assert!(stopped(&host.stop().await));
            let mut host = p.spawn_with("--review-config", &path);
            assert!(host.ready().await);
            browser.advance().await;
            browser.phase("reauthorize").await;
            browser.send(json!({"otp":login_fixture::otp()})).await;
            browser.phase("reopened").await;
            provision::counts(f, [3, 5, 1, 1, 2]).await;
            browser.advance().await;
            browser.phase("superseded").await;
            let latest = storage::current(f).await;
            assert_eq!(u64::from(latest.task.revision), 3);
            provision::counts(f, [3, 5, 1, 1, 2]).await;
            let first = provision::decisions(f).await;
            browser.advance().await;
            browser.phase("accepted_new").await;
            provision::counts(f, [4, 6, 2, 2, 2]).await;
            let history = provision::decisions(f).await;
            assert!(history.len() == 2 && history.starts_with(&first));
            browser.advance().await;
            browser.phase("withdrawn").await;
            provision::counts(f, [4, 7, 2, 2, 2]).await;
            assert!(history == provision::decisions(f).await);
            browser.advance().await;
            browser.phase("complete").await;
            browser.finish().await;
            assert_eq!(storage::current(f).await, latest);
            provision::counts(f, [4, 7, 2, 2, 2]).await;
            assert!(stopped(&host.stop().await));
            assert!(storage_helpers::no_connections(f).await);
            assert!(p.finish());
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL and non-root capless hosts"]
async fn postgres_platform_collaboration_refuses_mismatched_provisioning_before_bind() {
    use crate::child::failed;
    use std::time::Duration;
    Fixture::checked(|f| {
        Box::pin(async move {
            let role = f.additional_role().await;
            let p = Prepared::new(f, false).await;
            let config = provision::configure(&p, &role).await;
            let mut host = p.spawn_with(
                "--review-config",
                &provision::write(&p, &config, "known-good"),
            );
            assert!(host.ready().await);
            assert!(stopped(&host.stop().await));
            let wrong_role = config["commands"]["role_oid"].as_u64().unwrap() + 1;
            for (i, (where_, value)) in [
                ("/format_version", json!(2)),
                ("/workspace_config", json!("relative")),
                ("/commands/role", json!(f.role)),
                ("/commands/role_oid", json!(wrong_role)),
                ("/ledger/session_binding", json!("0".repeat(128))),
                ("/ledger/installation_id", json!(uuid::Uuid::new_v4())),
                ("/ledger/max_delegations", json!(14)),
                ("/ledger/namespace_oid", json!(123456789)),
                ("/ledger/thread_oids/2", json!(123456789)),
                (
                    "/ledger/thread_oids/1",
                    config["ledger"]["thread_oids"][0].clone(),
                ),
                ("/reviewers/0/member", config["owner"].clone()),
                (
                    "/reviewers/1/label",
                    config["reviewers"][0]["label"].clone(),
                ),
                ("/task/relation_oids/2", json!(123456789)),
                ("/policy/name", json!("changed.policy")),
                ("/policy", json!(["minutes.review", 1])),
            ]
            .into_iter()
            .enumerate()
            {
                let mut bad = config.clone();
                *bad.pointer_mut(where_).unwrap() = value;
                let file = provision::write(&p, &bad, &format!("invalid-{i}"));
                let mut boot = p.spawn_with("--review-config", &file);
                assert!(!boot.ready().await, "unexpected ready for {where_}");
                let run = boot.finish(None, Duration::from_secs(18)).await;
                assert!(failed(&run), "unexpected startup result for {where_}");
            }
            let file = provision::write(&p, &config, "privilege-check");
            for (index, (privilege, table, present)) in [
                (
                    "SELECT(password_hash)",
                    format!("{}.users", f.source),
                    false,
                ),
                (
                    "UPDATE(snapshot)",
                    format!("{}.collaboration_tasks", f.task),
                    false,
                ),
                (
                    "DELETE",
                    "minutes_reviews.collaboration_review_delegations".into(),
                    false,
                ),
                (
                    "INSERT",
                    "minutes_reviews.collaboration_task_acceptances".into(),
                    true,
                ),
                (
                    "UPDATE",
                    "minutes_reviews.collaboration_review_thread_messages".into(),
                    false,
                ),
                (
                    "INSERT",
                    "minutes_reviews.collaboration_review_thread_reads".into(),
                    true,
                ),
            ]
            .into_iter()
            .enumerate()
            {
                let grant = format!("GRANT {privilege} ON {table} TO {role}");
                let revoke = format!("REVOKE {privilege} ON {table} FROM {role}");
                let (change, restore) = if present {
                    (revoke, grant)
                } else {
                    (grant, revoke)
                };
                f.sql(&change).await;
                let mut boot = p.spawn_with("--review-config", &file);
                assert!(!boot.ready().await, "unexpected privilege profile {index}");
                assert!(failed(&boot.finish(None, Duration::from_secs(18)).await));
                f.sql(&restore).await;
            }
            assert!(within(tokio::net::TcpStream::connect(p.bind))
                .await
                .is_err());
            provision::counts(f, [0; 5]).await;
            assert!(storage_helpers::no_connections(f).await);
            assert!(p.finish());
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires disposable PostgreSQL, openssl and non-root capless hosts"]
async fn postgres_platform_collaboration_tls_rechecks_role_on_live_requests() {
    use reqwest::StatusCode;
    Fixture::checked(|f| {
        Box::pin(async move {
            let role = f.additional_role().await;
            let p = Prepared::new(f, true).await;
            let config = provision::configure(&p, &role).await;
            let path = provision::write(&p, &config, "collaboration-tls");
            let mut host = p.spawn_with("--review-config", &path);
            assert!(host.ready().await);
            let owner = tls::Owner::sign_in(&p).await;
            owner.audience(StatusCode::OK, &config).await;
            // Change only the synthetic role between calls. A pooled connection must
            // not keep serving a roster after its declared privilege profile diverges.
            let table = "minutes_reviews.collaboration_review_delegations";
            f.sql(&format!("GRANT DELETE ON {table} TO {role}")).await;
            owner
                .audience(StatusCode::SERVICE_UNAVAILABLE, &config)
                .await;
            f.sql(&format!("REVOKE DELETE ON {table} FROM {role}"))
                .await;
            owner.audience(StatusCode::OK, &config).await;
            drop(owner);
            assert!(stopped(&host.stop().await));
            provision::counts(f, [0; 5]).await;
            assert!(storage_helpers::no_connections(f).await);
            assert!(p.finish());
        })
    })
    .await;
}

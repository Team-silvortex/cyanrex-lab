use super::{
    fixture::{snapshot, within, Fixture},
    support::Harness,
    TaskRef,
};
use axum::http::StatusCode as S;
use serde_json::json;
use sqlx_core::{connection::Connection, query::query, row::Row};
use sqlx_postgres::PgConnection;
use std::time::Duration;

struct TaskFence {
    connection: PgConnection,
    blocker: i32,
}

impl TaskFence {
    async fn hold(f: &Fixture, task: TaskRef) -> Self {
        let mut connection = within(PgConnection::connect_with(
            f.owner().connect_options().as_ref(),
        ))
        .await
        .unwrap();
        within(query("BEGIN").execute(&mut connection))
            .await
            .unwrap();
        let blocker = within(
            query(&format!(
                "SELECT pg_backend_pid() AS pid FROM {}.collaboration_tasks
                 WHERE task_id=$1 FOR UPDATE",
                f.task
            ))
            .bind(task.task_id.as_uuid())
            .fetch_one(&mut connection),
        )
        .await
        .unwrap()
        .get("pid");
        Self {
            connection,
            blocker,
        }
    }

    // Sample the database clock and the exact waiting backend in the same observation.
    async fn probe(&self, f: &Fixture) -> Option<(i32, i64)> {
        within(
            query(
                "SELECT pid, floor(extract(epoch FROM clock_timestamp()))::bigint AS observed
             FROM pg_catalog.pg_stat_activity
             WHERE datname=$1 AND usename=$2 AND application_name='cyanrex-platform-connection'
             AND $3=ANY(pg_catalog.pg_blocking_pids(pid))",
            )
            .bind(&f.database)
            .bind(&f.role)
            .bind(self.blocker)
            .fetch_optional(f.owner()),
        )
        .await
        .unwrap()
        .map(|row| (row.get("pid"), row.get("observed")))
    }

    async fn wait(&self, f: &Fixture) -> (i32, i64) {
        tokio::time::timeout(Duration::from_secs(2), async {
            loop {
                if let Some(waiter) = self.probe(f).await {
                    return waiter;
                }
                tokio::time::sleep(Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("preflight never blocked on the selected Task row")
    }

    async fn release(mut self) {
        within(query("ROLLBACK").execute(&mut self.connection))
            .await
            .unwrap();
        within(self.connection.close()).await.unwrap();
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_recheck() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = h.router().await;
            let task = h.task(1, 0, "Minutes").await;
            let body = h.intent(&task).await;
            h.post(&app, 0, &body, S::OK).await;

            // The administrator changes exactly the installed marker while the owner waits.
            let before = h.ledger_snapshot().await;
            let rows = snapshot(f).await;
            let catalog = f.snapshot().await;
            let files = h.files();
            let fence = TaskFence::hold(f, task.task.reference).await;
            let (response, changed) = tokio::join!(
                h.exchange(&app, h.request(0, &body), S::SERVICE_UNAVAILABLE),
                async {
                    let (pid, _) = fence.wait(f).await;
                    h.toggle_binding().await;
                    let changed = h.ledger_snapshot().await;
                    assert!(changed[0] != before[0] && changed[1..] == before[1..]);
                    assert_eq!(fence.probe(f).await.map(|w| w.0), Some(pid));
                    fence.release().await;
                    changed
                }
            );
            assert!(
                response
                    == json!({
                        "schema_version":1,
                        "error":{"code":"service_unavailable","outcome":"unconfirmed"}
                    })
            );
            assert!(changed == h.ledger_snapshot().await);
            h.toggle_binding().await;
            assert!(before == h.ledger_snapshot().await);
            assert!(rows == snapshot(f).await);
            assert!(catalog == f.snapshot().await);
            assert!(files == h.files());
            h.post(&app, 0, &body, S::OK).await;

            // Choose a whole-second boundary inside the two-second lock timeout. Require
            // observations of the same wait on both sides, independent of client timing.
            let fence = TaskFence::hold(f, task.task.reference).await;
            let expiry: i64 = within(
                query("SELECT ceil(extract(epoch FROM clock_timestamp()) + 0.7)::bigint")
                    .fetch_one(f.owner()),
            )
            .await
            .unwrap()
            .get(0);
            let mut expiring = body.clone();
            expiring["validity"]["expires_at"] = json!(expiry);
            // Take the baseline outside the short validity window. Only the actual
            // request and the lock observer compete for time before expiry.
            let (response, ()) = tokio::join!(h.exchange(&app, h.request(0, &expiring), S::NOT_FOUND), async {
                let (pid, started) = fence.wait(f).await;
                assert!(started < expiry, "window must be open when the wait begins");
                loop {
                    let (current, now) = fence.probe(f).await.expect("Task wait ended early");
                    assert_eq!(current, pid);
                    if now >= expiry {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(5)).await;
                }
                fence.release().await;
            });
            assert!(response == json!({"schema_version":1,"error":{"code":"not_found","outcome":"unconfirmed"}}));
            assert!(before == h.ledger_snapshot().await);
            assert!(rows == snapshot(f).await);
            assert!(catalog == f.snapshot().await);
            assert!(files == h.files());
            h.post(&app, 0, &body, S::OK).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

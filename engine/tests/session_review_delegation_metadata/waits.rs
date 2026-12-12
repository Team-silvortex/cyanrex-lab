use super::{fixture::*, *};
use std::time::Duration;

async fn blocked(f: &Fixture, pid: i32) -> bool {
    tokio::time::timeout(Duration::from_secs(1), async {
        loop {
            let found: bool = query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=$1 AND wait_event_type='Lock' AND $2=ANY(pg_blocking_pids(pid))) AS yes")
                .bind(&f.auth.base.schema).bind(pid).fetch_one(&f.ledger.admin).await.unwrap().get("yes");
            if found { return true; }
            tokio::task::yield_now().await;
        }
    }).await.unwrap_or(false)
}
async fn expired(f: &Fixture) -> bool {
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            let yes: bool = query(&format!(
                "SELECT expires_at<=clock_timestamp() AS yes FROM {}.sessions WHERE token=$1",
                f.auth.base.schema
            ))
            .bind(source_fixture::token_hash(&f.auth.learner_token))
            .fetch_one(&f.ledger.admin)
            .await
            .unwrap()
            .get("yes");
            if yes {
                return true;
            }
            tokio::task::yield_now().await;
        }
    })
    .await
    .unwrap_or(false)
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_review_metadata_wait_rechecks_fresh_session_expiry() {
    for revoke in [false, true] {
        let f = Fixture::ready().await;
        let issued = f.issue(1).await;
        query("UPDATE sessions SET expires_at=clock_timestamp()+INTERVAL '1.3 seconds' WHERE token=$1")
            .bind(source_fixture::token_hash(&f.auth.learner_token)).execute(&f.auth.base.pool).await.unwrap();
        let before = f.snapshot().await;
        let mut holder = f.ledger.admin.begin().await.unwrap();
        // ACCESS EXCLUSIVE reaches both metadata readers and writers, without lock upgrade cycles.
        query(&format!(
            "LOCK TABLE {}.{MARKER} IN ACCESS EXCLUSIVE MODE",
            f.ledger.schema
        ))
        .execute(&mut *holder)
        .await
        .unwrap();
        let pid: i32 = query("SELECT pg_backend_pid() AS n")
            .fetch_one(&mut *holder)
            .await
            .unwrap()
            .get("n");
        let mut pending = Box::pin(async {
            if revoke {
                f.revoke(1, 1).await
            } else {
                f.get(1).await
            }
        });
        let mut early = None;
        let waited =
            tokio::select! { r=&mut pending => { early=Some(r); false }, w=blocked(&f,pid)=>w };
        let elapsed = waited && expired(&f).await;
        holder.rollback().await.unwrap();
        let result = match early {
            Some(r) => r,
            None => pending.as_mut().await,
        };
        drop(pending);
        let after = f.snapshot().await;
        let retained = f.ledger.store.get(delegation(1), f.owner()).await;
        f.cleanup().await;
        assert!(
            waited && elapsed,
            "command must actually block after original Session admission"
        );
        assert_eq!(
            result,
            Err(session_error(SessionCommandError::InvalidSession))
        );
        assert_eq!(after, before);
        assert_eq!(retained.unwrap(), Some(issued));
    }
}

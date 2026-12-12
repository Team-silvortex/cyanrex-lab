use super::{fixture::*, *};
use std::time::Duration;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_window_expires_while_blocked() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let key = id();
    // Block the deferred trigger after both INSERTs, never the initial preflight.
    f.deferred("PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA),797);")
        .await;
    let mut holder = f.ledger.begin().await.unwrap();
    let pid: i32 =
        query("SELECT pg_backend_pid(),pg_advisory_xact_lock(hashtext(current_schema()),797)")
            .fetch_one(&mut *holder)
            .await
            .unwrap()
            .get(0);
    // Keep the wait below the Source's 2 s lock timeout. Actual PostgreSQL time, not a fixed
    // sleep or the client clock, must cross the exclusive end while this same backend blocks.
    let expires: i64 = query("SELECT round(extract(epoch FROM clock_timestamp())+1)::bigint")
        .fetch_one(&f.auth.base.admin)
        .await
        .unwrap()
        .get(0);
    let intent = TaskReviewDelegationIntent::new(
        task.reference,
        task.revision,
        f.owner,
        f.reviewer,
        vec![],
        policy(),
        ReviewDelegationValidity::new(expires as u64 - 60, expires as u64).unwrap(),
    )
    .unwrap();
    let mut pending = Box::pin(f.issue(key, intent));
    let observation = tokio::time::timeout(Duration::from_secs(2), async {
        let mut seen_live = false;
        loop {
            let row = query(
                "SELECT extract(epoch FROM clock_timestamp()) >= $1::bigint,
                EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name=$2
                AND wait_event_type='Lock' AND $3=ANY(pg_blocking_pids(pid)))",
            )
            .bind(expires)
            .bind(&f.auth.base.schema)
            .bind(pid)
            .fetch_one(&f.auth.base.admin)
            .await
            .unwrap();
            let blocked = row.get::<bool, _>(1);
            if row.get::<bool, _>(0) {
                return seen_live && blocked;
            }
            seen_live |= blocked;
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    });
    let (waited, early) = tokio::select! {
        result = &mut pending => (false,Some(result)),
        observed = observation => (observed.unwrap_or(false),None),
    };
    holder.rollback().await.unwrap();
    let result = match early {
        Some(result) => result,
        None => pending.as_mut().await,
    };
    drop(pending);
    let reached = f.remove_fault().await;
    let counts = f.counts().await;
    let healthy = f.issue(key, f.intent(&task)).await;
    f.cleanup().await;
    assert!(
        waited && reached,
        "expected a real wait across expiry and a completed trigger"
    );
    assert!(matches!(
        result,
        Err(IssueError::Check(Error::OutsideWindow))
    ));
    assert_eq!(counts, (0, 0));
    assert!(healthy.is_ok());
}

use super::*;
use std::time::Duration;

const DEFER: &str = "PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA), 837);";

async fn held(
    f: &Fixture,
) -> (
    sqlx_core::transaction::Transaction<'static, sqlx_postgres::Postgres>,
    i32,
) {
    let mut holder = f.ledger.begin().await.unwrap();
    let pid =
        query("SELECT pg_backend_pid(),pg_advisory_xact_lock(hashtext(current_schema()),837)")
            .fetch_one(&mut *holder)
            .await
            .unwrap()
            .get(0);
    (holder, pid)
}

async fn blocked(f: &Fixture, pid: i32) -> i32 {
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            if let Some(row) = query(
                "SELECT pid FROM pg_stat_activity WHERE application_name=$1
                AND wait_event_type='Lock' AND $2=ANY(pg_blocking_pids(pid))",
            )
            .bind(&f.auth.base.schema)
            .bind(pid)
            .fetch_optional(&f.auth.base.admin)
            .await
            .unwrap()
            {
                return row.get(0);
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .expect("expected an actual database wait")
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_concurrent_invitations() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let a = f.approved(&task.task).await;
    let b = f.approved(&task.task).await;
    f.inject(true, DEFER).await;
    let (holder, pid) = held(&f).await;
    let mut first = Box::pin(f.accept(&a));
    let writer = tokio::select! {
        _ = &mut first => panic!("first acceptance bypassed the deferred wait"),
        writer = blocked(&f,pid) => writer,
    };
    let mut second = Box::pin(f.accept(&b));
    tokio::select! {
        _ = &mut second => panic!("second acceptance bypassed the first"),
        _ = &mut first => panic!("first acceptance escaped"),
        _ = blocked(&f,writer) => (),
    }
    holder.rollback().await.unwrap();
    let (winner, conflict) = tokio::join!(first, second);
    f.remove_accept_fault().await;
    f.check(&winner.unwrap().unwrap(), &a);
    assert!(matches!(conflict, Err(AcceptError::AlreadyAccepted)));
    f.check(&f.inspect(&a).await.unwrap().unwrap(), &a);
    assert!(f.inspect(&b).await.unwrap().is_none());
    assert_eq!(f.accepted_count().await, 1);
    f.unchanged(&task, 1).await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_queued_behind_revocation() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let request = f.approved(&task.task).await;
    f.deferred(DEFER).await;
    let (holder, pid) = held(&f).await;
    let mut revoke = Box::pin(f.revoke(request.delegation_id));
    let writer = tokio::select! {
        _ = &mut revoke => panic!("revocation bypassed the deferred wait"),
        writer = blocked(&f,pid) => writer,
    };
    let mut accept = Box::pin(f.accept(&request));
    tokio::select! {
        _ = &mut accept => panic!("acceptance bypassed revocation"),
        _ = &mut revoke => panic!("revocation escaped"),
        _ = blocked(&f,writer) => (),
    }
    holder.rollback().await.unwrap();
    let ((), result) = tokio::join!(revoke, accept);
    assert!(result.unwrap().is_none());
    assert!(f.remove_fault().await);
    assert_eq!(f.accepted_count().await, 0);
    assert_eq!(f.counts().await, (1, 2));
    f.cleanup().await;
}

async fn expired_after_write(session: bool) {
    let mut f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let expiry: i64 = query("SELECT ceil(extract(epoch FROM clock_timestamp())+3)::bigint")
        .fetch_one(&f.auth.base.admin)
        .await
        .unwrap()
        .get(0);
    if !session {
        f.base.window = ReviewDelegationValidity::new(expiry as u64 - 60, expiry as u64).unwrap();
    }
    let request = f.approved(&task.task).await;
    f.inject(true, DEFER).await;
    let (holder, pid) = held(&f).await;
    if session {
        let count = query("UPDATE sessions SET expires_at=to_timestamp($1::bigint) WHERE token=$2")
            .bind(expiry)
            .bind(source_fixture::token_hash(&f.auth.learner_token))
            .execute(&f.auth.base.pool)
            .await
            .unwrap()
            .rows_affected();
        assert_eq!(count, 1);
    }
    let remaining = || async {
        query("SELECT $1::bigint-extract(epoch FROM clock_timestamp())::float8")
            .bind(expiry)
            .fetch_one(&f.auth.base.admin)
            .await
            .unwrap()
            .get::<f64, _>(0)
    };
    // Aim for a one-second wait while PostgreSQL enforces the two-second lock timeout.
    let delay = remaining().await - 1.0;
    assert!((0.0..=4.0).contains(&delay));
    tokio::time::sleep(Duration::from_secs_f64(delay)).await;
    let mut accept = Box::pin(f.accept(&request));
    let writer = tokio::select! {
        _ = &mut accept => panic!("acceptance did not reach the post-write lock"),
        writer = blocked(&f,pid) => writer,
    };
    assert!(remaining().await > 0.0);
    tokio::time::timeout(Duration::from_secs(2), async {
        while remaining().await > 0.0 {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(writer, blocked(&f, pid).await);
    holder.rollback().await.unwrap();
    let outcome = accept.await;
    f.remove_accept_fault().await;
    assert!(outcome.is_err());
    assert_eq!(f.accepted_count().await, 0);
    assert_eq!(f.counts().await, (1, 1));
    f.unchanged(&task, 1).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_expiry_after_write() {
    expired_after_write(true).await;
    expired_after_write(false).await;
}

use super::*;
use std::time::Duration;

const DEFER: &str = "PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA), 823);";

async fn held(
    f: &Fixture,
) -> (
    sqlx_core::transaction::Transaction<'static, sqlx_postgres::Postgres>,
    i32,
) {
    let mut holder = f.ledger.begin().await.unwrap();
    let pid =
        query("SELECT pg_backend_pid(),pg_advisory_xact_lock(hashtext(current_schema()),823)")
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
async fn postgres_review_queued_behind_revocation() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = f.invite(&task.task).await;
    f.deferred(DEFER).await;
    let (holder, pid) = held(&f).await;
    let mut revoke = Box::pin(f.revoke(key));
    let writer = tokio::select! {
        _ = &mut revoke => panic!("revocation bypassed the deferred wait"),
        writer = blocked(&f,pid) => writer,
    };
    let mut submit = Box::pin(f.submit(key));
    tokio::select! {
        _ = &mut submit => panic!("opinion did not wait for the owner"),
        _ = &mut revoke => panic!("owner write escaped"),
        _ = blocked(&f,writer) => (),
    }
    holder.rollback().await.unwrap();
    let ((), outcome) = tokio::join!(revoke, submit);
    assert!(outcome.unwrap().is_none());
    assert!(f.remove_fault().await);
    assert_eq!(f.totals().await, (1, 0));
    assert_eq!(f.counts().await, (1, 2));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_concurrent_submissions() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = f.invite(&task.task).await;
    f.inject(true, DEFER).await;
    let (holder, pid) = held(&f).await;
    let mut first = Box::pin(f.submit(key));
    let writer = tokio::select! {
        _ = &mut first => panic!("first opinion bypassed deferred wait"),
        writer = blocked(&f,pid) => writer,
    };
    let mut second = Box::pin(f.submit_as(
        &f.auth.target_token,
        key,
        rev(1),
        HumanReviewVerdict::ChangesRequested,
        "Different opinion",
    ));
    tokio::select! {
        _ = &mut second => panic!("second opinion bypassed pending first opinion"),
        _ = &mut first => panic!("first opinion escaped"),
        _ = blocked(&f,writer) => (),
    }
    holder.rollback().await.unwrap();
    let (a, b) = tokio::join!(first, second);
    f.remove_review_fault().await;
    let committed = a.unwrap().unwrap();
    assert!(matches!(
        b,
        Err(SessionDelegatedReviewError::AlreadySubmitted)
    ));
    assert!(f.opinion(key).await.unwrap().unwrap().review() == committed.review());
    assert_eq!(f.totals().await, (1, 1));
    f.cleanup().await;
}

async fn expired_after_write(session: bool) {
    let mut f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let expiry: i64 = query("SELECT ceil(extract(epoch FROM clock_timestamp())+2)::bigint")
        .fetch_one(&f.auth.base.admin)
        .await
        .unwrap()
        .get(0);
    if !session {
        f.base.window = ReviewDelegationValidity::new(expiry as u64 - 60, expiry as u64).unwrap();
    }
    let key = f.invite(&task.task).await;
    f.inject(true, DEFER).await;
    let (holder, pid) = held(&f).await;
    if session {
        let changed =
            query("UPDATE sessions SET expires_at=to_timestamp($1::bigint) WHERE token=$2")
                .bind(expiry)
                .bind(source_fixture::token_hash(&f.auth.target_token))
                .execute(&f.auth.base.pool)
                .await
                .unwrap();
        assert_eq!(changed.rows_affected(), 1);
    }
    let remaining = || async {
        query("SELECT $1::bigint - extract(epoch FROM clock_timestamp())::float8")
            .bind(expiry)
            .fetch_one(&f.auth.base.admin)
            .await
            .unwrap()
            .get::<f64, _>(0)
    };
    // Enter the post-write wait about one second before expiry, within the 2 s lock budget.
    let delay = remaining().await - 1.0;
    assert!((0.0..=3.0).contains(&delay));
    tokio::time::sleep(Duration::from_secs_f64(delay)).await;
    let mut write = Box::pin(f.submit(key));
    let writer = tokio::select! {
        _ = &mut write => panic!("opinion did not wait for the deferred operation"),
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
    let outcome = write.await;
    f.remove_review_fault().await;
    assert!(outcome.is_err());
    assert_eq!(f.totals().await, (1, 0));
    assert_eq!(f.counts().await, (1, 1));
    assert!(f.opinion(key).await.unwrap().is_none());
    f.unchanged(&task, 1).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_session_expires_after_write() {
    expired_after_write(true).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_delegation_expires_after_write() {
    expired_after_write(false).await;
}

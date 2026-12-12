use super::{fixture::Fixture, *};
use cyanrex_engine::services::auth_service::durable_source::SessionCommandError;
use std::time::Duration;

async fn wait_for_blocker(f: &Fixture, pid: i32) -> i32 {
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
    .expect("the exact backend must block")
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_waits_for_revocation() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = id();
    let issued = f.issue(key, f.intent(&task.task)).await.unwrap();
    assert!(f.read(key).await.unwrap().is_some());
    // The ordinary owner command has already performed both writes, but cannot commit.
    f.deferred("PERFORM pg_advisory_xact_lock(hashtext(TG_TABLE_SCHEMA),808);")
        .await;
    let mut holder = f.ledger.begin().await.unwrap();
    let pid: i32 =
        query("SELECT pg_backend_pid(),pg_advisory_xact_lock(hashtext(current_schema()),808)")
            .fetch_one(&mut *holder)
            .await
            .unwrap()
            .get(0);
    let mut revoke = Box::pin(f.auth.source.revoke_session_review_delegation_metadata(
        &f.auth.learner_token,
        f.issue_workspace.metadata(),
        key,
        issued.revision(),
    ));
    let writer = tokio::select! {
        _ = &mut revoke => panic!("revocation did not wait on the deferred operation"),
        writer = wait_for_blocker(&f,pid) => writer,
    };
    let mut recipient = Box::pin(f.read(key));
    tokio::select! {
        _ = &mut recipient => panic!("read did not wait for the owner write"),
        _ = &mut revoke => panic!("owner write was not held"),
        _ = wait_for_blocker(&f,writer) => (),
    }
    holder.rollback().await.unwrap();
    let (revoked, read) = tokio::join!(revoke, recipient);
    assert_eq!(
        revoked.unwrap().unwrap().state(),
        ReviewDelegationState::Revoked
    );
    assert!(read.unwrap().is_none());
    assert!(f.remove_fault().await);
    assert_eq!(f.counts().await, (1, 2));
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_holds_authority_through_content_wait() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Memo").await;
    let task = f.create(vec![pin.clone()]).await;
    let key = id();
    let issued = f.issue(key, f.intent(&task.task)).await.unwrap();
    let mut holder = f.artifact_pool.begin().await.unwrap();
    let pid: i32 = query(
        "SELECT pg_backend_pid() FROM collaboration_artifacts WHERE artifact_id=$1 FOR UPDATE",
    )
    .bind(pin.artifact_id.as_uuid())
    .fetch_one(&mut *holder)
    .await
    .unwrap()
    .get(0);
    let mut read = Box::pin(f.read(key));
    let reader = tokio::select! {
        _ = &mut read => panic!("read did not reach the pinned Artifact"),
        reader = wait_for_blocker(&f, pid) => reader,
    };
    // This time the reader arrived first. Its original SHARE lock must survive the file wait.
    let mut revoke = Box::pin(f.auth.source.revoke_session_review_delegation_metadata(
        &f.auth.learner_token,
        f.issue_workspace.metadata(),
        key,
        issued.revision(),
    ));
    tokio::select! {
        _ = &mut revoke => panic!("revocation passed the in-flight read"),
        _ = &mut read => panic!("the Artifact should still be locked"),
        _ = wait_for_blocker(&f, reader) => (),
    }
    holder.rollback().await.unwrap();
    let (opened, closed) = tokio::join!(read, revoke);
    let opened = opened.unwrap().unwrap();
    assert!(opened.inputs().len() == 1 && opened.inputs()[0] == b"Memo");
    assert_eq!(
        closed.unwrap().unwrap().state(),
        ReviewDelegationState::Revoked
    );
    assert!(f.read(key).await.unwrap().is_none());
    assert_eq!(f.counts().await, (1, 2));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_expires_during_task_wait() {
    let mut f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let key = id();
    let expires: i64 = query("SELECT ceil(extract(epoch FROM clock_timestamp())+2)::bigint")
        .fetch_one(&f.auth.base.admin)
        .await
        .unwrap()
        .get(0);
    f.base.window = ReviewDelegationValidity::new(expires as u64 - 60, expires as u64).unwrap();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    assert!(f.read(key).await.unwrap().is_some());
    let mut holder = f.task_pool.begin().await.unwrap();
    let pid: i32 = query("SELECT pg_backend_pid() FROM collaboration_tasks FOR UPDATE")
        .fetch_one(&mut *holder)
        .await
        .unwrap()
        .get(0);
    // Enter the lock wait about one second before expiry, inside the two-second lock budget.
    let remaining = || async {
        query("SELECT $1::bigint - extract(epoch FROM clock_timestamp())::float8")
            .bind(expires)
            .fetch_one(&f.auth.base.admin)
            .await
            .unwrap()
            .get::<f64, _>(0)
    };
    let delay = remaining().await - 1.0;
    assert!((0.0..=3.0).contains(&delay));
    tokio::time::sleep(Duration::from_secs_f64(delay)).await;
    let mut read = Box::pin(f.read(key));
    let reader = tokio::select! {
        _ = &mut read => panic!("read did not reach the locked Task"),
        reader = wait_for_blocker(&f,pid) => reader,
    };
    assert!(remaining().await > 0.0);
    tokio::time::timeout(Duration::from_secs(2), async {
        while remaining().await > 0.0 {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(reader, wait_for_blocker(&f, pid).await);
    holder.rollback().await.unwrap();
    assert!(read.await.unwrap().is_none());
    assert!(f.read(key).await.unwrap().is_none());
    assert_eq!(f.counts().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_read_session_expires_during_artifact_wait() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Meeting minutes").await;
    let task = f.create(vec![pin.clone()]).await;
    let key = id();
    f.issue(key, f.intent(&task.task)).await.unwrap();
    assert!(f.read(key).await.unwrap().is_some());

    let mut holder = f.artifact_pool.begin().await.unwrap();
    let pid: i32 = query(
        "SELECT pg_backend_pid() FROM collaboration_artifacts WHERE artifact_id=$1 FOR UPDATE",
    )
    .bind(pin.artifact_id.as_uuid())
    .fetch_one(&mut *holder)
    .await
    .unwrap()
    .get(0);
    let digest = source_fixture::token_hash(&f.auth.target_token);
    let changed = query(
        "UPDATE sessions SET expires_at=clock_timestamp()+INTERVAL '1.2 seconds' WHERE token=$1",
    )
    .bind(&digest)
    .execute(&f.auth.base.pool)
    .await
    .unwrap();
    assert_eq!(changed.rows_affected(), 1);
    let status = format!(
        "SELECT expires_at <= clock_timestamp(), floor(extract(epoch FROM clock_timestamp()))::bigint
         FROM {}.sessions WHERE token=$1", f.auth.base.schema
    );
    let expired = || async {
        let row = query(&status)
            .bind(&digest)
            .fetch_one(&f.auth.base.admin)
            .await
            .unwrap();
        // Only the reviewer's Session may expire in this scenario.
        assert!(f.window.contains(row.get::<i64, _>(1) as u64));
        row.get::<bool, _>(0)
    };
    let mut read = Box::pin(f.read(key));
    let reader = tokio::select! {
        _ = &mut read => panic!("read did not wait on the pinned Artifact"),
        reader = wait_for_blocker(&f,pid) => reader,
    };
    assert!(!expired().await);
    tokio::time::timeout(Duration::from_secs(2), async {
        while !expired().await {
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    assert_eq!(reader, wait_for_blocker(&f, pid).await);
    holder.rollback().await.unwrap();
    assert!(matches!(
        read.await,
        Err(SessionReviewReadError::Session(
            SessionCommandError::InvalidSession
        ))
    ));
    assert!(f.get(key).await.is_some());
    assert_eq!(f.counts().await, (1, 1));
    f.assert_pool_restored().await;
    f.cleanup().await;
}

use super::{support::*, *};
use cyanrex_engine::services::collaboration_identity_store::IdentityStoreError;
use std::time::Duration;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_exact_owner_and_private_task() {
    let mut f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let task = f.create(vec![]).await.task;
    let intent = f.intent(&task);
    for token in [&f.auth.manager_token, &f.auth.target_token] {
        assert_eq!(
            f.auth
                .source
                .preflight_session_review_delegation(token, &workspace, &intent)
                .await,
            Err(Error::OwnerMismatch)
        );
    }
    let owner = f.owner;
    for claimed in [
        ReviewParticipantRef::new(owner.principal(), id()),
        ReviewParticipantRef::new(f.auth.manager.principal.reference, owner.account_id()),
    ] {
        f.owner = claimed;
        assert_eq!(
            f.check(&workspace, &f.intent(&task)).await,
            Err(Error::OwnerMismatch)
        );
    }
    f.owner = owner;
    let foreign = f
        .request(
            &f.auth.manager_token,
            id(),
            content::manifest("Foreign", vec![]),
        )
        .await
        .unwrap();
    let mut missing = task.clone();
    missing.reference.task_id = id();
    for invisible in [foreign.task, missing] {
        assert_eq!(
            f.check(&workspace, &f.intent(&invisible)).await,
            Err(Error::TaskMismatch)
        );
    }
    f.check(&workspace, &intent).await.unwrap();
    f.auth.source.logout(&f.auth.learner_token).await.unwrap();
    assert_eq!(
        f.check(&workspace, &intent).await,
        Err(Error::Session(SessionCommandError::InvalidSession))
    );
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_reviewer_identity_and_membership() {
    let mut f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let task = f.create(vec![]).await.task;
    let reviewer = f.reviewer;
    // Reviewer need not be online. Their exact active identity and membership are still required.
    f.auth.source.logout(&f.auth.target_token).await.unwrap();
    f.check(&workspace, &f.intent(&task)).await.unwrap();
    for claimed in [
        ReviewParticipantRef::new(reviewer.principal(), id()),
        ReviewParticipantRef::new(
            PrincipalRef {
                authority_id: authority(),
                principal_id: id(),
            },
            reviewer.account_id(),
        ),
        ReviewParticipantRef::new(f.auth.manager.principal.reference, reviewer.account_id()),
    ] {
        f.reviewer = claimed;
        assert_eq!(
            f.check(&workspace, &f.intent(&task)).await,
            Err(Error::ReviewerUnavailable)
        );
    }
    f.reviewer = reviewer;
    let current = f.auth.current(reviewer.principal().principal_id).await;
    let mut desired = current.policy;
    desired.membership.status = MembershipStatus::Suspended;
    f.auth
        .source
        .apply_session_policy_command(
            &f.auth.manager_token,
            &SessionPolicyCommand {
                command_id: id(),
                expected_revision: Some(current.revision),
                desired,
            },
        )
        .await
        .unwrap();
    assert_eq!(
        f.check(&workspace, &f.intent(&task)).await,
        Err(Error::ReviewerUnavailable)
    );
    // An inconsistent membership and audit history is a storage fault. It must neither
    // admit the reviewer nor collapse into the ordinary unavailable-participant outcome.
    let changed = query(
        "UPDATE collaboration_memberships SET status='active'
         WHERE principal_id=$1 AND status='suspended'",
    )
    .bind(reviewer.principal().principal_id.as_uuid())
    .execute(&f.auth.base.pool)
    .await
    .unwrap();
    assert_eq!(changed.rows_affected(), 1);
    assert_eq!(
        f.check(&workspace, &f.intent(&task)).await,
        Err(Error::Session(SessionCommandError::Identity(
            IdentityStoreError::InvalidRecord
        )))
    );
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_configured_policy_and_window() {
    let mut f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let task = f.create(vec![]).await.task;
    for wrong in [
        VersionedName {
            name: "sample.other".parse().unwrap(),
            ..policy()
        },
        VersionedName {
            version: 2.try_into().unwrap(),
            ..policy()
        },
    ] {
        let intent = TaskReviewDelegationIntent::new(
            task.reference,
            task.revision,
            f.owner,
            f.reviewer,
            vec![],
            wrong,
            f.window,
        )
        .unwrap();
        assert_eq!(
            f.check(&workspace, &intent).await,
            Err(Error::PolicyMismatch)
        );
    }
    f.check(&workspace, &f.intent(&task)).await.unwrap();
    let end = f.window.expires_at();
    for (start, end) in [(1, 2), (end, end + 300)] {
        f.window = ReviewDelegationValidity::new(start, end).unwrap();
        assert_eq!(
            f.check(&workspace, &f.intent(&task)).await,
            Err(Error::OutsideWindow)
        );
    }
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_expiry_during_task_wait() {
    let mut f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let task = f.create(vec![]).await.task;
    let mut blocker = f.task_pool.begin().await.unwrap();
    query("SELECT 1 FROM collaboration_tasks FOR UPDATE")
        .fetch_one(&mut *blocker)
        .await
        .unwrap();
    // Round to a whole second 0.5–1.5s ahead, below the Source's two-second lock timeout.
    let expires: i64 = query("SELECT round(extract(epoch FROM clock_timestamp())+1)::bigint")
        .fetch_one(&f.auth.base.admin)
        .await
        .unwrap()
        .get(0);
    f.window = ReviewDelegationValidity::new(expires as u64 - 60, expires as u64).unwrap();
    let intent = f.intent(&task);
    let mut pending = Box::pin(f.check(&workspace, &intent));
    tokio::select! {
        early = &mut pending => panic!("expected a real Task lock wait, got {early:?}"),
        () = f.auth.base.wait_blocked() => (),
    }
    let started_before_expiry: bool =
        query("SELECT extract(epoch FROM clock_timestamp()) < $1::bigint")
            .bind(expires)
            .fetch_one(&f.auth.base.admin)
            .await
            .unwrap()
            .get(0);
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            let expired: bool = query("SELECT extract(epoch FROM clock_timestamp()) >= $1::bigint")
                .bind(expires)
                .fetch_one(&f.auth.base.admin)
                .await
                .unwrap()
                .get(0);
            if expired {
                break;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    blocker.rollback().await.unwrap();
    let result = pending.await;
    f.cleanup().await;
    assert!(started_before_expiry);
    assert_eq!(result, Err(Error::OutsideWindow));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_preflight_session_expiry_during_artifact_wait() {
    let f = Fixture::ready().await;
    let workspace = f.workspace_for(3, None).await;
    let input = f.artifact(b"Review notes").await;
    let task = f.create(vec![input.clone()]).await;
    let intent = f.intent(&task.task);
    let mut blocker = f.artifact_pool.begin().await.unwrap();
    let pid: i32 = query(
        "SELECT pg_backend_pid() FROM collaboration_artifacts WHERE artifact_id = $1 FOR UPDATE",
    )
    .bind(input.artifact_id.as_uuid())
    .fetch_one(&mut *blocker)
    .await
    .unwrap()
    .get(0);
    let digest = source_fixture::token_hash(&f.auth.learner_token);
    query("UPDATE sessions SET expires_at = clock_timestamp() + INTERVAL '1.2 seconds' WHERE token = $1")
        .bind(&digest)
        .execute(&f.auth.base.pool)
        .await
        .unwrap();
    // Observe the same blocker both before and after Session expiry, with a live review window.
    let status = format!(
        "SELECT expires_at <= clock_timestamp() AS expired,
                floor(extract(epoch FROM clock_timestamp()))::bigint AS now,
                EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name = $2
                    AND wait_event_type = 'Lock' AND $3 = ANY(pg_blocking_pids(pid))) AS blocked
         FROM {}.sessions WHERE token = $1",
        f.auth.base.schema
    );
    let mut pending = Box::pin(f.check(&workspace, &intent));
    tokio::select! {
        early = &mut pending => panic!("expected a real Artifact lock wait, got {early:?}"),
        () = f.auth.base.wait_blocked() => (),
    }
    let observed = tokio::time::timeout(Duration::from_secs(2), async {
        let mut live = false;
        loop {
            let row = query(&status)
                .bind(&digest)
                .bind(&f.auth.base.schema)
                .bind(pid)
                .fetch_one(&f.auth.base.admin)
                .await
                .unwrap();
            if !row.get::<bool, _>("blocked") || !f.window.contains(row.get::<i64, _>("now") as u64)
            {
                return false;
            }
            if row.get::<bool, _>("expired") {
                return live;
            }
            live = true;
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap_or(false);
    blocker.rollback().await.unwrap();
    let result = pending.await;
    f.unchanged(&task, 1).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
    assert!(
        observed,
        "the owner Session must expire while blocked on the pinned Artifact"
    );
    assert_eq!(
        result,
        Err(Error::Session(SessionCommandError::InvalidSession))
    );
}

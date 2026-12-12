use super::{fixture::*, *};

enum Fault {
    Reviewer,
    Manifest,
    OtherDelegation,
}

async fn assert_rollback(fault: Fault) {
    let f = Fixture::ready().await;
    let original = f.create(vec![]).await;
    let other_id = id();
    let existing = f.issue(other_id, f.intent(&original.task)).await.unwrap();
    let source = &f.auth.source;
    let owner = &f.auth.learner_token;
    let workspace = f.issue_workspace.metadata();
    let before = source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .unwrap();
    assert_eq!(before.events().len(), 1);
    let task = f.create(vec![f.artifact(b"memo").await]).await;
    let body = match fault {
        Fault::Reviewer => format!(
            "UPDATE {}.collaboration_memberships SET status='suspended'
            WHERE principal_id='{}' AND status='active';",
            f.auth.base.schema,
            f.reviewer.principal().principal_id
        ),
        // Both the head and the latest event remain well formed and agree. Only the exact
        // pre-write manifest differs; revision, Artifact pins and Task snapshot have not changed.
        Fault::Manifest => ["collaboration_tasks", "collaboration_task_outbox"]
            .map(|table| {
                format!(
            "UPDATE {}.{table} SET manifest=replace(manifest,'future.language','other.language')
              WHERE task_id='{}' AND manifest LIKE '%future.language%';
              IF NOT FOUND THEN RAISE EXCEPTION 'expected original manifest'; END IF;",
            f.task_schema,task.task.reference.task_id
        )
            })
            .join("\n"),
        Fault::OtherDelegation => format!(
            "DELETE FROM {}.{HEADS} WHERE delegation_id='{other_id}';
            DELETE FROM {}.{CHANGES} WHERE delegation_id='{other_id}';",
            f.namespace, f.namespace
        ),
    };
    f.deferred(&format!(
        "{body} IF NOT FOUND THEN RAISE EXCEPTION 'fault missed target'; END IF;"
    ))
    .await;
    let key = id();
    let result = f.issue(key, f.intent(&task.task)).await;
    let reached = f.remove_fault().await;
    let snapshot = f.counts().await;
    let absent = f.get(key).await;
    let retained = f.get(other_id).await;
    let after = source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .unwrap();
    assert!(after.events() == before.events());
    f.unchanged(&task, 2).await;
    let status = f
        .auth
        .current(f.reviewer.principal().principal_id)
        .await
        .policy
        .membership
        .status;
    let healthy = f.issue(key, f.intent(&task.task)).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
    assert!(
        reached,
        "the intended deferred mutation must complete before verification"
    );
    assert!(result.is_err());
    assert_eq!(snapshot, (1, 1));
    assert!(absent.is_none());
    assert_eq!(retained, Some(existing));
    assert_eq!(status, MembershipStatus::Active);
    assert!(
        healthy.is_ok(),
        "after removal of the synthetic fault the same ID is still unused"
    );
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_deferred_reviewer_change_rolls_back() {
    assert_rollback(Fault::Reviewer).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_deferred_same_revision_change_rolls_back() {
    assert_rollback(Fault::Manifest).await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_issue_deferred_foreign_deletion_rolls_back() {
    assert_rollback(Fault::OtherDelegation).await;
    check_revocation_outbox().await;
}

async fn check_revocation_outbox() {
    let f = Fixture::ready().await;
    let key = id();
    let task = f.create(vec![]).await;
    let issued = f.issue(key, f.intent(&task.task)).await.unwrap();
    let source = &f.auth.source;
    let owner = &f.auth.learner_token;
    let workspace = f.issue_workspace.metadata();
    let initial = source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .unwrap();
    assert_eq!(initial.events().len(), 1);
    let done = [initial.events()[0].id()];
    // The trigger removes just the new transition. The head must roll back too.
    f.deferred(&format!(
        "DELETE FROM {}.{CHANGES} WHERE delegation_id=NEW.delegation_id AND revision=2;
         IF NOT FOUND THEN RAISE EXCEPTION 'missing revocation'; END IF;",
        f.namespace
    ))
    .await;
    let revoke = source
        .revoke_session_review_delegation_metadata(owner, workspace, key, origins::rev(1))
        .await;
    assert!(f.remove_fault().await);
    assert!(revoke.is_err());
    assert_eq!(f.get(key).await, Some(issued));
    let replay = source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .unwrap();
    assert!(replay.events() == initial.events());

    // Even an acknowledged event must still have intact history and a head.
    f.sql(&format!("UPDATE {CHANGES} SET recorded_at=recorded_at-1"))
        .await;
    assert!(source
        .read_session_review_delegation_outbox(owner, workspace, &done)
        .await
        .is_err());
    f.sql(&format!("UPDATE {CHANGES} SET recorded_at=recorded_at+1"))
        .await;
    f.sql(&format!("DELETE FROM {HEADS}")).await;
    assert!(source
        .read_session_review_delegation_outbox(owner, workspace, &[])
        .await
        .is_err());
    // A different account must never decode or learn this owner's orphan.
    let foreign = source
        .read_session_review_delegation_outbox(&f.auth.target_token, workspace, &[])
        .await
        .unwrap();
    assert!(foreign.events().is_empty());
    f.cleanup().await;
}

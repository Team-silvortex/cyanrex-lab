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
}

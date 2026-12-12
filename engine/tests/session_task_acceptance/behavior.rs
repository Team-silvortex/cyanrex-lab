use super::*;

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_manual_task_and_one_receipt() {
    let f = Fixture::install(false).await;
    let task = f
        .auth
        .source
        .create_session_manual_task(&f.auth.learner_token, &f.task_workspace, id(), "Minutes")
        .await
        .unwrap();
    let expected = f.approved(&task).await;
    assert_eq!(f.accepted_count().await, 0);
    assert!(f.inspect(&expected).await.unwrap().is_none());
    let accepted = f.accept(&expected).await.unwrap().unwrap();
    f.check(&accepted, &expected);
    assert!(matches!(
        f.accept(&expected).await,
        Err(AcceptError::AlreadyAccepted)
    ));
    let reopened = f.auth.base.reopen().await;
    let observed = reopened
        .read_session_task_acceptance(&f.auth.learner_token, &f.issue_workspace, &expected)
        .await
        .unwrap()
        .unwrap();
    f.check(&observed, &expected);
    assert_eq!(observed.accepted_at(), accepted.accepted_at());
    drop(reopened);
    assert_eq!(f.accepted_count().await, 1);
    assert_eq!(f.counts().await, (1, 1));
    assert_eq!(
        f.work
            .base
            .tasks
            .get(task.reference, task.owner)
            .await
            .unwrap(),
        Some(task)
    );
    assert_eq!(f.work.base.count_task("collaboration_task_outbox").await, 1);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_exact_content_and_pins() {
    let f = Fixture::ready().await;
    let mut pins = vec![f.artifact(b"Agenda").await, f.artifact(b"Minutes").await];
    pins.sort_by_key(|pin| std::cmp::Reverse(pin.artifact_id.as_uuid()));
    let work = f.create(pins.clone()).await;
    let request = f.approved(&work.task).await;
    f.auth
        .source
        .revise_session_artifact(
            &f.auth.learner_token,
            &f.artifact_workspace,
            &pins[0],
            id(),
            input_fixture::draft(b"Another head"),
        )
        .await
        .unwrap();
    let receipt = f.accept(&request).await.unwrap().unwrap();
    f.check(&receipt, &request);
    let opinion = f
        .auth
        .source
        .read_session_delegated_review(
            &f.auth.learner_token,
            &f.issue_workspace,
            request.delegation_id,
            rev(1),
        )
        .await
        .unwrap()
        .unwrap();
    assert_eq!(opinion.review().reference, request.review);
    assert!(opinion.acceptance_request().as_ref() == Some(&request));
    assert!(opinion.review().targets == pins);
    assert!(receipt.accepted_at() >= opinion.review().created_at);
    assert_eq!(f.count_artifact("collaboration_artifact_outbox").await, 3);
    f.unchanged(&work, 1).await;
    // The current Task and its event still agree. A different manifest under the same
    // revision and pins must not be attributed to the previously accepted snapshot.
    replace_manifest(&f, &request).await;
    assert!(matches!(
        f.inspect(&request).await,
        Err(AcceptError::Unavailable)
    ));
    assert!(matches!(
        f.accept(&request).await,
        Err(AcceptError::Unavailable)
    ));
    assert_eq!(f.accepted_count().await, 1);
    f.assert_pool_restored().await;
    f.cleanup().await;
}

async fn replace_manifest(f: &Fixture, request: &Request) {
    for table in ["collaboration_tasks", "collaboration_task_outbox"] {
        let affected = query(&format!(
            "UPDATE {table} SET manifest=replace(manifest,'future.language','other.language')
             WHERE task_id=$1 AND manifest LIKE '%future.language%'"
        ))
        .bind(request.task.task_id.as_uuid())
        .execute(&f.task_pool)
        .await
        .unwrap()
        .rows_affected();
        assert_eq!(affected, 1);
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_manifest_changes_before_decision() {
    let f = Fixture::ready().await;
    let task = f.create(vec![f.artifact(b"Agenda").await]).await;
    let request = f.approved(&task.task).await;
    let invitation = f.invite(&task.task).await;
    replace_manifest(&f, &request).await;
    let decision = f.accept(&request).await;
    let inspect = f
        .auth
        .source
        .read_session_delegated_review(
            &f.auth.learner_token,
            &f.issue_workspace,
            request.delegation_id,
            rev(1),
        )
        .await;
    let submit = f
        .auth
        .source
        .submit_session_delegated_review(
            &f.auth.target_token,
            &f.issue_workspace,
            invitation,
            rev(1),
            HumanReviewEdit::new(HumanReviewVerdict::Approved, "").unwrap(),
        )
        .await;
    let shared = f
        .auth
        .source
        .read_session_review_delegation(
            &f.auth.target_token,
            &f.issue_workspace,
            invitation,
            rev(1),
        )
        .await;
    let count = f.accepted_count().await;
    f.cleanup().await;
    assert!(matches!(decision, Err(AcceptError::Unavailable)));
    assert!(inspect.is_err() && submit.is_err() && shared.is_err());
    assert_eq!(count, 0);
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_exact_request_coordinates() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let original = f.approved(&task).await;
    let alternative = f.approved(&task).await;
    let mut variants = vec![original.clone(); 10];
    variants[0].delegation_id = id();
    variants[1].delegation_revision = rev(2);
    variants[2].task.task_id = id();
    variants[3].task_revision = rev(2);
    variants[4].policy.name = "sample.other".parse().unwrap();
    variants[5].policy.version = 2.try_into().unwrap();
    variants[6].review = alternative.review;
    variants[7].review.revision = rev(2);
    variants[8].review.workspace.workspace_id = id();
    variants[9].task.workspace.authority_id = id();
    for request in &variants {
        f.absent(request).await;
    }
    assert_eq!(f.accepted_count().await, 0);
    f.accept(&original).await.unwrap().unwrap();
    for request in &variants {
        assert!(f.inspect(request).await.unwrap().is_none());
    }
    assert!(f.inspect(&alternative).await.unwrap().is_none());
    assert!(matches!(
        f.accept(&alternative).await,
        Err(AcceptError::AlreadyAccepted)
    ));
    f.check(&f.inspect(&original).await.unwrap().unwrap(), &original);
    assert_eq!(f.accepted_count().await, 1);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_only_approved_and_invited() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let approved = f.approved(&task).await;
    let share = id();
    f.issue(share, f.intent(&task)).await.unwrap();
    let unanswered = f.invite(&task).await;
    for key in [share, unanswered] {
        f.absent(&Request {
            delegation_id: key,
            ..approved.clone()
        })
        .await;
    }
    for verdict in [
        HumanReviewVerdict::Commented,
        HumanReviewVerdict::ChangesRequested,
    ] {
        let other = f.request_for(&task, verdict).await;
        f.absent(&other).await;
    }
    assert_eq!(f.accepted_count().await, 0);
    f.check(&f.accept(&approved).await.unwrap().unwrap(), &approved);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_new_revision_preserves_history() {
    let f = Fixture::ready().await;
    let pins = vec![f.artifact(b"minutes").await];
    let task = f.create(pins.clone()).await;
    let first = f.approved(&task.task).await;
    f.accept(&first).await.unwrap().unwrap();
    let next = f
        .replace(
            &f.auth.learner_token,
            &task,
            content::manifest("Updated title", pins),
        )
        .await
        .unwrap();
    f.absent(&first).await;
    let second = f.approved(&next.task).await;
    assert!(f.inspect(&second).await.unwrap().is_none());
    f.check(&f.accept(&second).await.unwrap().unwrap(), &second);
    assert_eq!(f.accepted_count().await, 2);
    for request in [first, second] {
        let row = query(&format!(
            "SELECT delegation_id,review_id FROM {ACCEPTANCES}
            WHERE task_id=$1 AND task_revision=$2"
        ))
        .bind(request.task.task_id.as_uuid())
        .bind(u64::from(request.task_revision) as i64)
        .fetch_one(&f.ledger)
        .await
        .unwrap();
        assert_eq!(row.get::<Uuid, _>(0), request.delegation_id.as_uuid());
        assert_eq!(row.get::<Uuid, _>(1), request.review.review_id.as_uuid());
    }
    f.unchanged(&next, 2).await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_accept_cancelled_task() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await;
    let old = f.approved(&task.task).await;
    let cancelled = f
        .transition(&f.auth.learner_token, &task, TaskStatus::Cancelled)
        .await
        .unwrap();
    f.absent(&old).await;
    let current = f.approved(&cancelled.task).await;
    f.absent(&current).await;
    assert_eq!(f.accepted_count().await, 0);
    f.unchanged(&cancelled, 2).await;
    f.cleanup().await;
}

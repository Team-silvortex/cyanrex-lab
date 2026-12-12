use super::*;

fn assert_exact(
    f: &Fixture,
    opinion: &SessionDelegatedReview,
    key: ReviewDelegationId,
    task: &TaskSnapshot,
    verdict: HumanReviewVerdict,
    comment: &str,
) {
    assert_eq!(opinion.delegation_id(), key);
    assert_eq!(opinion.task(), task.reference);
    assert_eq!(opinion.task_revision(), task.revision);
    let review = opinion.review();
    assert_eq!(review.reference.workspace, scope());
    assert_eq!(review.reference.revision, rev(1));
    assert_eq!(review.reviewer, f.reviewer.principal());
    assert!(review.targets == task.input_refs);
    assert!(review.evidence.is_empty() && review.supersedes.is_none());
    assert!(
        review.judgment
            == ReviewJudgment::Human {
                policy: policy(),
                verdict,
                comment: comment.into()
            }
    );
    assert!(f.window.contains(review.created_at.unix_seconds() as u64));
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_manual_approval_is_not_acceptance() {
    let f = Fixture::install(false).await;
    let task = f
        .auth
        .source
        .create_session_manual_task(&f.auth.learner_token, &f.task_workspace, id(), "Meeting")
        .await
        .unwrap();
    let key = f.invite(&task).await;
    let shared = f
        .auth
        .source
        .read_session_review_delegation(&f.auth.target_token, &f.issue_workspace, key, rev(1))
        .await
        .unwrap()
        .unwrap();
    assert!(shared.task() == &task && shared.inputs().is_empty());
    assert!(f.opinion(key).await.unwrap().is_none());
    let result = f.submit(key).await.unwrap().unwrap();
    assert_exact(&f, &result, key, &task, HumanReviewVerdict::Approved, "");
    assert!(matches!(
        f.submit(key).await,
        Err(SessionDelegatedReviewError::AlreadySubmitted)
    ));
    // An owner read on a fresh Source connection sees exactly the committed opinion.
    let reopened = f.auth.base.reopen().await;
    let observed = reopened
        .read_session_delegated_review(&f.auth.learner_token, &f.issue_workspace, key, rev(1))
        .await
        .unwrap()
        .unwrap();
    assert!(observed.review() == result.review());
    drop(reopened);
    assert_eq!(f.totals().await, (1, 1));
    assert_eq!(f.counts().await, (1, 1));
    assert!(
        f.work
            .base
            .tasks
            .get(task.reference, task.owner)
            .await
            .unwrap()
            == Some(task)
    );
    assert_eq!(f.work.base.count_task("collaboration_task_outbox").await, 1);
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_historical_inputs_and_human_verdict() {
    let f = Fixture::ready().await;
    let mut pins = vec![f.artifact(b"Minutes").await, f.artifact(b"Budget").await];
    // Ensure the visible target order differs from the order used to acquire row locks.
    pins.sort_by_key(|pin| std::cmp::Reverse(pin.artifact_id.as_uuid()));
    let original = f.create(pins.clone()).await;
    let key = f.invite(&original.task).await;
    f.auth
        .source
        .revise_session_artifact(
            &f.auth.learner_token,
            &f.artifact_workspace,
            &pins[0],
            id(),
            input_fixture::draft(b"New head"),
        )
        .await
        .unwrap();
    let verdict = HumanReviewVerdict::ChangesRequested;
    let comment = "请补充下一步的安排。\nBudget\t확인";
    let result = f
        .submit_as(&f.auth.target_token, key, rev(1), verdict, comment)
        .await
        .unwrap()
        .unwrap();
    assert_exact(&f, &result, key, &original.task, verdict, comment);
    let observed = f.opinion(key).await.unwrap().unwrap();
    assert_exact(&f, &observed, key, &original.task, verdict, comment);
    assert!(observed.review() == result.review());
    assert_eq!(f.count_artifact("collaboration_artifact_outbox").await, 3);
    f.unchanged(&original, 1).await;
    f.assert_pool_restored().await;
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_read_only_and_foreign_access() {
    let f = Fixture::ready().await;
    let task = f.create(vec![]).await.task;
    let share = id();
    f.issue(share, f.intent(&task)).await.unwrap();
    let reviewer = &f.auth.target_token;
    assert!(f
        .auth
        .source
        .read_session_review_delegation(reviewer, &f.issue_workspace, share, rev(1))
        .await
        .unwrap()
        .is_some());
    assert!(f.submit(share).await.unwrap().is_none());
    assert!(f.opinion(share).await.unwrap().is_none());
    assert!(f.submit(id()).await.unwrap().is_none());
    assert!(f.opinion(id()).await.unwrap().is_none());
    let key = f.invite(&task).await;
    for (token, revision) in [
        (&f.auth.learner_token, rev(1)),
        (&f.auth.manager_token, rev(1)),
        (reviewer, rev(2)),
    ] {
        assert!(f
            .submit_as(token, key, revision, HumanReviewVerdict::Approved, "")
            .await
            .unwrap()
            .is_none());
    }
    assert_eq!(f.totals().await, (1, 0));
    let result = f
        .submit_as(
            reviewer,
            key,
            rev(1),
            HumanReviewVerdict::Commented,
            "Check schedule",
        )
        .await
        .unwrap()
        .unwrap();
    assert_exact(
        &f,
        &result,
        key,
        &task,
        HumanReviewVerdict::Commented,
        "Check schedule",
    );
    for token in [reviewer, &f.auth.manager_token] {
        assert!(f.opinion_as(token, key, rev(1)).await.unwrap().is_none());
    }
    assert!(f
        .opinion_as(&f.auth.learner_token, key, rev(2))
        .await
        .unwrap()
        .is_none());
    assert!(f.opinion(key).await.unwrap().is_some());
    assert!(f
        .work
        .get(reviewer, task.reference.task_id)
        .await
        .unwrap()
        .is_none());
    assert_eq!(f.totals().await, (1, 1));
    f.cleanup().await;
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_review_stale_or_revoked_opinions() {
    let f = Fixture::ready().await;
    let pin = f.artifact(b"Minutes").await;
    let task = f.create(vec![pin.clone()]).await;
    let open = f.invite(&task.task).await;
    let answered = f.invite(&task.task).await;
    let original = f.submit(answered).await.unwrap().unwrap();
    let next = f
        .replace(
            &f.auth.learner_token,
            &task,
            content::manifest("New title", vec![pin]),
        )
        .await
        .unwrap();
    assert!(f.submit(open).await.unwrap().is_none());
    assert!(f.opinion(answered).await.unwrap().is_none());
    let pending = f.invite(&next.task).await;
    let submitted = f.invite(&next.task).await;
    let current = f.submit(submitted).await.unwrap().unwrap();
    assert_exact(
        &f,
        &current,
        submitted,
        &next.task,
        HumanReviewVerdict::Approved,
        "",
    );
    assert_ne!(original.review().reference, current.review().reference);
    assert!(f.opinion(submitted).await.unwrap().is_some());
    f.revoke(pending).await;
    f.revoke(submitted).await;
    assert!(f.submit(pending).await.unwrap().is_none());
    assert!(f.opinion(submitted).await.unwrap().is_none());
    assert!(f
        .opinion_as(&f.auth.learner_token, submitted, rev(2))
        .await
        .unwrap()
        .is_none());
    assert_eq!(f.totals().await, (4, 2));
    assert_eq!(f.counts().await, (4, 6));
    f.unchanged(&next, 2).await;
    f.cleanup().await;
}

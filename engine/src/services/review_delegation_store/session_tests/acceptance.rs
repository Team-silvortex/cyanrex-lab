use super::*;

fn approved(scope: WorkspaceRef) -> (StoredReviewDelegation, TaskSnapshot, ReviewRecord) {
    let intent = make_intent(scope);
    let created_at = records::timestamp(100).unwrap();
    let task = TaskSnapshot {
        schema_version: CoreSchemaVersion,
        reference: intent.task(),
        owner: intent.owner().principal(),
        title: "Meeting agenda".into(),
        definition: None,
        input_refs: vec![],
        status: TaskStatus::Draft,
        revision: intent.task_revision(),
        created_at,
        updated_at: created_at,
    };
    let review = ReviewRecord {
        schema_version: CoreSchemaVersion,
        reference: ReviewRef {
            workspace: scope,
            review_id: Uuid::new_v4().try_into().unwrap(),
            revision: records::revision(1).unwrap(),
        },
        reviewer: intent.reviewer().principal(),
        targets: vec![],
        evidence: vec![],
        judgment: ReviewJudgment::Human {
            policy: intent.policy().clone(),
            verdict: HumanReviewVerdict::Approved,
            comment: "Looks ready".into(),
        },
        supersedes: None,
        created_at: records::timestamp(110).unwrap(),
    };
    let grant = StoredReviewDelegation {
        id: Uuid::new_v4().try_into().unwrap(),
        revision: records::revision(1).unwrap(),
        intent,
        issued_at: records::timestamp(105).unwrap(),
        revoked_at: None,
    };
    (grant, task, review)
}

#[tokio::test]
async fn acceptance_binds_the_full_work_and_opinion_in_the_original_installation() {
    let direct = trusted();
    let store = direct.clone().for_session([1; 64]).unwrap();
    let (grant, mut task, mut review) = approved(store.scope);
    assert!(matches!(
        direct.acceptance_basis(&grant, &task, None, &review),
        Err(UnsupportedSchema)
    ));
    let at = records::timestamp(110).unwrap();
    let bind = |store: &ReviewDelegationStore, task: &TaskSnapshot, review: &ReviewRecord| {
        store
            .acceptance_basis(&grant, task, None, review)
            .unwrap()
            .unwrap()
            .binding(at)
            .unwrap()
    };
    let original = bind(&store, &task, &review);
    let other = direct.for_session([2; 64]).unwrap();
    assert_ne!(bind(&other, &task, &review), original);
    task.title.push('!');
    assert_ne!(bind(&store, &task, &review), original);
    task.title.pop();
    if let ReviewJudgment::Human { comment, .. } = &mut review.judgment {
        comment.push('!');
    }
    assert_ne!(bind(&store, &task, &review), original);
    let basis = store
        .acceptance_basis(&grant, &task, None, &review)
        .unwrap()
        .unwrap();
    assert!(basis.binding(records::timestamp(109).unwrap()).is_err());
    assert!(basis.binding(records::timestamp(200).unwrap()).is_err());
    assert_ne!(
        basis.binding(at).unwrap(),
        basis.binding(records::timestamp(199).unwrap()).unwrap()
    );
}

#[tokio::test]
async fn acceptance_needs_a_current_independent_human_opinion_on_this_work() {
    let store = trusted().for_session([1; 64]).unwrap();
    let (mut grant, mut task, review) = approved(store.scope);
    let eligible = |grant: &StoredReviewDelegation, task: &TaskSnapshot, review: &ReviewRecord| {
        store
            .acceptance_basis(grant, task, None, review)
            .unwrap()
            .is_some()
    };
    assert!(eligible(&grant, &task, &review));
    let mut self_review = review.clone();
    self_review.reviewer = task.owner;
    assert!(!eligible(&grant, &task, &self_review));
    let mut edited = review.clone();
    edited.supersedes = Some(review.reference);
    assert!(!eligible(&grant, &task, &edited));
    let mut wrong = review.clone();
    wrong.reference.revision = records::revision(2).unwrap();
    assert!(!eligible(&grant, &task, &wrong));
    let mut nonapproval = review.clone();
    if let ReviewJudgment::Human { verdict, .. } = &mut nonapproval.judgment {
        *verdict = HumanReviewVerdict::Commented;
    }
    assert!(!eligible(&grant, &task, &nonapproval));
    let mut wrong_policy = review.clone();
    if let ReviewJudgment::Human { policy, .. } = &mut wrong_policy.judgment {
        policy.name = "other.policy".parse().unwrap();
    }
    assert!(!eligible(&grant, &task, &wrong_policy));
    task.status = TaskStatus::Cancelled;
    assert!(!eligible(&grant, &task, &review));
    task.status = TaskStatus::Draft;
    grant.revoked_at = Some(records::timestamp(122).unwrap());
    assert!(!eligible(&grant, &task, &review));
}

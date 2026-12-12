use super::*;

#[tokio::test]
async fn roster_requires_one_to_eight_distinct_local_reviewers_and_never_rebinds() {
    let direct = trusted();
    let first = make_intent(direct.scope);
    let (owner, a) = (first.owner(), first.reviewer());
    let b = make_intent(direct.scope).reviewer();
    let foreign = make_intent(trusted().scope).reviewer();
    assert!(direct.clone().for_reviewers(owner, &[a]).is_none());
    let original = direct.for_session([1; 64]).unwrap();
    let bind = |list: &[ReviewParticipantRef]| original.clone().for_reviewers(owner, list);
    assert!(bind(&[]).is_none());
    assert!(original.clone().for_reviewers(foreign, &[a]).is_none());
    for invalid in [
        foreign,
        owner,
        a,
        ReviewParticipantRef::new(owner.principal(), b.account_id()),
        ReviewParticipantRef::new(b.principal(), owner.account_id()),
        ReviewParticipantRef::new(a.principal(), b.account_id()),
        ReviewParticipantRef::new(b.principal(), a.account_id()),
    ] {
        assert!(bind(&[a, invalid]).is_none());
    }
    let reviewers: Vec<_> = (0..9)
        .map(|_| make_intent(original.scope).reviewer())
        .collect();
    assert!(bind(&reviewers[..8]).is_some());
    assert!(bind(&reviewers).is_none());
    let pair = original.clone().for_participants(owner, a).unwrap();
    assert!(pair.clone().for_reviewers(owner, &[a]).is_none());
    assert!(pair.for_reviewers(owner, &[a, b]).is_none());
    let bound = bind(&[a, b]).unwrap();
    assert!(bound.clone().for_reviewers(owner, &[a, b]).is_some());
    assert!(bound.clone().for_reviewers(owner, &[b, a]).is_none());
    assert!(bound.clone().for_reviewers(owner, &[a]).is_none());
    assert!(bound.clone().for_reviewers(reviewers[0], &[a, b]).is_none());
    assert!(bound.for_participants(owner, a).is_none());
}

#[tokio::test]
async fn roster_pins_every_intent_to_one_exact_owner_and_reviewer_incarnation() {
    let original = trusted().for_session([1; 64]).unwrap();
    let first = make_intent(original.scope);
    let other = make_intent(original.scope);
    let (owner, a, b) = (first.owner(), first.reviewer(), other.reviewer());
    let bound = original.clone().for_reviewers(owner, &[a, b]).unwrap();
    let mismatched = ReviewDelegationStoreError::ScopeMismatch;
    for (issuer, reviewer, expected) in [
        (owner, a, Ok(())),
        (owner, b, Ok(())),
        (other.owner(), b, Err(mismatched)),
        (owner, other.owner(), Err(mismatched)),
        (
            owner,
            ReviewParticipantRef::new(a.principal(), b.account_id()),
            Err(mismatched),
        ),
        (
            owner,
            ReviewParticipantRef::new(b.principal(), a.account_id()),
            Err(mismatched),
        ),
    ] {
        let intent = TaskReviewDelegationIntent::new(
            first.task(),
            first.task_revision(),
            issuer,
            reviewer,
            vec![],
            first.policy().clone(),
            first.validity(),
        )
        .unwrap();
        assert_eq!(original.check_intent(&intent), Ok(()));
        assert_eq!(bound.check_intent(&intent), expected);
    }
    let mut task = first.task();
    task.workspace.workspace_id = Uuid::new_v4().try_into().unwrap();
    let intent = TaskReviewDelegationIntent::new(
        task,
        first.task_revision(),
        owner,
        a,
        vec![],
        first.policy().clone(),
        first.validity(),
    )
    .unwrap();
    assert_eq!(bound.check_intent(&intent), Err(mismatched));
}

#[tokio::test]
async fn retained_roster_pages_require_exact_actor_and_only_owner_selects_a_peer() {
    use ReviewPageSide::{Inbox, Outbox};
    let store = trusted().for_session([1; 64]).unwrap();
    let first = make_intent(store.scope);
    let (owner, a, b) = (
        first.owner(),
        first.reviewer(),
        make_intent(store.scope).reviewer(),
    );
    let other = make_intent(store.scope).reviewer();
    let id = |person: ReviewParticipantRef| Some(person.principal().principal_id);
    for reviewers in [&[a][..], &[a, b][..]] {
        let mut bound = store.clone().for_reviewers(owner, reviewers).unwrap();
        assert!(bound.reviewers_for(owner).is_none());
        assert!(bound.page_peer(Inbox, a, None).is_none());
        assert!(bound.page_peer(Outbox, owner, id(a)).is_none());
        pin(&mut bound);
        assert_eq!(bound.reviewers_for(owner), Some(reviewers));
        assert!(bound.page_peer(Outbox, owner, None).is_none());
        assert!(bound.page_peer(Outbox, owner, id(other)).is_none());
        assert!(bound.page_peer(Inbox, owner, None).is_none());
        for &reviewer in reviewers {
            assert_eq!(bound.page_peer(Inbox, reviewer, None), Some(owner));
            assert_eq!(bound.page_peer(Outbox, owner, id(reviewer)), Some(reviewer));
            assert!(bound.page_peer(Inbox, reviewer, id(a)).is_none());
            assert!(bound.page_peer(Outbox, reviewer, id(a)).is_none());
            assert!(bound.reviewers_for(reviewer).is_none());
        }
        for unmatched in [
            other,
            ReviewParticipantRef::new(owner.principal(), other.account_id()),
            ReviewParticipantRef::new(a.principal(), b.account_id()),
        ] {
            assert!(bound.reviewers_for(unmatched).is_none());
            assert!(bound.page_peer(Inbox, unmatched, None).is_none());
            assert!(bound.page_peer(Outbox, unmatched, id(a)).is_none());
        }
        bound.session_binding = None;
        assert!(bound.reviewers_for(owner).is_none());
        assert!(bound.page_peer(Inbox, a, None).is_none());
    }
}

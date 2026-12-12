use super::*;
use crate::sqlx_compat::PgPoolOptions;
use ReviewDelegationStoreError::{InvalidInput, InvalidRecord, UnsupportedSchema};

fn origins(system: u64) -> ReviewDelegationSqlOrigins {
    ReviewDelegationSqlOrigins::new(
        ReviewSqlDatabaseOrigin::new(system, 40, 50).unwrap(),
        ReviewTaskSqlOrigin::new("tasks", 60, 70, 2, [80, 81, 82], [90; 3]).unwrap(),
        None,
    )
    .unwrap()
}

fn trusted() -> ReviewDelegationStore {
    let pool = PgPoolOptions::new()
        .connect_lazy("postgres://synthetic@127.0.0.1/unused")
        .unwrap();
    ReviewDelegationStore::new_with_sql_origins(
        pool,
        WorkspaceRef {
            authority_id: Uuid::new_v4().try_into().unwrap(),
            workspace_id: Uuid::new_v4().try_into().unwrap(),
        },
        Uuid::new_v4(),
        "review_ledger",
        8,
        origins(37),
    )
    .unwrap()
}

fn make_intent(scope: WorkspaceRef) -> TaskReviewDelegationIntent {
    let participant = || {
        ReviewParticipantRef::new(
            PrincipalRef {
                authority_id: scope.authority_id,
                principal_id: Uuid::new_v4().try_into().unwrap(),
            },
            Uuid::new_v4().try_into().unwrap(),
        )
    };
    TaskReviewDelegationIntent::new(
        TaskRef {
            workspace: scope,
            task_id: Uuid::new_v4().try_into().unwrap(),
        },
        1.try_into().unwrap(),
        participant(),
        participant(),
        vec![],
        VersionedName {
            name: "test.review".parse().unwrap(),
            version: 1.try_into().unwrap(),
        },
        ReviewDelegationValidity::new(100, 200).unwrap(),
    )
    .unwrap()
}

#[tokio::test]
async fn participant_binding_only_narrows_a_session_ledger_and_preserves_the_original() {
    let raw = trusted();
    let first = make_intent(raw.scope);
    let second = make_intent(raw.scope);
    let (owner, reviewer) = (first.owner(), first.reviewer());
    let bystander = second.reviewer();
    let foreign = make_intent(trusted().scope).reviewer();
    let rebound = ReviewParticipantRef::new(reviewer.principal(), bystander.account_id());
    let changed = ReviewParticipantRef::new(bystander.principal(), reviewer.account_id());
    assert!(raw.clone().for_participants(owner, reviewer).is_none());
    let original = raw.for_session([1; 64]).unwrap();
    for (left, right) in [
        (owner, owner),
        (reviewer, rebound),
        (reviewer, changed),
        (foreign, reviewer),
        (owner, foreign),
    ] {
        assert!(original.clone().for_participants(left, right).is_none());
    }
    let pair = original.clone().for_participants(owner, reviewer).unwrap();
    assert!(pair.clone().for_participants(owner, reviewer).is_some());
    assert_eq!(pair.check_intent(&first), Ok(()));
    assert_eq!(original.check_intent(&second), Ok(()));
    for (left, right) in [
        (reviewer, owner),
        (owner, rebound),
        (owner, changed),
        (bystander, reviewer),
    ] {
        assert!(pair.clone().for_participants(left, right).is_none());
        let other = TaskReviewDelegationIntent::new(
            first.task(),
            first.task_revision(),
            left,
            right,
            vec![],
            first.policy().clone(),
            first.validity(),
        )
        .unwrap();
        assert_eq!(original.check_intent(&other), Ok(()));
        assert_eq!(
            pair.check_intent(&other),
            Err(ReviewDelegationStoreError::ScopeMismatch)
        );
    }
}

#[tokio::test]
async fn inbox_needs_the_retained_pair_and_the_exact_reviewer_account() {
    check_page_actor(ReviewPageSide::Inbox);
}

#[tokio::test]
async fn outbox_needs_the_retained_pair_and_the_exact_owner_account() {
    check_page_actor(ReviewPageSide::Outbox);
}

fn check_page_actor(side: ReviewPageSide) {
    let store = trusted().for_session([1; 64]).unwrap();
    let intent = make_intent(store.scope);
    let (owner, reviewer) = (intent.owner(), intent.reviewer());
    let (actor, peer) = match side {
        ReviewPageSide::Inbox => (reviewer, owner),
        ReviewPageSide::Outbox => (owner, reviewer),
    };
    assert!(store.page_peer(side, actor, None).is_none());
    let mut pair = store.for_participants(owner, reviewer).unwrap();
    assert!(pair.page_peer(side, actor, None).is_none());
    pin(&mut pair);
    assert_eq!(pair.page_peer(side, actor, None), Some(peer));
    assert!(pair.page_peer(side, peer, None).is_none());
    assert!(pair
        .page_peer(side, actor, Some(reviewer.principal().principal_id))
        .is_none());
    assert!(pair.reviewers_for(owner).is_none());
    let other = make_intent(pair.scope).reviewer();
    for unmatched in [
        other,
        ReviewParticipantRef::new(actor.principal(), other.account_id()),
        ReviewParticipantRef::new(other.principal(), actor.account_id()),
    ] {
        assert!(pair.page_peer(side, unmatched, None).is_none());
    }
}

fn pin(store: &mut ReviewDelegationStore) {
    let pins = ReviewLedgerPins {
        namespace_oid: 1,
        namespace_owner: 2,
        relation_oids: [10, 11, 12, 13, 14],
        relation_owners: [2; 5],
    };
    store
        .retain_ledger("review_ledger", store.installation_id, 8, pins)
        .unwrap();
}

#[tokio::test]
async fn reviewer_selector_requires_session_installation_and_exact_local_authority() {
    use records::ReadSelector;
    let v2 = trusted();
    let v1 = ReviewDelegationStore::new(
        v2.pool.clone(),
        v2.scope,
        v2.installation_id,
        &v2.namespace,
        8,
    )
    .unwrap();
    let v3 = v2.clone().for_session([1; 64]).unwrap();
    let reviewer = make_intent(v3.scope).reviewer();
    let selector = ReadSelector::Reviewer(reviewer, records::revision(1).unwrap());
    assert_eq!(selector.validate(&v1), Err(UnsupportedSchema));
    assert_eq!(selector.validate(&v2), Err(UnsupportedSchema));
    assert_eq!(selector.validate(&v3), Ok(()));
    let foreign = ReviewParticipantRef::new(
        PrincipalRef {
            authority_id: Uuid::new_v4().try_into().unwrap(),
            ..reviewer.principal()
        },
        reviewer.account_id(),
    );
    assert_eq!(
        ReadSelector::Reviewer(foreign, records::revision(1).unwrap()).validate(&v3),
        Err(ReviewDelegationStoreError::ScopeMismatch)
    );
}

#[tokio::test]
async fn reviewer_selector_checks_incarnation_expected_revision_and_revocation_separately_from_owner(
) {
    use records::ReadSelector;
    let intent = make_intent(trusted().scope);
    let owner = intent.owner();
    let reviewer = intent.reviewer();
    let issued = records::revision(1).unwrap();
    let revoked = records::revision(2).unwrap();
    let selector = ReadSelector::Reviewer(reviewer, issued);
    assert!(selector.matches(owner, reviewer, issued, None));
    assert!(!selector.matches(
        owner,
        reviewer,
        issued,
        Some(records::timestamp(101).unwrap())
    ));
    assert!(!selector.matches(owner, reviewer, revoked, None));
    assert!(!ReadSelector::Reviewer(reviewer, revoked).matches(owner, reviewer, issued, None));
    assert!(!ReadSelector::Reviewer(reviewer, revoked).matches(owner, reviewer, revoked, None));
    for foreign in [
        owner,
        ReviewParticipantRef::new(owner.principal(), reviewer.account_id()),
        ReviewParticipantRef::new(reviewer.principal(), owner.account_id()),
    ] {
        assert!(!ReadSelector::Reviewer(foreign, issued).matches(owner, reviewer, issued, None));
    }
    let revoked_at = Some(records::timestamp(101).unwrap());
    assert!(ReadSelector::Owner(owner).matches(owner, reviewer, revoked, revoked_at));
    assert!(!ReadSelector::Owner(reviewer).matches(owner, reviewer, issued, None));
}

#[tokio::test]
async fn session_configuration_requires_sql_origins_and_rejects_direct_commands_before_io() {
    let v2 = trusted();
    let v1 = ReviewDelegationStore::new(
        v2.pool.clone(),
        v2.scope,
        v2.installation_id,
        &v2.namespace,
        8,
    )
    .unwrap();
    assert!(matches!(v1.for_session([1; 64]), Err(UnsupportedSchema)));
    let store = v2.for_session([1; 64]).unwrap();
    assert!(matches!(
        store.clone().for_session([2; 64]),
        Err(UnsupportedSchema)
    ));
    store.pool.close().await;
    let id = Uuid::new_v4().try_into().unwrap();
    let intent = make_intent(store.scope);
    let owner = intent.owner();
    assert_eq!(
        store.install_empty_namespace().await,
        Err(UnsupportedSchema)
    );
    assert_eq!(store.issue(id, intent).await, Err(UnsupportedSchema));
    assert_eq!(store.get(id, owner).await, Err(UnsupportedSchema));
    assert_eq!(
        store.revoke(id, owner, 1.try_into().unwrap()).await,
        Err(UnsupportedSchema)
    );
}

#[tokio::test]
async fn session_and_direct_records_never_decode_each_other_or_adopt_another_installation() {
    let direct = trusted();
    let store = direct.clone().for_session([1; 64]).unwrap();
    let intent = make_intent(store.scope);
    let id = Uuid::new_v4().try_into().unwrap();
    let at = records::timestamp(100).unwrap();
    let legacy = direct.encode_intent(id, &intent, at).unwrap();
    let raw = store.encode_intent(id, &intent, at).unwrap();
    assert_eq!(legacy, records::canonical(&intent).unwrap());
    assert_eq!(direct.payload_limit(), 32768);
    assert_eq!(store.payload_limit(), 32801);
    assert_eq!(raw[0], 0);
    assert_eq!(raw[33..], legacy);
    assert_eq!(
        store.decode_intent(id, Some(raw.clone()), at).unwrap(),
        intent
    );
    assert_eq!(
        store.decode_intent(id, Some(legacy), at),
        Err(InvalidRecord)
    );
    assert_eq!(
        direct.decode_intent(id, Some(raw.clone()), at),
        Err(InvalidRecord)
    );
    let other = Uuid::new_v4().try_into().unwrap();
    assert_eq!(
        store.decode_intent(other, Some(raw.clone()), at),
        Err(InvalidRecord)
    );
    assert_eq!(
        store.decode_intent(id, Some(raw.clone()), records::timestamp(101).unwrap()),
        Err(InvalidRecord)
    );
    let reject = |other: ReviewDelegationStore| {
        assert_eq!(
            other.decode_intent(id, Some(raw.clone()), at),
            Err(InvalidRecord)
        );
    };
    for index in [0, 32, 63] {
        let mut binding = [1; 64];
        binding[index] ^= 1;
        reject(direct.clone().for_session(binding).unwrap());
    }
    let mut other = store.clone();
    other.installation_id = Uuid::new_v4();
    reject(other);
    let mut other = store.clone();
    other.sql_origins = Some(origins(38));
    reject(other);
    let mut other = store.clone();
    other.namespace = "second_ledger".into();
    reject(other);
    let mut other = store.clone();
    other.max_delegations += 1;
    reject(other);
    let mut other = store.clone();
    other.scope.workspace_id = Uuid::new_v4().try_into().unwrap();
    reject(other);
    let mut corrupt = raw.clone();
    corrupt[1] ^= 1;
    let mut replaced = raw[..33].to_vec();
    let replacement = make_intent(store.scope);
    replaced.extend_from_slice(&records::canonical(&replacement).unwrap());
    for bytes in [
        None,
        Some(vec![]),
        Some(raw[..10].to_vec()),
        Some(corrupt),
        Some(replaced),
    ] {
        assert_eq!(store.decode_intent(id, bytes, at), Err(InvalidRecord));
    }
}

#[tokio::test]
async fn only_session_ledger_requires_issue_time_inside_half_open_window_even_on_decode() {
    let direct = trusted();
    let store = direct.clone().for_session([1; 64]).unwrap();
    let intent = make_intent(store.scope);
    let id = Uuid::new_v4().try_into().unwrap();
    let raw = store
        .encode_intent(id, &intent, records::timestamp(100).unwrap())
        .unwrap();
    for second in [99, 100, 199, 200] {
        let at = records::timestamp(second).unwrap();
        let legacy = direct.encode_intent(id, &intent, at).unwrap();
        assert_eq!(direct.decode_intent(id, Some(legacy), at).unwrap(), intent);
        let encoded = store.encode_intent(id, &intent, at);
        if (100..200).contains(&second) {
            assert_eq!(
                store.decode_intent(id, Some(encoded.unwrap()), at).unwrap(),
                intent
            );
        } else {
            assert_eq!(encoded, Err(InvalidInput));
            assert_eq!(
                store.decode_intent(id, Some(raw.clone()), at),
                Err(InvalidRecord)
            );
        }
    }
}

#[tokio::test]
async fn invitations_and_opinions_are_bound_to_one_original_session_grant() {
    let legacy = trusted();
    let store = legacy.clone().for_session([1; 64]).unwrap();
    let mut record = StoredReviewDelegation {
        id: Uuid::new_v4().try_into().unwrap(),
        revision: records::revision(1).unwrap(),
        intent: make_intent(store.scope),
        issued_at: records::timestamp(105).unwrap(),
        revoked_at: None,
    };
    let mut opinion = opinion::Opinion {
        id: Uuid::new_v4().try_into().unwrap(),
        recorded_at: records::timestamp(106).unwrap(),
        verdict: HumanReviewVerdict::ChangesRequested,
        comment: "Add minutes".into(),
    };
    let snapshot = [4; 32];
    assert_eq!(
        legacy.review_binding(&record, &snapshot, None),
        Err(UnsupportedSchema)
    );
    let invited = store.review_binding(&record, &snapshot, None).unwrap();
    let submitted = store
        .review_binding(&record, &snapshot, Some(&opinion))
        .unwrap();
    assert_ne!(submitted, invited);
    opinion.verdict = HumanReviewVerdict::Commented;
    assert_ne!(
        store
            .review_binding(&record, &snapshot, Some(&opinion))
            .unwrap(),
        submitted
    );
    opinion.verdict = HumanReviewVerdict::ChangesRequested;
    opinion.comment.push('!');
    assert_ne!(
        store
            .review_binding(&record, &snapshot, Some(&opinion))
            .unwrap(),
        submitted
    );
    opinion.comment.pop();
    opinion.recorded_at = records::timestamp(104).unwrap();
    assert_eq!(
        store.review_binding(&record, &snapshot, Some(&opinion)),
        Err(InvalidRecord)
    );
    opinion.recorded_at = records::timestamp(200).unwrap();
    assert_eq!(
        store.review_binding(&record, &snapshot, Some(&opinion)),
        Err(InvalidRecord)
    );
    opinion.recorded_at = records::timestamp(105).unwrap();
    assert_ne!(
        store
            .review_binding(&record, &snapshot, Some(&opinion))
            .unwrap(),
        submitted
    );
    opinion.recorded_at = records::timestamp(106).unwrap();
    opinion.id = Uuid::new_v4().try_into().unwrap();
    assert_ne!(
        store
            .review_binding(&record, &snapshot, Some(&opinion))
            .unwrap(),
        submitted
    );
    record.id = Uuid::new_v4().try_into().unwrap();
    assert_ne!(
        store.review_binding(&record, &snapshot, None).unwrap(),
        invited
    );
}

mod acceptance;
mod events;
mod roster;

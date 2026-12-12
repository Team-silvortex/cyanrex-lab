use super::*;
use records::{Change, Selected};

fn issuance(store: &ReviewDelegationStore) -> Selected {
    let intent = make_intent(store.scope);
    let issued_at = records::timestamp(106).unwrap();
    let revision = records::revision(1).unwrap();
    Selected {
        record: StoredReviewDelegation {
            id: Uuid::new_v4().try_into().unwrap(),
            intent: intent.clone(),
            revision,
            issued_at,
            revoked_at: None,
        },
        changes: vec![Change {
            revision,
            actor: intent.owner(),
            recorded_at: issued_at,
            intent,
        }],
    }
}

#[tokio::test]
async fn only_bound_ledgers_project_installation_specific_events() {
    let raw = trusted();
    let issued = issuance(&raw);
    assert!(raw.appended_event(&issued).unwrap().is_none());
    assert_eq!(raw.check_event_ids(&[]), Err(UnsupportedSchema));
    let store = raw.for_session([1; 64]).unwrap();
    let id = |store: &ReviewDelegationStore, selected: &Selected| {
        store.appended_event(selected).unwrap().unwrap().id()
    };
    let original = id(&store, &issued);
    assert!(original == id(&store.clone(), &issued.clone()));
    let mut changed = store.clone();
    changed.installation_id = Uuid::new_v4();
    assert!(id(&changed, &issued) != original);
    for byte in [0, 32] {
        let mut changed = store.clone();
        changed.session_binding.as_mut().unwrap()[byte] ^= 1;
        assert!(id(&changed, &issued) != original);
    }
    let mut alternate = issued.clone();
    alternate.record.id = Uuid::new_v4().try_into().unwrap();
    assert!(id(&store, &alternate) != original);
    alternate.changes[0].actor = issued.record.intent.reviewer();
    assert!(matches!(
        store.appended_event(&alternate),
        Err(InvalidRecord)
    ));

    let intent = issued.record.intent;
    let mut narrow = store
        .for_participants(intent.owner(), intent.reviewer())
        .unwrap();
    assert_eq!(narrow.check_event_ids(&[]), Err(UnsupportedSchema));
    pin(&mut narrow);
    assert!(narrow.check_event_ids(&[]).unwrap().is_empty());
}

#[tokio::test]
async fn acknowledgements_are_exact_and_bounded_by_the_original_quota() {
    let mut store = trusted().for_session([1; 64]).unwrap();
    store.max_delegations = MAX_REVIEW_DELEGATIONS;
    let mut ids: Vec<_> = (0..2 * MAX_REVIEW_DELEGATIONS)
        .map(|i| {
            let mut id = [0; 32];
            id[..4].copy_from_slice(&i.to_be_bytes());
            id
        })
        .collect();
    assert_eq!(store.check_event_ids(&ids).unwrap().len(), 512);
    ids.push([0xff; 32]);
    assert_eq!(store.check_event_ids(&ids), Err(InvalidInput));
    assert_eq!(store.check_event_ids(&[[1; 32]; 2]), Err(InvalidInput));
}

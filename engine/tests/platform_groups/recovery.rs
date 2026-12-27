use super::fixture::*;

#[test]
fn one_challenge_covers_one_operation_and_one_instance() {
    let (mut room, db) = trio();
    let payload = json!({"kind":"open","group":id(1)}).to_string();
    let a = signed(&mut room, 2, &payload);
    room.apply(a.clone()).unwrap();
    assert_eq!(room.apply(a), Err(Error::Proof));
    let mut b = signed(&mut room, 2, &payload);
    b.payload = json!({"kind":"home"}).to_string();
    assert_eq!(room.apply(b), Err(Error::Proof));
    let mut c = signed(&mut room, 2, &payload);
    c.actor = key(1).parse().unwrap();
    assert_eq!(room.apply(c), Err(Error::Proof));
    let d = signed(&mut room, 2, &payload);
    let mut next = Room::open(config(), db).unwrap();
    assert_eq!(next.apply(d), Err(Error::Proof));
    assert_eq!(
        raw(
            &mut next,
            2,
            json!({"kind":"open","group":id(1),"actor":key(1)})
        ),
        Err(Error::Invalid)
    );
}

#[test]
fn uncertain_commit_freezes_live_state_and_recovers_only_actors_original_receipt() {
    let (_, db) = trio();
    let mut room = Room::open(config(), Memory(db.0.clone(), true)).unwrap();
    let op = change(6, 1, 1, 3, json!({"type":"remove","target":id(5)}));
    let digest = hash(&op.to_string());
    let old = signed(
        &mut room,
        3,
        &json!({"kind":"open","group":id(1)}).to_string(),
    );
    assert_eq!(raw(&mut room, 1, op.clone()), Err(Error::Unknown));
    assert_eq!(room.apply(old), Err(Error::Unavailable));
    let mut room = Room::open(config(), db).unwrap();
    assert_eq!(view(&mut room, 3, 1), Err(Error::Denied));
    let receipt = json!({"kind":"receipt","operation":id(6),"digest":digest});
    assert_eq!(
        raw(&mut room, 3, receipt.clone()).unwrap()["result"],
        "unknown"
    );
    assert_eq!(raw(&mut room, 1, receipt).unwrap()["result"], "committed");
    assert_eq!(
        raw(
            &mut room,
            1,
            json!({"kind":"receipt","operation":id(6),"digest":hash("other")})
        )
        .unwrap()["result"],
        "unknown"
    );
    assert!(raw(&mut room, 1, op).is_err());
}

#[test]
fn startup_rejects_empty_corrupt_or_unrelated_state_without_initializing() {
    let db = Memory::default();
    assert!(Room::open(config(), db.clone()).is_err());
    Room::initialize(config(), db.clone()).unwrap();
    assert!(Room::initialize(config(), db.clone()).is_err());
    let mut room = Room::open(config(), db.clone()).unwrap();
    create(&mut room, 1);
    let other = Config {
        founder: key(2).parse().unwrap(),
        ..config()
    };
    assert!(Room::open(other, db.clone()).is_err());
    db.0.lock().unwrap().as_mut().unwrap().pop();
    assert!(Room::open(config(), db).is_err());
}

use super::fixture::*;

fn query(room: &mut Room, who: u8, v: &Value, after: Option<u128>) -> Reply {
    raw(
        room,
        who,
        json!({"kind":"sync","group":v["group"],"term":v["me"],"version":v["version"],"after":after.map(id)}),
    )
}

#[test]
fn only_visible_new_posts_follow_a_matching_membership_and_view() {
    let (mut room, db) = fresh();
    create(&mut room, 1);
    edit(&mut room, 1, 2, 1, 1, 1, post("private before joining")).unwrap();
    invite(&mut room, 2, 3, 1, 1).unwrap();
    join(&mut room, 2, 3, 4, 1).unwrap();
    let screen = view(&mut room, 2, 1).unwrap();
    assert_eq!(screen["version"].as_str().map(str::len), Some(64));
    let before = room_ledger(&db);
    assert_eq!(
        query(&mut room, 2, &screen, None).unwrap()["messages"],
        json!([])
    );
    assert_eq!(query(&mut room, 2, &screen, Some(2)), Err(Error::Stale));
    assert_eq!(query(&mut room, 2, &screen, Some(444)), Err(Error::Stale));
    assert_eq!(query(&mut room, 1, &screen, None), Err(Error::Denied));
    assert_eq!(room_ledger(&db), before);
    edit(&mut room, 1, 5, 1, 1, 2, post("first")).unwrap();
    edit(&mut room, 1, 6, 1, 1, 2, post("second")).unwrap();
    let delta = query(&mut room, 2, &screen, None).unwrap();
    assert_eq!(delta["messages"].as_array().unwrap().len(), 2);
    assert!(!delta.to_string().contains("private before"));
    assert!(delta.get("members").is_none());
    let mut room = Room::open(config(), db).unwrap();
    let delta = query(&mut room, 2, &screen, Some(5)).unwrap();
    assert_eq!(delta["after"], id(5));
    assert_eq!(delta["term"], id(4));
    assert_eq!(delta["version"], screen["version"]);
    assert_eq!(delta["messages"].as_array().unwrap().len(), 1);
    assert_eq!(delta["messages"][0]["text"], "second");
    assert_eq!(
        query(&mut room, 2, &screen, Some(6)).unwrap()["messages"],
        json!([])
    );
}

fn room_ledger(db: &Memory) -> String {
    hash(std::str::from_utf8(db.0.lock().unwrap().as_ref().unwrap()).unwrap())
}

#[test]
fn sync_rechecks_authority_and_never_discloses_other_members_pending_invites_or_trials() {
    let (mut room, _) = trio();
    let owner = view(&mut room, 1, 1).unwrap();
    let other = view(&mut room, 2, 1).unwrap();
    invite(&mut room, 4, 6, 1, 3).unwrap();
    let change = query(&mut room, 1, &owner, None).unwrap();
    assert_eq!(change["changed"], true);
    assert!(change.get("messages").is_none());
    let stable = query(&mut room, 2, &other, None).unwrap();
    assert_eq!(stable["changed"], false);
    assert!(!stable.to_string().contains(&key(4)));
    edit(
        &mut room,
        1,
        7,
        1,
        1,
        3,
        json!({"type":"delegate","target":id(5)}),
    )
    .unwrap();
    assert_eq!(query(&mut room, 2, &other, None).unwrap()["changed"], false);
    edit(
        &mut room,
        1,
        8,
        1,
        1,
        3,
        json!({"type":"deliver","copy":minutes()}),
    )
    .unwrap();
    let delta = query(&mut room, 2, &other, None).unwrap();
    assert_eq!(delta["changed"], true);
    assert!(!delta.to_string().contains("hello"));
    let before = view(&mut room, 2, 1).unwrap();
    edit(
        &mut room,
        1,
        9,
        1,
        1,
        3,
        json!({"type":"remove","target":id(4)}),
    )
    .unwrap();
    assert_eq!(query(&mut room, 2, &before, None), Err(Error::Denied));
    invite(&mut room, 2, 10, 1, 4).unwrap();
    join(&mut room, 2, 10, 11, 1).unwrap();
    assert_eq!(query(&mut room, 2, &before, None), Err(Error::Denied));
    let mut wrong = view(&mut room, 2, 1).unwrap();
    wrong["version"] = json!("x");
    assert_eq!(query(&mut room, 2, &wrong, None), Err(Error::Invalid));
}

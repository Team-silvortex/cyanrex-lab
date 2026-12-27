//! The ordinary limits must leave a way to hand off responsibility or reduce access.
use super::fixture::*;

fn edition(revision: u128) -> Value {
    let raw = format!(
        r#"{{"format":"cyanrex.text-handoff","version":1,"revision":{revision},"filename":"minutes.md","language":"markdown","text":"saved"}}"#
    );
    let mut copy: Value = serde_json::from_str(&raw).unwrap();
    copy["checksum"] = json!(hash(&raw));
    copy
}

#[test]
fn a_full_archive_can_still_be_verified_and_transferred_after_restart() {
    let (mut room, db) = trio();
    let mut archives = Vec::new();
    let mut verified = Vec::new();
    for revision in 1..=32 {
        let op = 10 + revision;
        let copy = edition(revision);
        edit(
            &mut room,
            1,
            op,
            1,
            1,
            3,
            json!({"type":"deliver","copy":copy}),
        )
        .unwrap();
        archives.push(id(op));
        verified.push(json!({"archive":id(op),"checksum":copy["checksum"]}));
    }
    assert_eq!(
        edit(
            &mut room,
            1,
            43,
            1,
            1,
            3,
            json!({"type":"deliver","copy":edition(33)})
        ),
        Err(Error::Full)
    );
    edit(
        &mut room,
        1,
        44,
        1,
        1,
        3,
        json!({"type":"offer","target":id(4),"archives":archives}),
    )
    .unwrap();
    let accept = json!({"type":"accept","offer":id(44),"verified":verified});
    for revision in 1..=32 {
        let archive = 10 + revision;
        let result = read(&mut room, 2, 4, archive).unwrap();
        let proof = json!({"type":"attest","offer":id(44),"archive":id(archive),
            "checksum":result["copy"]["checksum"],"trial":result["trial"]});
        edit(&mut room, 2, 100 + revision, 1, 4, 3, proof).unwrap();
        if revision == 31 {
            assert_eq!(
                edit(&mut room, 2, 200, 1, 4, 3, accept.clone()),
                Err(Error::Stale)
            );
        }
    }
    let mut next = Room::open(config(), db.clone()).unwrap();
    edit(&mut next, 2, 201, 1, 4, 3, accept).unwrap();
    let mut next = Room::open(config(), db).unwrap();
    let owner = view(&mut next, 2, 1).unwrap();
    assert_eq!(owner["owner"], id(4));
    assert_eq!(owner["handover"]["checks"].as_array().unwrap().len(), 32);
    assert_eq!(owner["archives"].as_array().unwrap().len(), 32);
    assert_eq!(view(&mut next, 1, 1), Err(Error::Denied));
}

#[test]
fn invitations_share_the_member_limit_and_free_a_slot_only_after_they_end() {
    let (mut room, db) = fresh();
    create(&mut room, 1);
    for person in 2..=32 {
        invite(&mut room, person, person.into(), 1, 1).unwrap();
    }
    assert_eq!(invite(&mut room, 33, 33, 1, 1), Err(Error::Full));
    join(&mut room, 2, 2, 34, 1).unwrap();
    assert_eq!(invite(&mut room, 33, 35, 1, 2), Err(Error::Full));
    edit(
        &mut room,
        3,
        36,
        1,
        0,
        0,
        json!({"type":"decline","invitation":id(3)}),
    )
    .unwrap();
    invite(&mut room, 33, 37, 1, 2).unwrap();
    let mut room = Room::open(config(), db).unwrap();
    assert_eq!(join(&mut room, 3, 3, 38, 1), Err(Error::Denied));
    join(&mut room, 33, 37, 39, 1).unwrap();
    let owner = view(&mut room, 1, 1).unwrap();
    assert_eq!(owner["members"].as_array().unwrap().len(), 3);
    assert_eq!(owner["invitations"].as_array().unwrap().len(), 29);
    assert_eq!(invite(&mut room, 34, 40, 1, 3), Err(Error::Full));
}

#[test]
fn reaching_the_group_limit_does_not_lock_existing_groups() {
    let (mut room, db) = fresh();
    for n in 1..=16 {
        create(&mut room, n);
    }
    assert_eq!(
        edit(
            &mut room,
            1,
            17,
            17,
            0,
            0,
            json!({"type":"create","name":"Extra","alias":"Lin"})
        ),
        Err(Error::Full)
    );
    let mut room = Room::open(config(), db).unwrap();
    assert_eq!(home(&mut room, 1)["groups"].as_array().unwrap().len(), 16);
    assert_eq!(home(&mut room, 2)["groups"], json!([]));
    invite(&mut room, 2, 18, 16, 1).unwrap();
    join(&mut room, 2, 18, 19, 16).unwrap();
    edit(&mut room, 2, 20, 16, 19, 2, post("Visible only here")).unwrap();
    assert_eq!(view(&mut room, 1, 15).unwrap()["messages"], json!([]));
    assert_eq!(view(&mut room, 2, 15), Err(Error::Denied));
    assert_eq!(
        view(&mut room, 1, 16).unwrap()["messages"][0]["text"],
        "Visible only here"
    );
}

#[test]
fn full_byte_budget_preserves_real_removals_and_departures_after_restart() {
    const BODY: usize = 256 * 1024;
    const ORDINARY: usize = 16 * 1024 * 1024;
    let (mut room, db) = trio();
    let size = || db.0.lock().unwrap().as_ref().unwrap().len();
    // Each backslash occupies four bytes in the journal, after both the inner
    // request and its signed envelope have been serialized. Use equally sized
    // revision numbers to measure the exact remaining space on this build.
    let deliver = |room: &mut Room, revision, length| {
        let text = serde_json::to_string(&"\\".repeat(length)).unwrap();
        let raw = format!(
            r#"{{"format":"cyanrex.text-handoff","version":1,"revision":{revision},"filename":"minutes.md","language":"markdown","text":{text}}}"#
        );
        let mut copy: Value = serde_json::from_str(&raw).unwrap();
        copy["checksum"] = json!(hash(&raw));
        edit(
            room,
            1,
            revision,
            1,
            1,
            3,
            json!({"type":"deliver","copy":copy}),
        )
    };
    assert_eq!(deliver(&mut room, 99, BODY + 1), Err(Error::Invalid));
    let start = size();
    deliver(&mut room, 10, BODY).unwrap();
    let overhead = size() - start - BODY * 4;
    for revision in 11..25 {
        deliver(&mut room, revision, BODY).unwrap();
    }
    let remaining = (ORDINARY - size() - overhead) / 4;
    deliver(&mut room, 25, remaining).unwrap();
    let before = size();
    assert!(before <= ORDINARY && ORDINARY - before < 4);
    assert_eq!(edit(&mut room, 3, 26, 1, 5, 3, post("x")), Err(Error::Full));
    assert_eq!(size(), before);
    edit(
        &mut room,
        1,
        27,
        1,
        1,
        3,
        json!({"type":"remove","target":id(5)}),
    )
    .unwrap();
    assert!(size() > ORDINARY);
    edit(&mut room, 2, 28, 1, 4, 4, json!({"type":"leave"})).unwrap();
    drop(room);
    let mut next = Room::open(config(), db).unwrap();
    assert_eq!(view(&mut next, 2, 1), Err(Error::Denied));
    assert_eq!(view(&mut next, 3, 1), Err(Error::Denied));
    let state = view(&mut next, 1, 1).unwrap();
    assert_eq!(state["archives"].as_array().unwrap().len(), 16);
    assert_eq!(state["messages"], json!([]));
    assert_eq!(state["members"].as_array().unwrap().len(), 1);
}

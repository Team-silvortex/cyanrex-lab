use super::fixture::*;

#[test]
fn exact_version_handover_requires_a_named_offer_and_confirmed_copies() {
    let (mut room, db) = fresh();
    create(&mut room, 1);
    edit(
        &mut room,
        1,
        2,
        1,
        1,
        1,
        json!({"type":"deliver","copy":minutes()}),
    )
    .unwrap();
    edit(&mut room, 1, 3, 1, 1, 1, post("older private discussion")).unwrap();
    invite(&mut room, 2, 4, 1, 1).unwrap();
    join(&mut room, 2, 4, 5, 1).unwrap();
    invite(&mut room, 3, 6, 1, 2).unwrap();
    join(&mut room, 3, 6, 7, 1).unwrap();
    assert_eq!(read(&mut room, 2, 5, 2), Err(Error::Denied));
    assert_eq!(view(&mut room, 2, 1).unwrap()["archives"], json!([]));
    edit(
        &mut room,
        1,
        8,
        1,
        1,
        3,
        json!({"type":"delegate","target":id(5)}),
    )
    .unwrap();
    invite(&mut room, 4, 9, 1, 3).unwrap();
    assert_eq!(
        edit(
            &mut room,
            1,
            10,
            1,
            1,
            3,
            json!({"type":"offer","target":id(5),"archives":[]})
        ),
        Err(Error::Stale)
    );
    edit(
        &mut room,
        1,
        11,
        1,
        1,
        3,
        json!({"type":"offer","target":id(5),"archives":[id(2)]}),
    )
    .unwrap();
    assert_eq!(read(&mut room, 3, 7, 2), Err(Error::Denied));
    let read_reply = read(&mut room, 2, 5, 2).unwrap();
    let copy = read_reply["copy"].clone();
    assert_eq!(copy, minutes());
    let visible = view(&mut room, 2, 1).unwrap();
    assert_eq!(visible["archives"][0]["archive"], id(2));
    assert!(!visible.to_string().contains("older private discussion"));
    assert!(!visible.to_string().contains("hello"));
    assert!(!visible
        .to_string()
        .contains(copy["checksum"].as_str().unwrap()));
    let accept = json!({"type":"accept","offer":id(11),"verified":[{"archive":id(2),"checksum":copy["checksum"]}]});
    assert_eq!(
        edit(&mut room, 3, 12, 1, 7, 3, accept.clone()),
        Err(Error::Denied)
    );
    assert_eq!(
        edit(
            &mut room,
            2,
            13,
            1,
            5,
            3,
            json!({"type":"accept","offer":id(11),"verified":[]})
        ),
        Err(Error::Stale)
    );
    assert_eq!(
        edit(
            &mut room,
            2,
            14,
            1,
            5,
            3,
            json!({"type":"deliver","copy":minutes()})
        ),
        Err(Error::Stale)
    );
    // Knowing the exact bytes, or even reading them, is not a signed acknowledgement.
    assert_eq!(
        edit(&mut room, 2, 15, 1, 5, 3, accept.clone()),
        Err(Error::Stale)
    );
    let attest = |token: Value| {
        json!({"type":"attest","offer":id(11),"archive":id(2),
        "checksum":copy["checksum"],"trial":token})
    };
    assert_eq!(
        edit(&mut room, 2, 18, 1, 5, 3, attest(json!(id(100)))),
        Err(Error::Stale)
    );
    let trial = read_reply["trial"].clone();
    assert!(trial.is_string());
    // A test read belongs to one offer and host lifetime. Neither an unrelated member
    // nor a fresh process can exercise an unacknowledged read.
    assert!(edit(&mut room, 3, 19, 1, 7, 3, attest(trial.clone())).is_err());
    let mut room = Room::open(config(), db.clone()).unwrap();
    assert_eq!(
        edit(&mut room, 2, 20, 1, 5, 3, attest(trial)),
        Err(Error::Stale)
    );
    let trial = read(&mut room, 2, 5, 2).unwrap()["trial"].clone();
    let mut wrong = attest(trial.clone());
    wrong["checksum"] = json!(hash("unrelated bytes"));
    assert!(edit(&mut room, 2, 21, 1, 5, 3, wrong).is_err());
    let trial = read(&mut room, 2, 5, 2).unwrap()["trial"].clone();
    edit(&mut room, 2, 22, 1, 5, 3, attest(trial.clone())).unwrap();
    assert!(edit(&mut room, 2, 23, 1, 5, 3, attest(trial)).is_err());
    let mut room = Room::open(config(), db.clone()).unwrap();
    let record = &view(&mut room, 1, 1).unwrap()["offer"]["checks"][0];
    assert_eq!(record["operation"], id(22));
    assert_eq!(record["archive"], id(2));
    assert!(record["at"].as_u64().is_some());
    assert!(view(&mut room, 3, 1).unwrap()["offer"].is_null());
    edit(&mut room, 2, 15, 1, 5, 3, accept).unwrap();
    let mut room = Room::open(config(), db).unwrap();
    assert_eq!(read(&mut room, 1, 1, 2), Err(Error::Denied));
    assert_eq!(view(&mut room, 1, 1), Err(Error::Denied));
    assert_eq!(home(&mut room, 4)["invitations"], json!([]));
    let v = view(&mut room, 2, 1).unwrap();
    assert_eq!(v["owner"], id(5));
    assert!(v["offer"].is_null());
    let transfer = &v["handover"];
    assert_eq!(transfer["previous"]["actor"], key(1));
    assert_eq!(transfer["accepted_by"], id(5));
    assert_eq!(transfer["operation"], id(15));
    assert_eq!(transfer["offer"], id(11));
    assert_eq!(transfer["checks"][0], *record);
    assert!(transfer["at"].as_u64().is_some());
    assert!(view(&mut room, 3, 1).unwrap()["handover"].is_null());
    assert_eq!(v["mandates"], json!([]));
    assert_eq!(v["messages"], json!([]));
    assert_eq!(read(&mut room, 2, 5, 2).unwrap()["copy"], minutes());
    assert_eq!(
        edit(
            &mut room,
            1,
            16,
            1,
            1,
            4,
            json!({"type":"invite","recipient":key(5)})
        ),
        Err(Error::Denied)
    );
    edit(
        &mut room,
        2,
        17,
        1,
        5,
        4,
        json!({"type":"invite","recipient":key(5)}),
    )
    .unwrap();
}

#[test]
fn offered_access_ends_on_cancel_or_membership_change() {
    let (mut room, _) = fresh();
    create(&mut room, 1);
    edit(
        &mut room,
        1,
        2,
        1,
        1,
        1,
        json!({"type":"deliver","copy":minutes()}),
    )
    .unwrap();
    invite(&mut room, 2, 3, 1, 1).unwrap();
    join(&mut room, 2, 3, 4, 1).unwrap();
    let offer = json!({"type":"offer","target":id(4),"archives":[id(2)]});
    edit(&mut room, 1, 5, 1, 1, 2, offer.clone()).unwrap();
    let old_trial = read(&mut room, 2, 4, 2).unwrap()["trial"].clone();
    edit(
        &mut room,
        1,
        6,
        1,
        1,
        2,
        json!({"type":"cancel_offer","offer":id(5)}),
    )
    .unwrap();
    assert_eq!(read(&mut room, 2, 4, 2), Err(Error::Denied));
    edit(&mut room, 1, 7, 1, 1, 2, offer).unwrap();
    let attest = json!({"type":"attest","offer":id(7),"trial":old_trial,"archive":id(2),"checksum":minutes()["checksum"]});
    assert_eq!(edit(&mut room, 2, 9, 1, 4, 2, attest), Err(Error::Stale));
    edit(&mut room, 2, 8, 1, 4, 2, json!({"type":"leave"})).unwrap();
    assert_eq!(read(&mut room, 2, 4, 2), Err(Error::Denied));
    assert!(view(&mut room, 1, 1).unwrap()["offer"].is_null());
}

#[test]
fn delivery_never_accepts_relabelled_or_extra_fields() {
    let (mut room, _) = trio();
    for (k, v) in [
        ("revision", json!(4)),
        ("text", json!("changed")),
        ("url", json!("private")),
        ("filename", json!("../")),
    ] {
        let mut copy = minutes();
        copy[k] = v;
        assert_eq!(
            edit(
                &mut room,
                2,
                6,
                1,
                4,
                3,
                json!({"type":"deliver","copy":copy})
            ),
            Err(Error::Invalid)
        );
    }
    assert_eq!(view(&mut room, 1, 1).unwrap()["archives"], json!([]));
}

#[test]
fn every_copy_must_match_one_named_read_even_if_the_candidate_already_had_access() {
    let (mut room, db) = trio();
    let raw = r#"{"format":"cyanrex.text-handoff","version":1,"revision":4,"filename":"纪要.md","language":"markdown","text":"final"}"#;
    let mut fourth: Value = serde_json::from_str(raw).unwrap();
    fourth["checksum"] = json!(hash(raw));
    for (op, copy) in [(6, minutes()), (7, fourth.clone())] {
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
    }
    assert!(read(&mut room, 2, 4, 6).unwrap()["trial"].is_null());
    edit(
        &mut room,
        1,
        8,
        1,
        1,
        3,
        json!({"type":"offer","target":id(4),"archives":[id(6),id(7)]}),
    )
    .unwrap();
    assert!(read(&mut room, 3, 5, 7).unwrap()["trial"].is_null());
    let verified = json!([{"archive":id(6),"checksum":minutes()["checksum"]},{"archive":id(7),"checksum":fourth["checksum"]}]);
    let accept = json!({"type":"accept","offer":id(8),"verified":verified});
    let attest = |index: usize, token: Value| {
        json!({"type":"attest","offer":id(8),"archive":verified[index]["archive"],
        "checksum":verified[index]["checksum"],"trial":token})
    };
    let other = read(&mut room, 2, 4, 6).unwrap()["trial"].clone();
    let token = read(&mut room, 2, 4, 7).unwrap()["trial"].clone();
    assert_eq!(
        edit(&mut room, 2, 9, 1, 4, 3, attest(1, other.clone())),
        Err(Error::Stale)
    );
    edit(&mut room, 2, 10, 1, 4, 3, attest(1, token)).unwrap();
    assert!(read(&mut room, 2, 4, 7).unwrap()["trial"].is_null());
    assert_eq!(
        edit(&mut room, 2, 11, 1, 4, 3, accept.clone()),
        Err(Error::Stale)
    );
    let latest = read(&mut room, 2, 4, 6).unwrap()["trial"].clone();
    assert_eq!(
        edit(&mut room, 2, 12, 1, 4, 3, attest(0, other)),
        Err(Error::Stale)
    );
    edit(&mut room, 2, 13, 1, 4, 3, attest(0, latest)).unwrap();
    let mut room = Room::open(config(), db).unwrap();
    let mut reordered = accept.clone();
    reordered["verified"].as_array_mut().unwrap().reverse();
    assert_eq!(
        edit(&mut room, 2, 14, 1, 4, 3, reordered),
        Err(Error::Stale)
    );
    edit(&mut room, 2, 15, 1, 4, 3, accept).unwrap();
    assert_eq!(view(&mut room, 2, 1).unwrap()["owner"], id(4));
    assert_eq!(read(&mut room, 1, 1, 7), Err(Error::Denied));
}

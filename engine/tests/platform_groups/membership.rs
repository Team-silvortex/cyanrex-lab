use super::fixture::*;

#[test]
fn invitations_never_read_or_admit_by_display_name() {
    let (mut room, _) = fresh();
    assert_eq!(
        edit(
            &mut room,
            2,
            1,
            1,
            0,
            0,
            json!({"type":"create","name":"A","alias":"Lin"})
        ),
        Err(Error::Denied)
    );
    create(&mut room, 1);
    edit(&mut room, 1, 2, 1, 1, 1, post("before joining")).unwrap();
    invite(&mut room, 2, 3, 1, 1).unwrap();
    assert_eq!(view(&mut room, 2, 1), Err(Error::Denied));
    assert_eq!(join(&mut room, 3, 3, 4, 1), Err(Error::Denied));
    assert_eq!(home(&mut room, 3)["invitations"], json!([]));
    let inbox = home(&mut room, 2);
    assert_eq!(inbox["invitations"][0]["invitation"], id(3));
    assert!(!inbox.to_string().contains("before joining"));
    edit(
        &mut room,
        2,
        4,
        1,
        0,
        0,
        json!({"type":"decline","invitation":id(3)}),
    )
    .unwrap();
    assert_eq!(join(&mut room, 2, 3, 5, 1), Err(Error::Denied));
    invite(&mut room, 2, 6, 1, 1).unwrap();
    edit(
        &mut room,
        1,
        7,
        1,
        1,
        1,
        json!({"type":"cancel_invite","invitation":id(6)}),
    )
    .unwrap();
    assert_eq!(join(&mut room, 2, 6, 8, 1), Err(Error::Denied));
    invite(&mut room, 2, 9, 1, 1).unwrap();
    join(&mut room, 2, 9, 10, 1).unwrap();
    let visible = view(&mut room, 2, 1).unwrap();
    assert_eq!(visible["messages"], json!([]));
    assert_eq!(visible["me"], id(10));
    assert_eq!(visible["owner"], id(1));
    assert_eq!(
        edit(&mut room, 1, 11, 1, 1, 1, post("stale audience")),
        Err(Error::Stale)
    );
}

#[test]
fn loss_exit_reentry_and_independent_second_group_survive_restart() {
    let (mut room, db) = trio();
    create(&mut room, 20);
    invite(&mut room, 3, 21, 20, 1).unwrap();
    join(&mut room, 3, 21, 22, 20).unwrap();
    edit(&mut room, 3, 6, 1, 5, 3, post("old attribution")).unwrap();
    let stale = signed(
        &mut room,
        3,
        &change(7, 1, 5, 3, post("too late")).to_string(),
    );
    assert_eq!(
        edit(&mut room, 1, 8, 1, 1, 3, json!({"type":"leave"})),
        Err(Error::Denied)
    );
    assert_eq!(
        edit(
            &mut room,
            2,
            9,
            1,
            4,
            3,
            json!({"type":"remove","target":id(5)})
        ),
        Err(Error::Denied)
    );
    edit(
        &mut room,
        1,
        10,
        1,
        1,
        3,
        json!({"type":"remove","target":id(5)}),
    )
    .unwrap();
    assert_eq!(room.apply(stale), Err(Error::Denied));
    assert_eq!(view(&mut room, 3, 1), Err(Error::Denied));
    assert_eq!(view(&mut room, 4, 1), Err(Error::Denied));
    assert_eq!(
        view(&mut room, 2, 1).unwrap()["messages"][0]["sender"]["actor"],
        key(3)
    );
    edit(&mut room, 2, 11, 1, 4, 4, post("during absence")).unwrap();
    let mut room = Room::open(config(), db).unwrap();
    assert_eq!(home(&mut room, 3)["groups"].as_array().unwrap().len(), 1);
    edit(&mut room, 3, 23, 20, 22, 2, post("independent")).unwrap();
    assert_eq!(join(&mut room, 3, 3, 12, 1), Err(Error::Denied));
    invite(&mut room, 3, 13, 1, 4).unwrap();
    join(&mut room, 3, 13, 14, 1).unwrap();
    assert_eq!(view(&mut room, 3, 1).unwrap()["messages"], json!([]));
    assert_eq!(
        edit(&mut room, 3, 15, 1, 5, 5, post("stale term")),
        Err(Error::Denied)
    );
    assert!(edit(
        &mut room,
        1,
        16,
        1,
        1,
        5,
        json!({"type":"remove","target":id(5)})
    )
    .is_err());
    edit(&mut room, 3, 17, 1, 14, 5, json!({"type":"leave"})).unwrap();
    assert_eq!(view(&mut room, 3, 1), Err(Error::Denied));
    assert_eq!(
        view(&mut room, 3, 20).unwrap()["messages"][0]["text"],
        "independent"
    );
}

#[test]
fn personal_delegation_never_elevates_membership_or_survives_a_new_term() {
    let (mut room, _) = trio();
    let delegate = json!({"type":"delegate","target":id(4)});
    edit(&mut room, 1, 6, 1, 1, 3, delegate.clone()).unwrap();
    let on_behalf = json!({"type":"post","text":"I am now owner","mandate":id(6)});
    assert_eq!(
        edit(&mut room, 3, 7, 1, 5, 3, on_behalf.clone()),
        Err(Error::Denied)
    );
    edit(&mut room, 2, 8, 1, 4, 3, on_behalf.clone()).unwrap();
    let v = view(&mut room, 3, 1).unwrap();
    assert_eq!(v["owner"], id(1));
    assert_eq!(v["messages"][0]["sender"]["actor"], key(2));
    assert_eq!(v["messages"][0]["on_behalf"]["actor"], key(1));
    assert_eq!(
        edit(
            &mut room,
            2,
            9,
            1,
            4,
            3,
            json!({"type":"invite","recipient":key(4)})
        ),
        Err(Error::Denied)
    );
    edit(
        &mut room,
        1,
        10,
        1,
        1,
        3,
        json!({"type":"withdraw","mandate":id(6)}),
    )
    .unwrap();
    assert_eq!(
        edit(&mut room, 2, 11, 1, 4, 3, on_behalf),
        Err(Error::Denied)
    );
    edit(&mut room, 2, 12, 1, 4, 3, post("myself")).unwrap();
    edit(&mut room, 1, 13, 1, 1, 3, delegate).unwrap();
    edit(&mut room, 2, 14, 1, 4, 3, json!({"type":"leave"})).unwrap();
    invite(&mut room, 2, 15, 1, 4).unwrap();
    join(&mut room, 2, 15, 16, 1).unwrap();
    assert_eq!(
        edit(
            &mut room,
            2,
            17,
            1,
            16,
            5,
            json!({"type":"post","text":"stale","mandate":id(13)})
        ),
        Err(Error::Denied)
    );
}

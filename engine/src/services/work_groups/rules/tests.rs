//! No sleeps or system clock changes. Run the very same transition functions at
//! the last valid second and the exclusive end of an invitation / handover.
use super::*;
use data_encoding::HEXLOWER;
use ring::signature::{Ed25519KeyPair, KeyPair};
use serde_json::json;
use uuid::Uuid;

fn actor(n: u8) -> WorkKey {
    let p = Ed25519KeyPair::from_seed_unchecked(&[n; 32]).unwrap();
    HEXLOWER.encode(p.public_key().as_ref()).parse().unwrap()
}
fn id(n: u128) -> EventId {
    Uuid::from_u128(n).try_into().unwrap()
}
fn ctx(who: u8, n: u128, term: u128, audience: u32, now: u64) -> Context {
    Context {
        actor: actor(who),
        operation: id(n),
        group: Uuid::from_u128(1).try_into().unwrap(),
        term: (term > 0).then(|| id(term)),
        audience,
        now,
    }
}
fn apply(book: &mut Book, c: Context, action: Action) -> Result<()> {
    let room = book.prepare(actor(1), c, action)?;
    book.groups.insert(c.group, room);
    Ok(())
}
fn invited() -> Book {
    let mut book = Book::default();
    apply(
        &mut book,
        ctx(1, 1, 0, 0, 9),
        Action::Create {
            name: "Studio".into(),
            alias: "Lin".into(),
        },
    )
    .unwrap();
    apply(
        &mut book,
        ctx(1, 2, 1, 1, 10),
        Action::Invite {
            recipient: actor(2),
        },
    )
    .unwrap();
    book
}
fn join() -> Action {
    Action::Join {
        invitation: id(2),
        alias: "Zhou".into(),
    }
}

#[test]
fn expired_invitation_disappears_and_cannot_be_used_after_a_fresh_invitation() {
    let mut book = invited();
    let end = 10 + INTERVAL;
    let group = ctx(1, 1, 0, 0, 9).group;
    let host = &book.groups[&group];
    assert_eq!(
        book.home(actor(2), actor(1), end - 1).unwrap()["invitations"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert_eq!(
        book.home(actor(2), actor(1), end).unwrap()["invitations"],
        json!([])
    );
    assert_eq!(host.open(actor(1), end).unwrap()["invitations"], json!([]));
    assert_ne!(
        host.open(actor(1), end).unwrap()["version"],
        host.open(actor(1), end - 1).unwrap()["version"]
    );
    assert_eq!(
        apply(&mut book, ctx(2, 3, 0, 0, end), join()),
        Err(Error::Denied)
    );
    apply(
        &mut book,
        ctx(1, 4, 1, 1, end),
        Action::Invite {
            recipient: actor(2),
        },
    )
    .unwrap();
    assert_eq!(
        apply(&mut book, ctx(2, 5, 0, 0, end), join()),
        Err(Error::Denied)
    );
    apply(
        &mut book,
        ctx(2, 6, 0, 0, end),
        Action::Join {
            invitation: id(4),
            alias: "Zhou".into(),
        },
    )
    .unwrap();
}

#[test]
fn temporary_archive_access_expires_even_with_a_signed_check_and_frozen_snapshot() {
    let mut book = invited();
    let mut copy = TextCopy {
        format: "cyanrex.text-handoff".into(),
        version: 1,
        revision: 1,
        filename: "Notes".into(),
        language: "plaintext".into(),
        text: "Earlier".into(),
        checksum: String::new(),
    };
    copy.checksum=super::super::digest(br#"{"format":"cyanrex.text-handoff","version":1,"revision":1,"filename":"Notes","language":"plaintext","text":"Earlier"}"#);
    let checksum = copy.checksum.clone();
    apply(&mut book, ctx(1, 3, 1, 1, 11), Action::Deliver { copy }).unwrap();
    apply(&mut book, ctx(2, 4, 0, 0, 12), join()).unwrap();
    let offer = ctx(1, 5, 1, 2, 13);
    apply(
        &mut book,
        offer,
        Action::Offer {
            target: id(4),
            archives: vec![id(3)],
        },
    )
    .unwrap();
    let end = 13 + INTERVAL;
    let room = &book.groups[&offer.group];
    assert_eq!(room.trial_for(id(4), id(3), end - 1), Some(id(5)));
    assert_eq!(room.trial_for(id(4), id(3), end), None);
    assert!(room.read(actor(2), id(4), id(3), end - 1).is_ok());
    apply(
        &mut book,
        ctx(2, 6, 4, 2, end - 1),
        Action::Attest {
            offer: id(5),
            archive: id(3),
            trial: id(8),
            checksum: checksum.clone(),
        },
    )
    .unwrap();
    let room = &book.groups[&offer.group];
    let snapshot = room.open(actor(2), end - 1).unwrap();
    assert_eq!(room.read(actor(2), id(4), id(3), end), Err(Error::Denied));
    assert_eq!(room.open(actor(2), end).unwrap()["archives"], json!([]));
    assert_eq!(room.open(actor(1), end).unwrap()["delivery_paused"], false);
    assert_eq!(
        room.sync(
            actor(2),
            id(4),
            snapshot["version"].as_str().unwrap(),
            None,
            end
        )
        .unwrap()["changed"],
        true
    );
    let verified = vec![crate::models::collaboration::group::Verified {
        archive: id(3),
        checksum,
    }];
    assert_eq!(
        apply(
            &mut book,
            ctx(2, 7, 4, 2, end),
            Action::Accept {
                offer: id(5),
                verified
            }
        ),
        Err(Error::Denied)
    );
    apply(
        &mut book,
        ctx(1, 8, 1, 2, end),
        Action::Offer {
            target: id(4),
            archives: vec![id(3)],
        },
    )
    .unwrap();
    let room = &book.groups[&offer.group];
    assert_eq!(
        room.open(actor(2), end).unwrap()["offer"]["checks"],
        json!([])
    );
}

#[test]
fn full_discussion_cannot_block_a_member_leaving_or_being_removed() {
    let mut book = invited();
    apply(&mut book, ctx(2, 3, 0, 0, 11), join()).unwrap();
    let c = ctx(1, 4, 1, 2, 12);
    let room = book.groups.get_mut(&c.group).unwrap();
    let post = || Action::Post {
        text: "one".into(),
        mandate: None,
    };
    for n in 4..516 {
        room.change(
            Context {
                operation: id(n),
                ..c
            },
            post(),
        )
        .unwrap();
    }
    assert_eq!(room.change(ctx(2, 516, 3, 2, 13), post()), Err(Error::Full));
    let mut other = room.clone();
    other
        .change(ctx(2, 517, 3, 2, 14), Action::Leave {})
        .unwrap();
    room.change(ctx(1, 518, 1, 2, 14), Action::Remove { target: id(3) })
        .unwrap();
    for next in [room, &other] {
        assert_eq!(next.open(actor(2), 15), Err(Error::Denied));
        assert_eq!(next.messages.len(), 512);
    }
}

use super::*;
use crate::models::collaboration::group::Action;
use uuid::Uuid;
const KEY: &str = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const TEXT: &str = "Minutes · 纪要 📝";

fn contact() -> Contact {
    serde_json::from_value(json!({
        "group":fresh(),"owner":KEY,"peer_authority":fresh(),"peer_group":fresh(),"peer_owner":KEY,
        "label":"Minutes","directory":"/test-only","local_node":"ab".repeat(32),
        "peer_node":"cd".repeat(32),"protocol":3,"revision":1,
        "endpoint":{"role":"connect","local_ip":"127.0.0.1","peer_ip":"127.0.0.1",
            "port":19000,"ca":"/test-only/roots.pem"}
    }))
    .unwrap()
}
fn rooms() -> (Contact, Group, Flow, EventId) {
    let c = contact();
    let mut book = rules::Book::default();
    let owner = c.owner;
    let term: EventId = c.group.as_uuid().try_into().unwrap();
    let ctx = rules::Context {
        actor: owner,
        operation: term,
        group: c.group,
        term: None,
        audience: 0,
        now: 2,
    };
    let room = book
        .prepare(
            owner,
            ctx,
            Action::Create {
                name: "Minutes".into(),
                alias: "Lin".into(),
            },
        )
        .unwrap();
    book.groups.insert(c.group, room);
    let message = fresh();
    let room = book
        .prepare(
            owner,
            rules::Context {
                term: Some(term),
                operation: message,
                audience: 1,
                ..ctx
            },
            Action::Post {
                text: TEXT.to_owned(),
                mandate: None,
            },
        )
        .unwrap();
    let mut flow = Flow::new(Phase::Starting);
    flow.ready(Scope {
        term: fresh(),
        size: 2,
        audience: 3,
    })
    .unwrap();
    (c, room, flow, message)
}

#[test]
fn no_body_until_sender_confirms_and_receiver_rechecks_live_consent() {
    let (a, local, mut from, message) = rooms();
    let (b, remote, mut to, _) = rooms();
    let offer = from
        .local(
            &local,
            Step::Offer {
                message,
                version: from.version,
            },
        )
        .unwrap();
    for v in [TEXT, KEY, "/test-only", "127.0.0.1"] {
        assert!(!serde_json::to_string(&offer).unwrap().contains(v));
    }
    to.receive(&remote, &b, offer).unwrap();
    let allow = to
        .local(
            &remote,
            Step::Allow {
                version: to.version,
            },
        )
        .unwrap();
    from.receive(&local, &a, allow).unwrap();
    let before = from.version;
    let check = from.local(&local, Step::Send { version: before }).unwrap();
    assert_ne!(before, from.version);
    assert!(!serde_json::to_string(&check).unwrap().contains(TEXT));
    assert!(to.body.is_none());
    let decline = to
        .local(
            &remote,
            Step::Decline {
                version: to.version,
            },
        )
        .unwrap();
    assert!(to.receive(&remote, &b, check).is_err());
    from.receive(&local, &a, decline).unwrap();
    assert!(from
        .local(
            &local,
            Step::Send {
                version: from.version
            }
        )
        .is_err());
    assert!(to.body.is_none());
}

#[test]
fn only_the_approved_source_and_exact_bytes_can_be_published() {
    let (a, local, mut from, message) = rooms();
    let (b, remote, mut to, _) = rooms();
    let offer = from
        .local(
            &local,
            Step::Offer {
                message,
                version: from.version,
            },
        )
        .unwrap();
    let note = from.note.clone().unwrap();
    to.receive(&remote, &b, offer).unwrap();
    let stray = || Frame::Text {
        round: note.round,
        text: TEXT.to_owned(),
    };
    assert!(to.receive(&remote, &b, stray()).is_err());
    assert!(to.authorize(&b, b.source(message), TEXT).is_err());
    assert!(from
        .receive(&local, &a, Frame::Allow { round: fresh() })
        .is_err());
    let allow = to
        .local(
            &remote,
            Step::Allow {
                version: to.version,
            },
        )
        .unwrap();
    from.receive(&local, &a, allow).unwrap();
    let check = from
        .local(
            &local,
            Step::Send {
                version: from.version,
            },
        )
        .unwrap();
    assert!(to.receive(&remote, &b, stray()).is_err());
    let permit = to.receive(&remote, &b, check).unwrap().unwrap();
    let body = from.receive(&local, &a, permit).unwrap().unwrap();
    assert!(to
        .receive(
            &remote,
            &b,
            Frame::Text {
                round: fresh(),
                text: TEXT.to_owned()
            }
        )
        .is_err());
    assert!(to
        .receive(
            &remote,
            &b,
            Frame::Text {
                round: note.round,
                text: "Changed".to_owned()
            }
        )
        .is_err());
    to.receive(&remote, &b, body).unwrap();
    assert_eq!(to.body.as_deref(), Some(TEXT));
    assert!(to.authorize(&b, b.source(fresh()), TEXT).is_err());
    assert!(to.authorize(&b, a.source(message), TEXT).is_err());
    assert!(to.authorize(&b, b.source(message), "Modified").is_err());
    let proof = to.authorize(&b, b.source(message), TEXT).unwrap();
    let op = fresh();
    let receipt = to.published(proof, op);
    assert!(to.body.is_none());
    assert!(to.authorize(&b, b.source(message), TEXT).is_err());
    let mut other = note.clone();
    other.round = fresh();
    assert!(from
        .receive(
            &local,
            &a,
            Frame::Receipt {
                note: other,
                operation: Some(op)
            }
        )
        .is_err());
    assert!(from
        .receive(
            &local,
            &a,
            Frame::Receipt {
                note,
                operation: None
            }
        )
        .is_err());
    from.receive(&local, &a, receipt).unwrap();
    assert_eq!(from.operation, Some(op));
    assert!(from.phase == Phase::Confirmed);
}

#[test]
fn mirrored_roles_bind_the_tuple_not_the_label() {
    let a = contact();
    let local: AuthorityId = Uuid::new_v4().try_into().unwrap();
    let mut b = contact();
    b.peer_authority = local;
    b.peer_group = a.group;
    b.group = a.peer_group;
    b.label = "Other label".into();
    b.endpoint = Endpoint::Listen {
        local_ip: "127.0.0.1".parse().unwrap(),
        peer_ip: "127.0.0.1".parse().unwrap(),
        port: 17000,
        interface: None,
        key: "/one".into(),
        cert: "/two".into(),
    };
    let binding = a.binding(local).unwrap();
    assert_eq!(binding, b.binding(a.peer_authority).unwrap());
    b.peer_group = Uuid::new_v4().try_into().unwrap();
    assert_ne!(binding, b.binding(a.peer_authority).unwrap());
}

#[tokio::test]
async fn wire_only_accepts_one_bounded_canonical_document_frame() {
    let note = Notice::new(fresh(), TEXT);
    let mut wire_bytes = vec![];
    wire::write(&mut wire_bytes, Frame::Offer { note: note.clone() })
        .await
        .unwrap();
    let mut input = &wire_bytes[..];
    assert!(matches!(wire::read(&mut input).await,Ok(Frame::Offer{note:n}) if n==note));
    assert!(input.is_empty());
    for bytes in [
        vec![],
        vec![0, 0, 0, 0],
        vec![255, 255, 255, 255],
        wire_bytes[..wire_bytes.len() - 1].to_vec(),
        [
            ((wire_bytes.len() - 3) as u32).to_be_bytes().as_slice(),
            b" ",
            &wire_bytes[4..],
        ]
        .concat(),
    ] {
        assert!(wire::read(&mut &bytes[..]).await.is_err());
    }
    let mut bad = json!({"type":"offer","note":note,"text":TEXT});
    assert!(serde_json::from_value::<Frame>(bad.clone()).is_err());
    bad = json!({"type":"offer","note":note});
    bad["note"]["author"] = json!(KEY);
    assert!(serde_json::from_value::<Frame>(bad).is_err());
}

#[test]
fn a_fresh_foreground_read_cannot_extend_a_suspended_release_or_connection() {
    let (a, local, mut from, message) = rooms();
    let (b, remote, mut to, _) = rooms();
    let offer = from
        .local(
            &local,
            Step::Offer {
                version: from.version,
                message,
            },
        )
        .unwrap();
    to.receive(&remote, &b, offer).unwrap();
    let allow = to
        .local(
            &remote,
            Step::Allow {
                version: to.version,
            },
        )
        .unwrap();
    from.receive(&local, &a, allow).unwrap();
    let before = time().unwrap();
    let check = from
        .local(
            &local,
            Step::Send {
                version: from.version,
            },
        )
        .unwrap();
    let permit = to.receive(&remote, &b, check).unwrap().unwrap();
    let current = time().unwrap();
    for flow in [&from, &to] {
        assert!(flow.timely(current));
        assert!(!flow.timely(current + Duration::from_secs(10)));
        assert!(!flow.timely(before.saturating_sub(Duration::from_secs(1))));
    }
    let body = from.receive(&local, &a, permit).unwrap().unwrap();
    to.receive(&remote, &b, body).unwrap();
    // A human reading the preview still gets the normal foreground lifetime.
    assert!(to.timely(current + Duration::from_secs(12)));
    let start = Duration::from_secs(1);
    assert!(active_window(start, start, start + Duration::from_secs(19)));
    assert!(!active_window(
        start,
        start,
        start + Duration::from_secs(20)
    ));
    assert!(!active_window(
        start,
        current,
        current.saturating_sub(Duration::from_secs(1))
    ));
    assert!(!active_window(start, start + LIFETIME, start + LIFETIME));
}

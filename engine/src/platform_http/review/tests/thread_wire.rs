use super::{id, wire, Mode};
use serde_json::{json, Value};

#[test]
fn message_pages_are_bounded_read_only_and_have_one_direction() {
    let parse = |value: &Value| wire::message_page(value.to_string().as_bytes()).is_ok();
    let base =
        json!({"schema_version":1, "delegation_id":id(1), "delegation_revision":1, "box":"inbox"});
    assert!(parse(&base));
    for (key, value, ok) in [
        ("before", json!(2), true),
        ("before", json!(100), true),
        ("after", json!(0), true),
        ("after", json!(100), true),
        ("before", json!(1), false),
        ("after", json!(101), false),
        ("before", Value::Null, false),
        ("after", json!("3"), false),
        ("after", Value::Null, false),
        ("limit", json!(20), false),
        ("confirm", json!(true), false),
        ("actor_id", json!(id(4)), false),
        ("box", json!("all"), false),
        ("delegation_revision", json!(2), false),
    ] {
        let mut request = base.clone();
        request[key] = value;
        assert_eq!(parse(&request), ok);
    }
    let mut both = base;
    both["before"] = json!(8);
    both["after"] = json!(5);
    assert!(!parse(&both));
}

#[test]
fn a_thread_read_never_implies_marking_the_other_persons_message() {
    let select = |s: &Value, mode| wire::thread(s.to_string().as_bytes(), mode).is_ok();
    for (side, message) in [("inbox", "share"), ("outbox", "review")] {
        let mut body =
            json!({"schema_version":1,"box":side,"delegation_id":id(3),"delegation_revision":1});
        assert!(select(&body, Mode::Inspect));
        assert!(!select(&body, Mode::Confirm));
        body["message"] = json!(message);
        assert!(!select(&body, Mode::Confirm));
        body["confirm"] = json!(true);
        assert!(select(&body, Mode::Confirm));
        assert!(!select(&body, Mode::Inspect));
        for (key, value) in [
            (
                "message",
                json!(if side == "inbox" { "review" } else { "share" }),
            ),
            ("delegation_revision", json!(2)),
            ("reviewer_id", json!(id(4))),
            ("message", Value::Null),
            ("confirm", json!(false)),
            ("box", json!({"inbox":null})),
            ("schema_version", json!(2)),
        ] {
            let mut bad = body.clone();
            bad[key] = value;
            assert!(!select(&bad, Mode::Confirm));
        }
    }
}

#[test]
fn text_commands_require_an_explicit_action_and_a_strict_selector() {
    let send = |v: &Value| wire::send_message(v.to_string().as_bytes()).is_ok();
    let ack = |v: &Value| wire::mark_messages_read(v.to_string().as_bytes()).is_ok();
    for side in ["inbox", "outbox"] {
        let mut body = json!({"schema_version":1,"box":side,"delegation_id":id(3),
            "delegation_revision":1,"confirm":true,"message_id":id(4),"text":"  你好\n\t안녕하세요  "});
        assert!(send(&body) && !ack(&body));
        assert!(wire::thread(body.to_string().as_bytes(), Mode::Confirm).is_err());
        for (key, value) in [
            ("text", json!(" \n\t")),
            ("text", json!("line\rbreak")),
            ("text", json!("🦀".repeat(501))),
            ("text", Value::Null),
            ("message_id", json!("00000000-0000-0000-0000-000000000000")),
            ("message_id", json!(id(4).replace('-', ""))),
            ("actor_id", json!(id(9))),
            ("box", json!("unknown")),
            ("delegation_revision", json!(2)),
            ("confirm", json!(false)),
            ("through", Value::Null),
            ("schema_version", json!(2)),
        ] {
            let mut invalid = body.clone();
            invalid[key] = value;
            assert!(!send(&invalid));
        }
        body["text"] = json!("🦀".repeat(500));
        assert!(send(&body));
        body.as_object_mut().unwrap().remove("text");
        body.as_object_mut().unwrap().remove("message_id");
        body["through"] = json!(1);
        assert!(ack(&body) && !send(&body));
        for (key, value) in [
            ("through", json!(0)),
            ("through", json!(101)),
            ("through", json!("1")),
            ("message", json!("share")),
            ("reviewer_id", json!(id(1))),
            ("confirm", Value::Null),
            ("delegation_revision", json!(2)),
            ("box", json!("unknown")),
        ] {
            let mut invalid = body.clone();
            invalid[key] = value;
            assert!(!ack(&invalid));
        }
        body.as_object_mut().unwrap().remove("confirm");
        assert!(!ack(&body));
    }
}

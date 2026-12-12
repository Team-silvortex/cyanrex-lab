use super::wire::{self, Mode};
use crate::models::collaboration::*;
use serde_json::{json, Value};

fn id(n: usize) -> String {
    format!("00000000-0000-4000-8000-{n:012x}")
}

fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: id(1).parse().unwrap(),
        workspace_id: id(2).parse().unwrap(),
    }
}

fn participant(n: usize) -> ReviewParticipantRef {
    ReviewParticipantRef::new(
        PrincipalRef {
            authority_id: scope().authority_id,
            principal_id: id(n).parse().unwrap(),
        },
        id(100 + n).parse().unwrap(),
    )
}

fn share() -> Value {
    json!({
        "schema_version":1, "delegation_id":id(3), "task_id":id(4), "task_revision":7,
        "reviewer_id": id(6), "policy":{"name":"example.review", "version":1},
        "validity":{"not_before":10,"expires_at":100},
        "targets":[{"artifact_id":id(9),"revision_id":id(8),"sha256":"a".repeat(64)}]
    })
}

fn issue(bytes: &[u8]) -> Option<TaskReviewDelegationIntent> {
    wire::issue(bytes, scope(), participant(5), participant(6))
        .ok()
        .map(|(_, intent)| intent)
}

#[test]
fn preflight_forbids_any_delegation_id_while_issuance_requires_one() {
    let check = |bytes: &[u8]| wire::preflight(bytes, scope(), participant(5), participant(6)).ok();
    let mut body = share();
    let original = body.to_string();
    let expected = issue(original.as_bytes()).unwrap();
    assert!(check(original.as_bytes()).is_none());

    body.as_object_mut().unwrap().remove("delegation_id");
    let candidate = body.to_string();
    assert_eq!(check(candidate.as_bytes()), Some(expected));
    assert!(issue(candidate.as_bytes()).is_none());

    body["delegation_id"] = Value::Null;
    let key = "\"delegation_id\":";
    for invalid in [
        body.to_string(),
        original.replace(key, &format!("{key}null,{key}")),
        original.replace(key, &format!("{key}\"{}\",{key}", id(3))),
        candidate.replace("\"version\":1", "\"version\":1,\"version\":1"),
        candidate.replace(
            "\"schema_version\":1",
            "\"schema_version\":1,\"confirm\":false",
        ),
    ] {
        assert!(check(invalid.as_bytes()).is_none());
        assert!(issue(invalid.as_bytes()).is_none());
    }
}

#[test]
fn invitation_fills_only_the_configured_scope_and_exact_accounts() {
    for targets in [share()["targets"].clone(), json!([])] {
        let mut body = share();
        body["targets"] = targets.clone();
        let grant = issue(body.to_string().as_bytes()).unwrap();
        assert_eq!(grant.owner(), participant(5));
        assert_eq!(grant.reviewer(), participant(6));
        assert_eq!(grant.task().workspace, scope());
        assert_eq!(grant.targets().len(), targets.as_array().unwrap().len());
        for pin in grant.targets() {
            assert_eq!(pin.workspace, scope());
        }
    }
    for (field, value) in [
        ("owner", json!(participant(5))),
        ("reviewer", json!(participant(6))),
        ("account_id", json!(id(106))),
        ("workspace", json!(scope())),
        ("reviewer_id", json!(id(7))),
        ("schema_version", json!(2)),
        ("task_revision", json!(0)),
        ("task_revision", json!(9007199254740992_u64)),
        ("review", json!(true)),
        ("policy", json!(["example.review", 1])),
        ("targets", json!([[id(9), id(8), "a".repeat(64)]])),
        ("validity", json!([10, 100])),
        ("validity", json!({"not_before":10,"expires_at":10})),
    ] {
        let mut body = share();
        body[field] = value;
        assert!(issue(body.to_string().as_bytes()).is_none(), "{field}");
    }
}

#[test]
fn invitation_rejects_duplicates_at_every_depth_and_overbroad_lists() {
    let text = share().to_string();
    for key in ["task_id", "version", "artifact_id", "expires_at"] {
        let duplicate = text.replace(&format!("\"{key}\":"), &format!("\"{key}\":1,\"{key}\":"));
        assert!(issue(duplicate.as_bytes()).is_none());
    }
    let mut body = share();
    let first = body["targets"][0].clone();
    body["targets"] = json!([first, first]);
    assert!(issue(body.to_string().as_bytes()).is_none());
    let pins: Vec<_> = (0..MAX_REVIEW_DELEGATION_TARGETS + 1)
        .map(|n| {
            let mut pin = first.clone();
            pin["artifact_id"] = json!(id(200 + n));
            pin
        })
        .collect();
    body["targets"] = json!(pins);
    assert!(issue(body.to_string().as_bytes()).is_none());
    body["targets"].as_array_mut().unwrap().pop();
    assert!(issue(body.to_string().as_bytes()).is_some());
}

fn selector() -> Value {
    json!({"schema_version":1,"delegation_id":id(3),"delegation_revision":1})
}
fn decision() -> Value {
    json!({
        "schema_version":1,"delegation_id":id(3),"delegation_revision":1,
        "task_id":id(4),"task_revision":7,"review_id":id(8),"review_revision":2,
        "policy":{"name":"example.review","version":1}
    })
}

#[test]
fn reads_and_confirmed_mutations_cannot_be_interchanged() {
    for body in [selector(), decision()] {
        let check = |value: &Value, mode| {
            let bytes = value.to_string();
            if body.get("task_id").is_some() {
                wire::decision(bytes.as_bytes(), scope(), mode).is_ok()
            } else {
                wire::selection(bytes.as_bytes(), mode).is_ok()
            }
        };
        assert!(check(&body, Mode::Inspect));
        assert!(!check(&body, Mode::Confirm));
        for confirm in [
            Value::Null,
            json!(false),
            json!("true"),
            json!(1),
            json!(true),
        ] {
            let mut candidate = body.clone();
            candidate["confirm"] = confirm.clone();
            assert!(!check(&candidate, Mode::Inspect));
            assert_eq!(check(&candidate, Mode::Confirm), confirm == true);
        }
        for key in body.as_object().unwrap().keys() {
            let mut missing = body.clone();
            missing.as_object_mut().unwrap().remove(key);
            assert!(!check(&missing, Mode::Inspect));
        }
    }
}

#[test]
fn acceptance_pins_every_reference_and_rejects_ambiguous_selectors() {
    let valid = decision().to_string();
    let command = wire::decision(valid.as_bytes(), scope(), Mode::Inspect)
        .ok()
        .unwrap();
    assert_eq!(command.task.workspace, scope());
    assert_eq!(command.review.workspace, scope());
    assert_eq!(command.review.review_id.to_string(), id(8));
    for invalid in [
        valid.replace("\"version\":1", "\"version\":1,\"version\":1"),
        valid.replace(
            "\"review_revision\":2",
            "\"review_revision\":1,\"review_revision\":2",
        ),
        valid.replace("\"review_revision\":2", "\"review_revision\":0"),
        valid.replace("\"task_revision\":7", "\"task_revision\":7.0"),
        valid.replace(
            "\"schema_version\":1",
            "\"schema_version\":1,\"owner\":null",
        ),
        format!("{valid}{valid}"),
    ] {
        assert!(wire::decision(invalid.as_bytes(), scope(), Mode::Inspect).is_err());
    }
    let positional = json!([1, id(3), 1]);
    assert!(wire::selection(positional.to_string().as_bytes(), Mode::Inspect).is_err());
}

#[test]
fn human_comment_validation_happens_before_session_dispatch() {
    for (verdict, comment, ok) in [
        (json!("approved"), String::new(), true),
        (json!("commented"), "a\nb\t".into(), true),
        (json!("changes_requested"), " \t".into(), false),
        (json!("approved"), "ü".repeat(4096), true),
        (json!("approved"), "ü".repeat(4097), false),
        (json!("commented"), "a\0".into(), false),
        (json!({"approved":null}), "a".into(), false),
        (json!("accepted"), "a".into(), false),
    ] {
        let mut body = selector();
        body["verdict"] = verdict;
        body["comment"] = json!(comment);
        assert_eq!(wire::submission(body.to_string().as_bytes()).is_ok(), ok);
        body["reviewer_id"] = json!(id(6));
        assert!(wire::submission(body.to_string().as_bytes()).is_err());
    }
}

use super::wire::{self, Mode};
use crate::models::collaboration::*;
use crate::platform_host::PlatformReviewRoster;
use crate::services::auth_service::durable_source::{
    SessionReviewAccess as Access, SessionReviewPage, SessionReviewPageItem,
    SessionReviewProgress as Progress, SessionReviewSide as Side, SessionReviewSummary as Summary,
};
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
    wire::issue(
        bytes,
        scope(),
        &PlatformReviewRoster::pair(participant(5), participant(6)).unwrap(),
    )
    .ok()
    .and_then(|(_, intent)| intent)
}

#[test]
fn roster_rejects_ambiguous_pins_and_labels() {
    let make = |members| PlatformReviewRoster::new(participant(5), members);
    let first = (participant(6), "A".to_string());
    assert!(make(vec![first.clone()]).is_ok());
    assert!(make(vec![]).is_err());
    for label in [
        "",
        " ",
        " Bob",
        "Bob ",
        "B\nob",
        "B\u{202e}ob",
        "B\u{feff}ob",
        &"甲".repeat(22),
    ] {
        assert!(make(vec![(participant(6), label.into())]).is_err());
    }
    let mut other = participant(7).principal();
    other.authority_id = id(87).parse().unwrap();
    for second in [
        (participant(5), "B"),
        (participant(6), "B"),
        (participant(7), "A"),
        (
            ReviewParticipantRef::new(participant(6).principal(), participant(7).account_id()),
            "B",
        ),
        (
            ReviewParticipantRef::new(participant(7).principal(), participant(6).account_id()),
            "B",
        ),
        (
            ReviewParticipantRef::new(other, participant(7).account_id()),
            "B",
        ),
    ] {
        assert!(make(vec![first.clone(), (second.0, second.1.into())]).is_err());
    }
    let many = |n: usize| {
        (10..10 + n)
            .map(|i| (participant(i), i.to_string()))
            .collect()
    };
    assert!(make(many(8)).is_ok());
    assert!(make(many(9)).is_err());
}

#[test]
fn roster_resolves_exactly_one_configured_reviewer_and_scopes_outbox() {
    let roster = PlatformReviewRoster::new(
        participant(5),
        vec![(participant(6), "甲".into()), (participant(7), "乙".into())],
    )
    .unwrap();
    let mut body = share();
    body["reviewer_id"] = json!(id(7));
    let (_, grant) = wire::issue(body.to_string().as_bytes(), scope(), &roster)
        .ok()
        .unwrap();
    let grant = grant.unwrap();
    assert_eq!(grant.reviewer(), participant(7));
    body.as_object_mut().unwrap().remove("delegation_id");
    assert_eq!(
        wire::preflight(body.to_string().as_bytes(), scope(), &roster)
            .ok()
            .flatten(),
        Some(grant)
    );
    body["reviewer_id"] = json!(id(8));
    assert!(matches!(
        wire::preflight(body.to_string().as_bytes(), scope(), &roster),
        Ok(None)
    ));
    let duplicate = body["targets"][0].clone();
    body["targets"].as_array_mut().unwrap().push(duplicate);
    for recipient in [7, 8] {
        body["reviewer_id"] = json!(id(recipient));
        assert!(wire::preflight(body.to_string().as_bytes(), scope(), &roster).is_err());
    }
    let page = json!({"schema_version":1,"offset":4,"reviewer_id":id(7)}).to_string();
    assert_eq!(
        wire::reviewer_page(page.as_bytes()).ok(),
        Some((4, participant(7).principal().principal_id))
    );
    assert!(wire::page_offset(page.as_bytes()).is_err());
    assert!(wire::reviewers(br#"{"schema_version":1}"#).is_ok());
    for bad in [
        r#"{"schema_version":1,"offset":0}"#,
        r#"{"schema_version":1,"schema_version":1}"#,
        "[1]",
        "{}",
        r#"{"schema_version":2}"#,
    ] {
        assert!(wire::reviewers(bad.as_bytes()).is_err());
        assert!(wire::reviewer_page(bad.as_bytes()).is_err());
    }
    for bad in [
        page.replace(":4", ":1"),
        page.replace(":4", ":256"),
        page.replace("\"offset\"", "\"account_id\":2,\"offset\""),
        page.replace("\"offset\"", "\"offset\":4,\"offset\""),
    ] {
        assert!(wire::reviewer_page(bad.as_bytes()).is_err());
    }
}

#[test]
fn preflight_forbids_any_delegation_id_while_issuance_requires_one() {
    let check = |bytes: &[u8]| {
        wire::preflight(
            bytes,
            scope(),
            &PlatformReviewRoster::pair(participant(5), participant(6)).unwrap(),
        )
        .ok()
        .flatten()
    };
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

#[test]
fn review_pages_require_an_explicit_bounded_offset_and_no_participant_selectors() {
    for offset in 0..=256 {
        let page = json!({"schema_version":1, "offset":offset}).to_string();
        let parsed = wire::page_offset(page.as_bytes()).ok();
        assert_eq!(parsed, (offset < 256 && offset % 4 == 0).then_some(offset));
    }
    for invalid in [
        r#"[1,0]"#,
        r#"{"offset":0}"#,
        r#"{"schema_version":1}"#,
        r#"{"schema_version":2,"offset":0}"#,
        r#"{"schema_version":1,"offset":0,"offset":4}"#,
        r#"{"schema_version":1,"schema_version":1,"offset":0}"#,
        r#"{"schema_version":1,"offset":0,"reviewer_id":null}"#,
        r#"{"schema_version":1,"offset":0,"owner_id":null}"#,
        r#"{"schema_version":1,"offset":0,"side":"outbox"}"#,
        r#"{"schema_version":1,"offset":0,"confirm":true}"#,
        r#"{"schema_version":1,"offset":0,"limit":4}"#,
        r#"{"schema_version":1,"offset":"0"}"#,
        r#"{"schema_version":1,"offset":null}"#,
        r#"{"schema_version":1,"offset":-4}"#,
        r#"{"schema_version":1,"offset":4.0}"#,
        r#"{"schema_version":1,"offset":4294967296}"#,
    ] {
        assert!(wire::page_offset(invalid.as_bytes()).is_err());
    }
}

fn page_item(index: usize, summary: Summary) -> SessionReviewPageItem {
    SessionReviewPageItem {
        delegation_id: id(10 + index).parse().unwrap(),
        delegation_revision: 1.try_into().unwrap(),
        task_id: id(4).parse().unwrap(),
        task_revision: 7.try_into().unwrap(),
        title: "Notes".to_owned(),
        summary,
    }
}

mod thread_wire;

#[test]
fn activity_binds_one_mailbox_and_only_a_roster_outbox_may_select_a_recipient() {
    let parse = |s: &str, listed| wire::activity(s.as_bytes(), listed).ok();
    let inbox = r#"{"schema_version":1,"box":"inbox","offset":0}"#;
    let outbox = inbox.replace("inbox", "outbox");
    let selected = |s: &str| s.replace('}', &format!(r#","reviewer_id":"{}"}}"#, id(6)));
    for listed in [true, false] {
        assert!(matches!(parse(inbox, listed), Some((Side::Inbox, 0, None))));
        assert!(parse(&selected(inbox), listed).is_none());
        for bad in [
            inbox.replace('}', r#","reviewer_id":null}"#),
            inbox.replace('}', r#","box":"outbox"}"#),
            inbox.replace('}', r#","confirm":true}"#),
            inbox.replace("inbox", "other"),
            inbox.replace("\"inbox\"", r#"{"inbox":null}"#),
            inbox.replace(":0", ":2"),
            inbox.replace(":0", ":256"),
            inbox.replace(":1", ":2"),
            r#"[1,"inbox",0]"#.to_owned(),
        ] {
            assert!(parse(&bad, listed).is_none());
        }
    }
    assert!(matches!(
        parse(&outbox, false),
        Some((Side::Outbox, 0, None))
    ));
    assert!(parse(&outbox, true).is_none());
    assert!(parse(&selected(&outbox), false).is_none());
    assert!(matches!(parse(&selected(&outbox), true),
        Some((Side::Outbox, 0, Some(peer))) if peer == participant(6).principal().principal_id));
}

#[tokio::test]
async fn activity_hides_revoked_work_and_never_serializes_a_revocation_to_an_inbox() {
    use crate::services::auth_service::durable_source::{
        SessionReviewActivityItem, SessionReviewActivityPage,
    };
    use crate::timestamp::UtcTimestamp;
    use axum::body::to_bytes;
    let page = || SessionReviewActivityPage {
        next_offset: None,
        items: vec![SessionReviewActivityItem::Revoked {
            delegation_id: id(10).parse().unwrap(),
            delegation_revision: 2.try_into().unwrap(),
            reviewer_id: id(6).parse().unwrap(),
            issued_at: UtcTimestamp::from_unix_parts(12, 0).unwrap(),
            revoked_at: UtcTimestamp::from_unix_parts(15, 0).unwrap(),
        }],
    };
    assert!(super::response::activity(Side::Inbox, 0, page()).is_err());
    let reply = super::response::activity(Side::Outbox, 4, page())
        .ok()
        .unwrap();
    let body = to_bytes(reply.into_body(), 1024).await.unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&body).unwrap(),
        json!({
            "schema_version":1, "box":"outbox", "offset":4, "next_offset":null,
            "items":[{"kind":"revoked", "delegation_id":id(10), "delegation_revision":2,
                "reviewer_id":id(6), "issued_at":"1970-01-01T00:00:12Z", "revoked_at":"1970-01-01T00:00:15Z"}]
        })
    );
}

async fn check_page(
    side: Side,
    offset: u32,
    next_offset: Option<u32>,
    rows: impl IntoIterator<Item = (Summary, &'static str)>,
) {
    use axum::{body::to_bytes, http::StatusCode};

    let mut items = Vec::new();
    let mut expected = Vec::new();
    for (index, (summary, label)) in rows.into_iter().enumerate() {
        items.push(page_item(index, summary));
        let mut row = json!({
            "schema_version":1,"delegation_id":id(10 + index),"delegation_revision":1,
            "task_id":id(4),"task_revision":7,"title":"Notes",
            "review_state":label
        });
        match side {
            Side::Inbox => row["owner_id"] = json!(id(5)),
            Side::Outbox => row["reviewer_id"] = json!(id(6)),
        }
        expected.push(row);
    }
    let page = SessionReviewPage { items, next_offset };
    let response = super::response::page(side, offset, page).ok().unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["content-type"], "application/json");
    let body = to_bytes(response.into_body(), 4096).await.unwrap();
    assert!(
        serde_json::from_slice::<Value>(&body).unwrap()
            == json!({
                "schema_version":1, "offset":offset, "next_offset":next_offset, "items":expected
            })
    );
}

fn received(review_state: Access) -> Summary {
    Summary::Received {
        owner_id: id(5).parse().unwrap(),
        review_state,
    }
}

fn sent(progress: Progress) -> Summary {
    Summary::Sent {
        reviewer_id: id(6).parse().unwrap(),
        progress,
    }
}

#[tokio::test]
async fn inbox_returns_only_the_summary_and_explicit_pagination() {
    let policy = VersionedName {
        name: "private.policy".parse().unwrap(),
        version: 2.try_into().unwrap(),
    };
    let rows = [
        (received(Access::ReadOnly), "read_only"),
        (received(Access::Invited(policy.clone())), "invited"),
        (received(Access::Submitted(policy)), "submitted"),
    ];
    check_page(Side::Inbox, 4, Some(8), rows).await;
    check_page(Side::Inbox, 8, Some(12), []).await;
    check_page(Side::Inbox, 12, None, []).await;
}

#[tokio::test]
async fn outbox_shows_progress_without_opinion_details_or_owner_fields() {
    let first = [
        (sent(Progress::ReadOnly), "read_only"),
        (sent(Progress::Invited), "invited"),
        (sent(Progress::Commented), "commented"),
        (sent(Progress::ChangesRequested), "changes_requested"),
    ];
    let last = [
        (sent(Progress::Approved), "approved"),
        (sent(Progress::Accepted), "accepted"),
    ];
    check_page(Side::Outbox, 0, Some(4), first).await;
    check_page(Side::Outbox, 4, Some(8), []).await;
    check_page(Side::Outbox, 8, None, last).await;
}

#[test]
fn mixed_summary_types_fail_the_whole_page_for_either_side() {
    use axum::{http::StatusCode, response::IntoResponse};
    for side in [Side::Inbox, Side::Outbox] {
        let page = SessionReviewPage {
            items: vec![
                page_item(0, received(Access::ReadOnly)),
                page_item(1, sent(Progress::Approved)),
            ],
            next_offset: None,
        };
        let response = super::response::page(side, 0, page).into_response();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    }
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

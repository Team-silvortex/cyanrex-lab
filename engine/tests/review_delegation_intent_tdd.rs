//! Inert supplied-value contracts: none of these checks authenticate or grant access.
use cyanrex_engine::{models::collaboration::*, timestamp::UtcTimestamp};
use serde_json::{json, Value};

#[path = "review_delegation_intent/wire.rs"]
mod wire_tests;

fn uuid(n: u64) -> String {
    format!("00000000-0000-4000-8000-{n:012x}")
}
fn scope() -> WorkspaceRef {
    WorkspaceRef {
        authority_id: uuid(1).parse().unwrap(),
        workspace_id: uuid(2).parse().unwrap(),
    }
}
fn principal(n: u64) -> PrincipalRef {
    PrincipalRef {
        authority_id: scope().authority_id,
        principal_id: uuid(n).parse().unwrap(),
    }
}
fn participant(n: u64) -> ReviewParticipantRef {
    ReviewParticipantRef::new(principal(n), uuid(n + 100).parse().unwrap())
}
fn task() -> TaskRef {
    TaskRef {
        workspace: scope(),
        task_id: uuid(3).parse().unwrap(),
    }
}
fn target(n: u64) -> ArtifactRef {
    ArtifactRef {
        workspace: scope(),
        artifact_id: uuid(n + 1000).parse().unwrap(),
        revision_id: uuid(n + 2000).parse().unwrap(),
        sha256: "a".repeat(64).parse().unwrap(),
    }
}
fn policy() -> VersionedName {
    VersionedName {
        name: "example.editorial_review".parse().unwrap(),
        version: 1.try_into().unwrap(),
    }
}
fn intent(targets: Vec<ArtifactRef>) -> TaskReviewDelegationIntent {
    TaskReviewDelegationIntent::new(
        task(),
        7.try_into().unwrap(),
        participant(10),
        participant(20),
        targets,
        policy(),
        ReviewDelegationValidity::new(10, 30).unwrap(),
    )
    .unwrap()
}
fn wire() -> Value {
    serde_json::to_value(intent(vec![target(1), target(2)])).unwrap()
}
fn parse(value: &Value) -> Result<TaskReviewDelegationIntent, ContractError> {
    TaskReviewDelegationIntent::from_json(&serde_json::to_vec(value).unwrap())
}
fn snapshot(targets: Vec<ArtifactRef>) -> TaskSnapshot {
    TaskSnapshot {
        schema_version: CoreSchemaVersion,
        reference: task(),
        owner: principal(10),
        title: "Discuss an editorial note".into(),
        definition: None,
        input_refs: targets,
        status: TaskStatus::Draft,
        revision: 7.try_into().unwrap(),
        created_at: UtcTimestamp::parse_wire("2026-12-07T00:00:00Z").unwrap(),
        updated_at: UtcTimestamp::parse_wire("2026-12-07T00:00:00Z").unwrap(),
    }
}
fn duplicate_at(value: &Value, path: &[&str], field: &str) -> String {
    if path.is_empty() {
        let object = value.as_object().unwrap();
        let encoded = serde_json::to_string(object).unwrap();
        return format!(
            "{{{}:{},{}",
            serde_json::to_string(field).unwrap(),
            object[field],
            &encoded[1..]
        );
    }
    match value {
        Value::Object(object) => {
            let fields = object
                .iter()
                .map(|(key, child)| {
                    let raw = if key == path[0] {
                        duplicate_at(child, &path[1..], field)
                    } else {
                        serde_json::to_string(child).unwrap()
                    };
                    format!("{}:{raw}", serde_json::to_string(key).unwrap())
                })
                .collect::<Vec<_>>();
            format!("{{{}}}", fields.join(","))
        }
        Value::Array(array) => {
            let selected: usize = path[0].parse().unwrap();
            let items = array
                .iter()
                .enumerate()
                .map(|(index, child)| {
                    if index == selected {
                        duplicate_at(child, &path[1..], field)
                    } else {
                        serde_json::to_string(child).unwrap()
                    }
                })
                .collect::<Vec<_>>();
            format!("[{}]", items.join(","))
        }
        _ => panic!("fixture path must select an object"),
    }
}

#[test]
fn delegation_intent_roundtrips_exact_pins_without_code_run_or_teaching_roles() {
    let targets = vec![target(2), target(1)];
    let value = intent(targets.clone());
    assert_eq!(value.task(), task());
    assert_eq!(u64::from(value.task_revision()), 7);
    assert_eq!(value.owner().principal(), principal(10));
    assert_eq!(value.owner().account_id(), uuid(110).parse().unwrap());
    assert_eq!(value.reviewer().principal(), principal(20));
    assert_eq!(value.reviewer().account_id(), uuid(120).parse().unwrap());
    assert_eq!(value.targets(), targets);
    assert_eq!(value.policy(), &policy());
    assert_eq!(value.validity().not_before(), 10);
    assert_eq!(value.validity().expires_at(), 30);
    let encoded = serde_json::to_vec(&value).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&encoded).unwrap()["schema_version"],
        1
    );
    let decoded = TaskReviewDelegationIntent::from_json(&encoded).unwrap();
    assert_eq!(
        serde_json::to_value(decoded).unwrap(),
        serde_json::to_value(value).unwrap()
    );
}

#[test]
fn delegation_validity_is_bounded_half_open_and_checks_only_supplied_time() {
    assert_eq!(MAX_REVIEW_DELEGATION_SECONDS, 7 * 24 * 60 * 60);
    assert_eq!(MAX_REVIEW_DELEGATION_UNIX_SECONDS, 253_402_300_799);
    for (start, end) in [
        (0, 1),
        (0, MAX_REVIEW_DELEGATION_SECONDS),
        (
            MAX_REVIEW_DELEGATION_UNIX_SECONDS - 1,
            MAX_REVIEW_DELEGATION_UNIX_SECONDS,
        ),
        (
            MAX_REVIEW_DELEGATION_UNIX_SECONDS - MAX_REVIEW_DELEGATION_SECONDS,
            MAX_REVIEW_DELEGATION_UNIX_SECONDS,
        ),
    ] {
        let validity = ReviewDelegationValidity::new(start, end).unwrap();
        assert_eq!(validity.not_before(), start);
        assert_eq!(validity.expires_at(), end);
        assert!(validity.contains(start));
        assert!(validity.contains(end - 1));
        assert!(!validity.contains(end));
        assert!(!validity.contains(u64::MAX));
        if start > 0 {
            assert!(!validity.contains(start - 1));
        }
    }
    for (start, end) in [
        (0, 0),
        (10, 10),
        (30, 10),
        (0, MAX_REVIEW_DELEGATION_SECONDS + 1),
        (
            MAX_REVIEW_DELEGATION_UNIX_SECONDS,
            MAX_REVIEW_DELEGATION_UNIX_SECONDS + 1,
        ),
        (u64::MAX - 1, u64::MAX),
        (1, u64::MAX),
    ] {
        assert!(
            ReviewDelegationValidity::new(start, end).is_err(),
            "{start}..{end}"
        );
    }
}

#[test]
fn delegation_requires_two_distinct_principals_and_account_incarnations() {
    for (owner, reviewer) in [
        (participant(10), participant(10)),
        (
            participant(10),
            ReviewParticipantRef::new(principal(10), uuid(999).parse().unwrap()),
        ),
        (
            participant(10),
            ReviewParticipantRef::new(principal(20), uuid(110).parse().unwrap()),
        ),
    ] {
        assert!(TaskReviewDelegationIntent::new(
            task(),
            1.try_into().unwrap(),
            owner,
            reviewer,
            vec![],
            policy(),
            ReviewDelegationValidity::new(0, 1).unwrap()
        )
        .is_err());
    }
    for path in [
        "/owner/principal/authority_id",
        "/reviewer/principal/authority_id",
        "/task/workspace/authority_id",
        "/targets/0/workspace/authority_id",
        "/targets/0/workspace/workspace_id",
    ] {
        let mut value = wire();
        *value.pointer_mut(path).unwrap() = uuid(999).into();
        assert!(parse(&value).is_err(), "{path}");
    }
    for case in 0..5 {
        let mut selected_task = task();
        let mut owner = principal(10);
        let mut reviewer = principal(20);
        let mut selected_target = target(1);
        match case {
            0 => selected_task.workspace.authority_id = uuid(999).parse().unwrap(),
            1 => owner.authority_id = uuid(999).parse().unwrap(),
            2 => reviewer.authority_id = uuid(999).parse().unwrap(),
            3 => selected_target.workspace.authority_id = uuid(999).parse().unwrap(),
            4 => selected_target.workspace.workspace_id = uuid(999).parse().unwrap(),
            _ => unreachable!(),
        }
        assert!(
            TaskReviewDelegationIntent::new(
                selected_task,
                1.try_into().unwrap(),
                ReviewParticipantRef::new(owner, participant(10).account_id()),
                ReviewParticipantRef::new(reviewer, participant(20).account_id()),
                vec![selected_target],
                policy(),
                ReviewDelegationValidity::new(0, 1).unwrap()
            )
            .is_err(),
            "constructor scope mismatch {case}"
        );
    }
}

#[test]
fn delegation_targets_allow_empty_manual_work_and_exactly_thirty_two_unique_artifacts() {
    assert_eq!(MAX_REVIEW_DELEGATION_TARGETS, 32);
    let empty = intent(vec![]);
    assert!(empty.targets().is_empty());
    assert!(empty.describes_task_snapshot(&snapshot(vec![])));
    let maximum: Vec<_> = (0..32).map(target).collect();
    assert_eq!(intent(maximum.clone()).targets(), maximum);
    let mut too_many = wire();
    too_many["targets"] = serde_json::to_value((0..33).map(target).collect::<Vec<_>>()).unwrap();
    assert!(parse(&too_many).is_err());
    assert!(TaskReviewDelegationIntent::new(
        task(),
        1.try_into().unwrap(),
        participant(10),
        participant(20),
        (0..33).map(target).collect(),
        policy(),
        ReviewDelegationValidity::new(0, 1).unwrap()
    )
    .is_err());
}

#[test]
fn delegation_rejects_repeated_artifact_identity_even_with_changed_revision_or_digest() {
    let original = target(1);
    for change in 0..4 {
        let mut repeated = original.clone();
        if change & 1 != 0 {
            repeated.revision_id = uuid(999).parse().unwrap();
        }
        if change & 2 != 0 {
            repeated.sha256 = "b".repeat(64).parse().unwrap();
        }
        let mut value = wire();
        value["targets"] = json!([original, target(2), repeated]);
        assert!(
            parse(&value).is_err(),
            "changed revision/digest flags {change}"
        );
        assert!(TaskReviewDelegationIntent::new(
            task(),
            1.try_into().unwrap(),
            participant(10),
            participant(20),
            vec![original.clone(), target(2), repeated],
            policy(),
            ReviewDelegationValidity::new(0, 1).unwrap()
        )
        .is_err());
    }
}

#[test]
fn delegation_snapshot_description_pins_exact_task_owner_revision_and_ordered_inputs() {
    let targets = vec![target(1), target(2)];
    let value = intent(targets.clone());
    let original = snapshot(targets);
    assert!(value.describes_task_snapshot(&original));
    for case in 0..10 {
        let mut changed = original.clone();
        match case {
            0 => changed.reference.task_id = uuid(999).parse().unwrap(),
            1 => changed.reference.workspace.workspace_id = uuid(999).parse().unwrap(),
            2 => changed.reference.workspace.authority_id = uuid(999).parse().unwrap(),
            3 => changed.owner = principal(20),
            4 => changed.owner.authority_id = uuid(999).parse().unwrap(),
            5 => changed.revision = 8.try_into().unwrap(),
            6 => changed.input_refs.reverse(),
            7 => {
                changed.input_refs.pop();
            }
            8 => changed.input_refs[0].revision_id = uuid(999).parse().unwrap(),
            9 => changed.input_refs[0].sha256 = "b".repeat(64).parse().unwrap(),
            _ => unreachable!(),
        }
        assert!(!value.describes_task_snapshot(&changed), "case {case}");
    }
    let mut appended = original.clone();
    appended.input_refs.push(target(3));
    assert!(!value.describes_task_snapshot(&appended));
}

#[test]
fn delegation_snapshot_description_does_not_claim_current_authority_or_acceptance() {
    let value = intent(vec![target(1)]);
    let mut current = snapshot(vec![target(1)]);
    current.title = "A changed display label is not an authorization check".into();
    current.status = TaskStatus::Cancelled;
    current.updated_at = UtcTimestamp::parse_wire("2030-01-01T00:00:00Z").unwrap();
    current.definition = Some(TaskDefinition {
        schema_version: CoreSchemaVersion,
        reference: TaskDefinitionRef {
            package: VersionedName {
                name: "example.editorial".parse().unwrap(),
                version: 1.try_into().unwrap(),
            },
            name: "example.editorial.note".parse().unwrap(),
            version: 1.try_into().unwrap(),
        },
        title: "Optional domain metadata".into(),
        summary: String::new(),
        evidence_schema: None,
        assessment_policy: None,
    });
    assert!(value.describes_task_snapshot(&current));
    // Even the same claimed Principal/account pairs are supplied data, not independent login proof.
    assert!(parse(&serde_json::to_value(value).unwrap()).is_ok());
    for status in ["accepted", "completed"] {
        assert!(serde_json::from_value::<TaskStatus>(status.into()).is_err());
    }
}

#[test]
fn delegation_json_requires_named_objects_at_every_struct_boundary() {
    let original = wire();
    for path in [
        "",
        "/task",
        "/task/workspace",
        "/owner",
        "/owner/principal",
        "/reviewer",
        "/reviewer/principal",
        "/targets/0",
        "/targets/0/workspace",
        "/policy",
        "/validity",
    ] {
        let mut value = original.clone();
        let object = value.pointer(path).unwrap().as_object().unwrap();
        let positional = object.values().cloned().collect::<Vec<_>>();
        *value.pointer_mut(path).unwrap() = positional.into();
        assert!(parse(&value).is_err(), "positional {path}");
    }
}

#[test]
fn delegation_json_rejects_unknown_missing_and_null_fields_recursively() {
    let original = wire();
    for path in [
        "",
        "/task",
        "/task/workspace",
        "/owner",
        "/owner/principal",
        "/reviewer",
        "/reviewer/principal",
        "/targets/0",
        "/targets/0/workspace",
        "/policy",
        "/validity",
    ] {
        let mut unknown = original.clone();
        unknown
            .pointer_mut(path)
            .unwrap()
            .as_object_mut()
            .unwrap()
            .insert(
                "private_untrusted_extra".into(),
                json!("must_not_be_accepted"),
            );
        assert!(parse(&unknown).is_err(), "unknown {path}");
        let keys: Vec<_> = original
            .pointer(path)
            .unwrap()
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect();
        for key in keys {
            let mut missing = original.clone();
            missing
                .pointer_mut(path)
                .unwrap()
                .as_object_mut()
                .unwrap()
                .remove(&key);
            assert!(parse(&missing).is_err(), "missing {path}/{key}");
            let mut null = original.clone();
            null.pointer_mut(path)
                .unwrap()
                .as_object_mut()
                .unwrap()
                .insert(key.clone(), Value::Null);
            assert!(parse(&null).is_err(), "null {path}/{key}");
        }
    }
}

#[test]
fn delegation_raw_json_rejects_even_identical_duplicate_fields_at_every_boundary() {
    let original = wire();
    let encoded = serde_json::to_string(&original).unwrap();
    for path in [
        "",
        "/task",
        "/task/workspace",
        "/owner",
        "/owner/principal",
        "/reviewer",
        "/reviewer/principal",
        "/targets/0",
        "/targets/0/workspace",
        "/policy",
        "/validity",
    ] {
        let object = original.pointer(path).unwrap().as_object().unwrap();
        let segments: Vec<_> = path.split('/').filter(|part| !part.is_empty()).collect();
        for key in object.keys() {
            let raw = duplicate_at(&original, &segments, key);
            assert_ne!(raw, encoded, "fixture replacement {path}/{key}");
            assert!(
                TaskReviewDelegationIntent::from_json(raw.as_bytes()).is_err(),
                "duplicate {path}/{key}"
            );
        }
    }
}

#[test]
fn delegation_json_rejects_invalid_scalars_and_preserves_no_ambient_defaults() {
    for (path, invalid) in [
        ("/schema_version", json!(0)),
        ("/schema_version", json!(2)),
        ("/task_revision", json!(0)),
        ("/task_revision", json!(1.5)),
        ("/task_revision", json!("7")),
        ("/task_revision", json!(9_007_199_254_740_992_u64)),
        ("/policy/version", json!(0)),
        ("/policy/name", json!("latest")),
        (
            "/owner/account_id",
            json!("00000000-0000-0000-0000-000000000000"),
        ),
        (
            "/reviewer/principal/principal_id",
            json!("OWNER-SELECTED-PRIVATE-NAME"),
        ),
        ("/targets/0/sha256", json!("A".repeat(64))),
        ("/validity/not_before", json!(-1)),
        ("/validity/expires_at", json!(30.5)),
        ("/validity/expires_at", json!(10)),
        ("/validity/expires_at", json!(604_811)),
        ("/targets", json!({})),
        ("/targets/0", Value::Null),
    ] {
        let mut value = wire();
        *value.pointer_mut(path).unwrap() = invalid;
        assert!(parse(&value).is_err(), "invalid {path}");
    }
}

#[test]
fn delegation_json_is_bounded_and_parse_errors_do_not_echo_private_input() {
    assert_eq!(MAX_REVIEW_DELEGATION_JSON_BYTES, 32_768);
    let value = wire();
    let mut exact = serde_json::to_vec(&value).unwrap();
    exact.resize(MAX_REVIEW_DELEGATION_JSON_BYTES, b' ');
    assert!(TaskReviewDelegationIntent::from_json(&exact).is_ok());
    exact.push(b' ');
    assert!(TaskReviewDelegationIntent::from_json(&exact).is_err());
    let secret = "PRIVATE_SESSION_OR_COMMENT_MUST_NOT_APPEAR";
    let mut unknown = value.clone();
    unknown[secret] = json!(secret);
    let fixed = TaskReviewDelegationIntent::from_json(b"").unwrap_err();
    for raw in [
        vec![],
        vec![0xff],
        secret.as_bytes().to_vec(),
        format!("{{\"{secret}\":\"{secret}\"}}").into_bytes(),
        serde_json::to_vec(&unknown).unwrap(),
        [
            serde_json::to_vec(&value).unwrap(),
            secret.as_bytes().to_vec(),
        ]
        .concat(),
    ] {
        let error = TaskReviewDelegationIntent::from_json(&raw).unwrap_err();
        assert_eq!(error, fixed);
        assert!(!format!("{error:?} {error}").contains(secret));
        assert!(error.to_string().len() <= 128);
    }
}

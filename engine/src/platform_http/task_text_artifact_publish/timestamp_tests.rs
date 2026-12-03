//! Pure wire and synthetic transport checks, not successful storage/current-Session evidence.
//! Hostile bytes go directly to the existing parser; a Value must never erase duplicate keys.
use super::*;
use crate::{
    platform_http::{contract::parse, task_text_artifact_publish::test_support as transport},
    timestamp::UtcTimestamp,
};
use axum::{body::Body, http::StatusCode};

const BASE: &str = "1970-01-01T00:00:01.123400Z";

fn quoted(value: &str) -> String {
    serde_json::to_string(value).unwrap()
}

fn task(times: &str) -> String {
    let base = transport::baseline().task;
    format!(
        "{{\"schema_version\":1,\"reference\":{},\"owner\":{},\"title\":{},\"definition\":null,\"input_refs\":{},\"status\":\"draft\",\"revision\":7{times}}}",
        serde_json::to_string(&base.reference).unwrap(),
        serde_json::to_string(&base.owner).unwrap(),
        quoted(&base.title),
        serde_json::to_string(&base.input_refs).unwrap(),
    )
}

fn times(created: &str, updated: &str) -> String {
    format!(",\"created_at\":{created},\"updated_at\":{updated}")
}

fn expected(task: &str) -> String {
    format!(
        "{{\"task\":{task},\"manifest\":{}}}",
        serde_json::to_string(&transport::baseline().manifest).unwrap()
    )
}

fn body(expected: &str) -> String {
    format!(
        "{{\"schema_version\":1,\"expected\":{expected},\"artifact_id\":{},\"revision_id\":{},\"text\":{}}}",
        quoted(transport::ID), quoted(transport::REVISION), quoted(transport::TEXT),
    )
}

fn wire(created: &str, updated: &str) -> String {
    body(&expected(&task(&times(&quoted(created), &quoted(updated)))))
}

// These typed seams require both the private request DTO and public snapshot to be owned time.
fn owned_dto_times(create: &Create) -> (UtcTimestamp, UtcTimestamp) {
    (
        create.expected.0.task.0.created_at,
        create.expected.0.task.0.updated_at,
    )
}

fn owned_snapshot_times(snapshot: &TaskContentSnapshot) -> (UtcTimestamp, UtcTimestamp) {
    (snapshot.task.created_at, snapshot.task.updated_at)
}

fn decode(source: &str) -> Command {
    let create: Create = parse(source.as_bytes()).unwrap_or_else(|_| panic!("valid raw DTO"));
    let dto_times = owned_dto_times(&create);
    let command = create
        .into_command(transport::TASK.parse().unwrap(), transport::scope())
        .unwrap_or_else(|_| panic!("valid expected command"));
    assert_eq!(owned_snapshot_times(&command.expected), dto_times);
    command
}

#[test]
fn task_bound_expected_keeps_legacy_wire_times_in_both_required_fields() {
    for (input, canonical) in [
        ("1970-01-01T01:00:01.123400+01:00", BASE),
        (
            "1970-01-01T00:59:59.999999999+01:00",
            "1969-12-31T23:59:59.999999999Z",
        ),
        (
            "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
            "2026-12-03T01:02:03Z",
        ),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        (
            "1970-01-01T00:00:01.000000001Z",
            "1970-01-01T00:00:01.000000001Z",
        ),
        (
            "1970-01-01T00:00:01.123456789999Z",
            "1970-01-01T00:00:01.123456789Z",
        ),
        ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
        ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
        ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999999999Z",
        ),
        ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
        (
            "2016-12-31T23:59:60.123456789999Z",
            "2016-12-31T23:59:60.123456789Z",
        ),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
    ] {
        for (created, updated) in [(input, BASE), (BASE, input), (input, input)] {
            let command = decode(&wire(created, updated));
            let mut full_expected = transport::baseline();
            full_expected.task.created_at = UtcTimestamp::parse_wire(created).unwrap();
            full_expected.task.updated_at = UtcTimestamp::parse_wire(updated).unwrap();
            assert_eq!(command.expected, full_expected, "whole expected: {input}");
            assert_eq!(command.artifact.to_string(), transport::ID);
            assert_eq!(command.revision.to_string(), transport::REVISION);
            assert_eq!(command.text, transport::TEXT);
            let actual = owned_snapshot_times(&command.expected);
            assert_eq!(
                actual.0.to_utc_string(),
                if created == input { canonical } else { BASE }
            );
            assert_eq!(
                actual.1.to_utc_string(),
                if updated == input { canonical } else { BASE }
            );
        }
    }
}

#[test]
fn task_bound_times_do_not_add_chronology_or_flatten_raw_leap_equality() {
    let backwards = decode(&wire(
        "+262142-12-31T23:59:60.999999999Z",
        "-262143-01-01T00:00:00Z",
    ));
    assert!(backwards.expected.task.created_at > backwards.expected.task.updated_at);
    let baseline = decode(&wire(BASE, BASE)).expected;
    let equivalent = decode(&wire(
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
    ))
    .expected;
    assert_eq!(baseline, equivalent);
    for changed in [
        decode(&wire("1970-01-01T00:00:01.123400001Z", BASE)).expected,
        decode(&wire(BASE, "1970-01-01T00:00:01.123400001Z")).expected,
    ] {
        assert_ne!(
            baseline, changed,
            "neither time field is omitted from whole expected equality"
        );
    }
    let leap = decode(&wire("2016-12-31T23:59:60.250Z", BASE)).expected;
    let next = decode(&wire("2017-01-01T00:00:00.250Z", BASE)).expected;
    let flat = |t: UtcTimestamp| {
        i128::from(t.unix_seconds()) * 1_000_000_000 + i128::from(t.subsec_nanoseconds())
    };
    assert_eq!(flat(leap.task.created_at), flat(next.task.created_at));
    assert_ne!(
        leap, next,
        "equal flattened Unix counts are not equal raw leap claims"
    );
    for change in ["title", "revision", "status"] {
        let mut changed = baseline.clone();
        match change {
            "title" => changed.task.title.push('!'),
            "revision" => changed.task.revision = 8.try_into().unwrap(),
            _ => changed.task.status = TaskStatus::Ready,
        }
        assert_ne!(
            baseline, changed,
            "time equality never erases other Task metadata"
        );
    }
}

#[test]
fn task_bound_created_and_updated_remain_required_without_null_or_type_defaults() {
    for field in ["created_at", "updated_at"] {
        let other = if field == "created_at" {
            "updated_at"
        } else {
            "created_at"
        };
        let valid_other = format!(",\"{other}\":{}", quoted(BASE));
        assert!(parse::<Create>(body(&expected(&task(&valid_other))).as_bytes()).is_err());
        for invalid in [
            "null",
            "0",
            "true",
            "[]",
            "{}",
            "\"\"",
            "\"2026-02-30T00:00:00Z\"",
            "\"2026-01-01T00:00:00\"",
            "\"2026-01-01T00:00:00+24:00\"",
            "\"+262143-01-01T00:00:00Z\"",
            "\"2026-01-01T00:00:00Z private\"",
        ] {
            let members = format!("{valid_other},\"{field}\":{invalid}");
            assert!(
                parse::<Create>(body(&expected(&task(&members))).as_bytes()).is_err(),
                "accepted {field}: {invalid}"
            );
        }
    }
    assert!(parse::<Create>(body(&expected(&task(""))).as_bytes()).is_err());
}

fn duplicate_sources() -> Vec<String> {
    let mut sources = Vec::new();
    for field in ["created_at", "updated_at"] {
        let other = if field == "created_at" {
            "updated_at"
        } else {
            "created_at"
        };
        let escaped = if field == "created_at" {
            "\\u0063reated_at"
        } else {
            "\\u0075pdated_at"
        };
        for (first, second) in [
            (quoted(BASE), quoted(BASE)),
            (quoted(BASE), quoted("1970-01-01T01:00:01.123400+01:00")),
            (quoted(BASE), "null".into()),
            ("null".into(), quoted(BASE)),
        ] {
            for key in [field, escaped] {
                let members = format!(
                    ",\"{other}\":{},\"{field}\":{first},\"{key}\":{second}",
                    quoted(BASE)
                );
                sources.push(body(&expected(&task(&members))));
            }
        }
    }
    sources
}

#[test]
fn task_bound_time_duplicates_are_rejected_before_any_value_can_erase_them() {
    for source in duplicate_sources() {
        assert!(
            parse::<Create>(source.as_bytes()).is_err(),
            "duplicate timestamp accepted"
        );
    }
}

#[test]
fn task_bound_timestamp_cutover_does_not_remove_nested_map_only_admission() {
    let base = transport::baseline();
    let times = times(&quoted(BASE), &quoted(BASE));
    let ordinary_task = task(&times);
    let ordinary_expected = expected(&ordinary_task);
    let manifest = serde_json::to_string(&base.manifest).unwrap();
    let reference = serde_json::to_string(&base.task.reference).unwrap();
    let owner = serde_json::to_string(&base.task.owner).unwrap();
    let workspace = serde_json::to_string(&base.task.reference.workspace).unwrap();
    let reference_array = format!("[{workspace},{}]", quoted(transport::TASK));
    let owner_array = format!(
        "[{},{}]",
        quoted(&base.task.owner.authority_id.to_string()),
        quoted(&base.task.owner.principal_id.to_string())
    );
    let workspace_array = format!(
        "[{},{}]",
        quoted(&base.task.reference.workspace.authority_id.to_string()),
        quoted(&base.task.reference.workspace.workspace_id.to_string())
    );
    let pin = &base.task.input_refs[0];
    let pin_json = serde_json::to_string(pin).unwrap();
    let pin_array = format!(
        "[{workspace},{},{},{}]",
        quoted(&pin.artifact_id.to_string()),
        quoted(&pin.revision_id.to_string()),
        quoted(&pin.sha256.to_string())
    );
    let task_array = format!(
        "[1,{reference},{owner},{},null,{},\"draft\",7,{},{}]",
        quoted(&base.task.title),
        serde_json::to_string(&base.task.input_refs).unwrap(),
        quoted(BASE),
        quoted(BASE)
    );
    let sources = [
        format!(
            "[1,{ordinary_expected},{},{},{}]",
            quoted(transport::ID),
            quoted(transport::REVISION),
            quoted(transport::TEXT)
        ),
        body(&format!("[{ordinary_task},{manifest}]")),
        body(&expected(&task_array)),
        body(&expected(
            &ordinary_task.replace(&reference, &reference_array),
        )),
        body(&expected(&ordinary_task.replace(&owner, &owner_array))),
        body(&expected(
            &ordinary_task.replace(&workspace, &workspace_array),
        )),
        body(&expected(&ordinary_task.replace(&pin_json, &pin_array))),
    ];
    for source in sources {
        assert!(
            parse::<Create>(source.as_bytes()).is_err(),
            "positional record accepted"
        );
    }
}

#[tokio::test]
async fn task_bound_http_forwards_exact_legacy_times_without_claiming_storage_success() {
    let created = "2016-12-31T23:59:60.123456789Z";
    let updated = "-4712-01-01T01:00:00+01:00";
    let source = wire(created, updated);
    let expected = decode(&source).expected;
    let backend = transport::Backend::new(transport::Outcome::Success);
    let response = transport::capture(
        transport::app(backend.clone(), 1),
        transport::request("POST", transport::CREATE, Body::from(source)),
    )
    .await;
    assert_eq!(response.status, StatusCode::CREATED);
    transport::private(&response);
    assert_eq!(backend.calls(), 1);
    let received = backend.received();
    assert_eq!(received.len(), 1);
    assert_eq!(received[0].expected, expected);
    assert_eq!(received[0].token, transport::TOKEN);
    assert_eq!(received[0].text, transport::TEXT);
}

#[tokio::test]
async fn task_bound_http_rejects_raw_timestamp_duplicates_before_backend_entry() {
    for source in duplicate_sources() {
        let backend = transport::Backend::new(transport::Outcome::Success);
        let response = transport::capture(
            transport::app(backend.clone(), 1),
            transport::request("POST", transport::CREATE, Body::from(source)),
        )
        .await;
        transport::error(
            &response,
            StatusCode::BAD_REQUEST,
            "invalid_request",
            "not_attempted",
        );
        assert_eq!(backend.calls(), 0);
        assert!(backend.received().is_empty());
    }
}

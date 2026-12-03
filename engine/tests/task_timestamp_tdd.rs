//! Literal Task JSON compatibility for the two owned timestamp fields and index projection.
//! Pure values/serde only: no SQL persistence, current Session, Artifact access or data rewrite.
use cyanrex_engine::{
    models::collaboration::{TaskSnapshot, TaskStatus},
    services::task_store::TaskContentIndexEntry,
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn workspace() -> Value {
    json!({
        "authority_id": "00000000-0000-4000-8000-000000000001",
        "workspace_id": "00000000-0000-4000-8000-000000000002"
    })
}

fn definition() -> Value {
    json!({
        "schema_version": 1,
        "reference": {
            "package": {"name": "example.document", "version": 1},
            "name": "example.document.discuss", "version": 2
        },
        "title": "Discuss a document", "summary": "A generic discussion, not an executable task.",
        "evidence_schema": {"name": "example.document.notes", "version": 1},
        "assessment_policy": {"name": "example.document.review", "version": 3}
    })
}

fn snapshot(created: Value, updated: Value, catalogue: bool) -> Value {
    json!({
        "schema_version": 1,
        "reference": {
            "workspace": workspace(), "task_id": "00000000-0000-4000-8000-000000000003"
        },
        "owner": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "principal_id": "00000000-0000-4000-8000-000000000004"
        },
        "title": "讨论协作资料，不是代码执行。",
        "definition": if catalogue { definition() } else { Value::Null },
        "input_refs": [
            {"workspace": workspace(),
                "artifact_id": "00000000-0000-4000-8000-000000000005",
                "revision_id": "00000000-0000-4000-8000-000000000006", "sha256": "a".repeat(64)},
            {"workspace": workspace(),
                "artifact_id": "00000000-0000-4000-8000-000000000007",
                "revision_id": "00000000-0000-4000-8000-000000000008", "sha256": "b".repeat(64)}
        ],
        "status": "draft", "revision": 2,
        "created_at": created, "updated_at": updated
    })
}

// These return actual public fields, so changing assertions cannot hide an uncut old model.
fn owned_times(task: &TaskSnapshot) -> (UtcTimestamp, UtcTimestamp) {
    (task.created_at, task.updated_at)
}

fn owned_index_time(entry: &TaskContentIndexEntry) -> UtcTimestamp {
    entry.updated_at
}

fn decode(created: &str, updated: &str) -> TaskSnapshot {
    serde_json::from_value(snapshot(json!(created), json!(updated), false)).unwrap()
}

#[test]
fn task_time_serde_preserves_manual_and_catalogue_legacy_calendar_forms() {
    for (input, canonical) in [
        ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z"),
        (
            "1970-01-01T08:00:00.123400+08:00",
            "1970-01-01T00:00:00.123400Z",
        ),
        (
            "1970-01-01T00:59:59.999999999+01:00",
            "1969-12-31T23:59:59.999999999Z",
        ),
        (
            "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
            "2026-12-03T01:02:03Z",
        ),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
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
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
        (
            "2016-12-31T23:59:60.123456789999Z",
            "2016-12-31T23:59:60.123456789Z",
        ),
    ] {
        for catalogue in [false, true] {
            for field in ["created_at", "updated_at"] {
                let other = "1970-01-01T00:00:00Z";
                let mut original = snapshot(json!(other), json!(other), catalogue);
                original[field] = json!(input);
                let mut source = serde_json::to_string_pretty(&original).unwrap();
                source.push_str("\n\n");
                let untouched = source.as_bytes().to_vec();
                let task: TaskSnapshot = serde_json::from_str(&source).unwrap();
                let times = owned_times(&task);
                let time = if field == "created_at" {
                    times.0
                } else {
                    times.1
                };
                assert_eq!(time.to_utc_string(), canonical, "{field}: {input}");
                original[field] = json!(canonical);
                assert_eq!(
                    serde_json::to_value(&task).unwrap(),
                    original,
                    "all title/definition/pins/status/revision fields stay exact"
                );
                // This only observes a supplied immutable input buffer, not persisted SQL text.
                assert_eq!(source.as_bytes(), untouched);
            }
        }
    }
}

#[test]
fn task_time_autosi_preserves_both_field_precisions_without_rounding() {
    for (input, canonical, nanos) in [
        ("1970-01-01T00:00:01.000Z", "1970-01-01T00:00:01Z", 0),
        (
            "1970-01-01T00:00:01.001000000Z",
            "1970-01-01T00:00:01.001Z",
            1_000_000,
        ),
        (
            "1970-01-01T00:00:01.123400000Z",
            "1970-01-01T00:00:01.123400Z",
            123_400_000,
        ),
        (
            "1970-01-01T00:00:01.000000001Z",
            "1970-01-01T00:00:01.000000001Z",
            1,
        ),
    ] {
        let task = decode(input, input);
        let (created, updated) = owned_times(&task);
        assert_eq!(created, updated);
        assert_eq!(
            (created.unix_seconds(), created.subsec_nanoseconds()),
            (1, nanos)
        );
        assert_eq!(created.to_utc_string(), canonical);
        let wire = serde_json::to_value(task).unwrap();
        assert_eq!(wire["created_at"], canonical);
        assert_eq!(wire["updated_at"], canonical);
    }
}

#[test]
fn task_snapshot_and_outbox_equality_keeps_offsets_and_all_metadata_pins() {
    let stored = decode("1970-01-01T00:00:01.123400Z", "1970-01-01T00:00:01.123400Z");
    for equivalent in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        assert_eq!(stored, decode(equivalent, equivalent));
    }
    let mut changed = vec![stored.clone(); 5];
    changed[0].title.push('!');
    changed[1].input_refs.reverse();
    changed[2].status = TaskStatus::Ready;
    changed[3].revision = 3.try_into().unwrap();
    changed[4].definition = Some(serde_json::from_value(definition()).unwrap());
    for other in changed {
        assert_ne!(
            stored, other,
            "time equivalence does not erase Task metadata"
        );
    }
}

#[test]
fn task_snapshot_equality_never_flattens_either_raw_leap_field() {
    let ordinary = "1970-01-01T00:00:00Z";
    for field in ["created_at", "updated_at"] {
        let mut leap_json = snapshot(json!(ordinary), json!(ordinary), false);
        leap_json[field] = json!("2016-12-31T23:59:60.250Z");
        let mut next_json = leap_json.clone();
        next_json[field] = json!("2017-01-01T00:00:00.250Z");
        let leap: TaskSnapshot = serde_json::from_value(leap_json).unwrap();
        let next: TaskSnapshot = serde_json::from_value(next_json).unwrap();
        let time = |task: &TaskSnapshot| {
            let (created, updated) = owned_times(task);
            if field == "created_at" {
                created
            } else {
                updated
            }
        };
        let left = time(&leap);
        let right = time(&next);
        assert_eq!(
            (left.unix_seconds(), left.subsec_nanoseconds()),
            (1_483_228_799, 1_250_000_000)
        );
        assert_eq!(
            (right.unix_seconds(), right.subsec_nanoseconds()),
            (1_483_228_800, 250_000_000)
        );
        let flattened = |value: UtcTimestamp| {
            i128::from(value.unix_seconds()) * 1_000_000_000
                + i128::from(value.subsec_nanoseconds())
        };
        assert_eq!(flattened(left), flattened(right));
        assert_ne!(leap, next, "{field} is a raw value pin");
        assert!(left < right);
    }
}

#[test]
fn task_time_decode_adds_no_created_updated_chronology_rule() {
    let created = "+262142-12-31T23:59:59.999999999Z";
    let updated = "-262143-01-01T00:00:00Z";
    let task = decode(created, updated);
    let (left, right) = owned_times(&task);
    assert!(left > right);
    assert_eq!(
        serde_json::to_value(&task).unwrap(),
        snapshot(json!(created), json!(updated), false)
    );
}

#[test]
fn task_index_updated_at_is_the_same_owned_value_without_precision_loss() {
    let task = decode("1970-01-01T00:00:00Z", "2016-12-31T23:59:60.250000001Z");
    let entry = TaskContentIndexEntry {
        reference: task.reference,
        revision: task.revision,
        title: task.title.clone(),
        status: task.status,
        definition_ref: None,
        updated_at: task.updated_at,
        payload_items: task.input_refs.len(),
    };
    let time = owned_index_time(&entry);
    assert_eq!(time, owned_times(&task).1);
    assert_eq!(time.subsec_nanoseconds(), 1_250_000_001);
    assert_eq!(time.to_utc_string(), "2016-12-31T23:59:60.250000001Z");
}

#[test]
fn task_time_fields_keep_old_type_time_required_and_duplicate_rejection() {
    for field in ["created_at", "updated_at"] {
        let original = snapshot(
            json!("1970-01-01T00:00:00Z"),
            json!("1970-01-01T00:00:00Z"),
            false,
        );
        for invalid in [
            Value::Null,
            json!(0),
            json!(true),
            json!([]),
            json!({}),
            json!(""),
            json!("2026-02-30T00:00:00Z"),
            json!("2026-12-03T01:02:03"),
            json!("2026-12-03T01:02:03+24:00"),
            json!("2026-12-03T01:02:03. Z"),
            json!("2026-12-03T01:02:03,123Z"),
            json!("2026-12-03T01:02:03+00:00:01"),
            json!("-262144-12-31T23:59:59Z"),
            json!("+262143-01-01T00:00:00Z"),
            json!("1970-01-01T00:00:00Z trailing-data"),
        ] {
            let mut bad = original.clone();
            bad[field] = invalid;
            assert!(
                serde_json::from_value::<TaskSnapshot>(bad).is_err(),
                "invalid {field}"
            );
        }
        let mut missing = original.clone();
        missing.as_object_mut().unwrap().remove(field);
        assert!(serde_json::from_value::<TaskSnapshot>(missing).is_err());
        let source = serde_json::to_string(&original).unwrap();
        let duplicate = source.replacen(
            &format!("\"{field}\":"),
            &format!("\"{field}\":\"1970-01-01T00:00:00Z\",\"{field}\":"),
            1,
        );
        assert!(serde_json::from_str::<TaskSnapshot>(&duplicate).is_err());
    }
    let mut unknown = snapshot(
        json!("1970-01-01T00:00:00Z"),
        json!("1970-01-01T00:00:00Z"),
        false,
    );
    unknown["trusted_timestamp"] = json!(true);
    assert!(serde_json::from_value::<TaskSnapshot>(unknown).is_err());
}

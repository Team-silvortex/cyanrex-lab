//! ArtifactRevision's owned-time cutover, with literal historical JSON expectations.
//! Pure serde/value checks only: no storage, SQL readback, authorization or data rewrite is tested.
use cyanrex_engine::{models::collaboration::ArtifactRevision, timestamp::UtcTimestamp};
use serde_json::{json, Value};

fn snapshot(timestamp: Value) -> Value {
    json!({
        "schema_version": 1,
        "reference": {
            "workspace": {
                "authority_id": "00000000-0000-4000-8000-000000000001",
                "workspace_id": "00000000-0000-4000-8000-000000000002"
            },
            "artifact_id": "00000000-0000-4000-8000-000000000003",
            "revision_id": "00000000-0000-4000-8000-000000000004",
            "sha256": "a".repeat(64)
        },
        "owner": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "principal_id": "00000000-0000-4000-8000-000000000005"
        },
        "sequence": 1,
        "parent": null,
        "kind": "example.document",
        "title": "Collaborative notes, not executable evidence",
        "media_type": "text/plain",
        "byte_length": 4,
        "created_at": timestamp
    })
}

// Deliberate compile RED until the actual public model field is project-owned.
fn owned_created_at(revision: &ArtifactRevision) -> UtcTimestamp {
    revision.created_at
}

fn decode(timestamp: &str) -> ArtifactRevision {
    serde_json::from_value(snapshot(json!(timestamp))).unwrap()
}

#[test]
fn artifact_timestamp_serde_keeps_literal_legacy_calendar_and_offset_spellings() {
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
        let mut source = serde_json::to_string_pretty(&snapshot(json!(input))).unwrap();
        source.push_str("\n\n");
        let original = source.as_bytes().to_vec();
        let revision: ArtifactRevision = serde_json::from_str(&source).unwrap();
        assert_eq!(
            owned_created_at(&revision).to_utc_string(),
            canonical,
            "{input}"
        );
        assert_eq!(
            serde_json::to_value(&revision).unwrap(),
            snapshot(json!(canonical)),
            "all non-time metadata must remain unchanged: {input}"
        );
        // Merely preserve this supplied buffer; this assertion is not persisted-storage evidence.
        assert_eq!(source.as_bytes(), original);
    }
}

#[test]
fn artifact_timestamp_autosi_keeps_zero_three_six_and_nine_digits() {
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
        let revision = decode(input);
        let time = owned_created_at(&revision);
        assert_eq!(time.unix_seconds(), 1);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), canonical);
        assert_eq!(
            serde_json::to_value(&revision).unwrap()["created_at"],
            canonical
        );
    }
}

#[test]
fn artifact_snapshot_and_outbox_value_equality_keeps_equivalent_offsets() {
    // These are the actual derived model comparisons used by the storage reader, not a new
    // rule accepting raw SQL text or skipping its existing snapshot/outbox identity checks.
    let stored = decode("1970-01-01T00:00:01.123400Z");
    for equivalent in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        let event = decode(equivalent);
        assert_eq!(stored, event);
        assert_eq!(owned_created_at(&stored), owned_created_at(&event));
    }
    let mut different = stored.clone();
    different.title.push('!');
    assert_ne!(
        stored, different,
        "time equivalence does not ignore other metadata"
    );
}

#[test]
fn artifact_snapshot_and_outbox_equality_never_flattens_a_raw_leap_claim() {
    let leap = decode("2016-12-31T23:59:60.250Z");
    let next = decode("2017-01-01T00:00:00.250Z");
    let left = owned_created_at(&leap);
    let right = owned_created_at(&next);
    assert_eq!(left.unix_seconds(), 1_483_228_799);
    assert_eq!(left.subsec_nanoseconds(), 1_250_000_000);
    assert_eq!(right.unix_seconds(), 1_483_228_800);
    assert_eq!(right.subsec_nanoseconds(), 250_000_000);
    let flattened = |value: UtcTimestamp| {
        i128::from(value.unix_seconds()) * 1_000_000_000 + i128::from(value.subsec_nanoseconds())
    };
    assert_eq!(flattened(left), flattened(right));
    assert_ne!(leap, next, "the reader must still detect unequal metadata");
    assert!(left < right);
    assert_eq!(
        serde_json::to_value(&leap).unwrap()["created_at"],
        "2016-12-31T23:59:60.250Z"
    );
}

#[test]
fn artifact_timestamp_rejects_old_invalid_time_values_and_wrong_json_types() {
    for invalid in [
        Value::Null,
        json!(0),
        json!(true),
        json!([]),
        json!({"time": "1970-01-01T00:00:00Z"}),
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
        assert!(
            serde_json::from_value::<ArtifactRevision>(snapshot(invalid.clone())).is_err(),
            "old invalid created_at must remain rejected: {invalid}"
        );
    }
}

#[test]
fn artifact_timestamp_cutover_keeps_required_field_and_deny_unknown_fields_boundaries() {
    let mut missing = snapshot(json!("1970-01-01T00:00:00Z"));
    missing.as_object_mut().unwrap().remove("created_at");
    assert!(serde_json::from_value::<ArtifactRevision>(missing).is_err());

    let mut unknown = snapshot(json!("1970-01-01T00:00:00Z"));
    unknown["trusted_timestamp"] = json!(true);
    assert!(serde_json::from_value::<ArtifactRevision>(unknown).is_err());

    let source = serde_json::to_string(&snapshot(json!("1970-01-01T00:00:00Z"))).unwrap();
    let duplicate = source.replacen(
        "\"created_at\":",
        "\"created_at\":\"1970-01-01T00:00:00Z\",\"created_at\":",
        1,
    );
    assert!(serde_json::from_str::<ArtifactRevision>(&duplicate).is_err());
}

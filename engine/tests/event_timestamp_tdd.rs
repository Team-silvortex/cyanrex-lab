//! Prepared EventEnvelope timestamp compatibility, using literal old JSON expectations.
//! Pure serde/values only: no EventBus, SQL, recording clock, authenticated audit or migration.
use cyanrex_engine::{models::collaboration::EventEnvelope, timestamp::UtcTimestamp};
use serde_json::{json, Value};

fn workspace() -> Value {
    json!({
        "authority_id": "00000000-0000-4000-8000-000000000001",
        "workspace_id": "00000000-0000-4000-8000-000000000002"
    })
}

fn envelope(occurred: Value, recorded: Value) -> Value {
    json!({
        "schema_version": 1,
        "event_id": "00000000-0000-4000-8000-000000000003",
        "workspace": workspace(),
        "aggregate": {"kind": "artifact", "id": "00000000-0000-4000-8000-000000000004"},
        "aggregate_revision": 2,
        "actor": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "principal_id": "00000000-0000-4000-8000-000000000005"
        },
        "event_type": "example.document.revision_recorded",
        "occurred_at": occurred,
        "recorded_at": recorded,
        "correlation_id": "00000000-0000-4000-8000-000000000006",
        "causation_id": "00000000-0000-4000-8000-000000000007",
        "payload_ref": {
            "workspace": workspace(),
            "artifact_id": "00000000-0000-4000-8000-000000000004",
            "revision_id": "00000000-0000-4000-8000-000000000008",
            "sha256": "a".repeat(64)
        }
    })
}

// Deliberate compile RED until both actual public model fields use the owned UTC type.
fn owned_times(event: &EventEnvelope) -> (Option<UtcTimestamp>, UtcTimestamp) {
    (event.occurred_at, event.recorded_at)
}

fn decode(occurred: &str, recorded: &str) -> EventEnvelope {
    serde_json::from_value(envelope(json!(occurred), json!(recorded))).unwrap()
}

#[test]
fn prepared_event_time_serde_keeps_literal_legacy_forms_for_both_fields() {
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
        for field in ["occurred_at", "recorded_at"] {
            let other = "1970-01-01T00:00:00Z";
            let mut original = envelope(json!(other), json!(other));
            original[field] = json!(input);
            let mut source = serde_json::to_string_pretty(&original).unwrap();
            source.push_str("\n\n");
            let untouched = source.as_bytes().to_vec();
            let event: EventEnvelope = serde_json::from_str(&source).unwrap();
            let (occurred, recorded) = owned_times(&event);
            let time = if field == "occurred_at" {
                occurred.unwrap()
            } else {
                recorded
            };
            assert_eq!(time.to_utc_string(), canonical, "{field}: {input}");
            original[field] = json!(canonical);
            assert_eq!(
                serde_json::to_value(&event).unwrap(),
                original,
                "all non-time envelope pins must remain exact"
            );
            // This immutable caller buffer is not a persisted-store rewrite assertion.
            assert_eq!(source.as_bytes(), untouched);
        }
    }
}

#[test]
fn prepared_event_time_autosi_keeps_zero_three_six_and_nine_digits() {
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
        let event = decode(input, input);
        let (occurred, recorded) = owned_times(&event);
        assert_eq!(occurred, Some(recorded));
        assert_eq!(
            (recorded.unix_seconds(), recorded.subsec_nanoseconds()),
            (1, nanos)
        );
        assert_eq!(recorded.to_utc_string(), canonical);
        let wire = serde_json::to_value(event).unwrap();
        assert_eq!(wire["occurred_at"], canonical);
        assert_eq!(wire["recorded_at"], canonical);
    }
}

#[test]
fn prepared_event_time_equality_keeps_equivalent_offsets_and_other_envelope_pins() {
    let stored = decode("1970-01-01T00:00:01.123400Z", "1970-01-01T00:00:01.123400Z");
    for equivalent in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        assert_eq!(stored, decode(equivalent, equivalent));
    }
    let mut changed = vec![stored.clone(); 7];
    changed[0].event_id = "00000000-0000-4000-8000-000000000009".parse().unwrap();
    changed[1].aggregate_revision = 3.try_into().unwrap();
    changed[2].actor = None;
    changed[3].payload_ref = None;
    changed[4].causation_id = None;
    changed[5].event_type = "example.document.other_fact".parse().unwrap();
    changed[6].correlation_id = "00000000-0000-4000-8000-000000000009".parse().unwrap();
    for event in changed {
        assert_ne!(
            stored, event,
            "time equivalence cannot erase envelope metadata"
        );
    }
}

#[test]
fn prepared_event_time_equality_never_flattens_either_raw_leap_field() {
    let ordinary = "1970-01-01T00:00:00Z";
    for field in ["occurred_at", "recorded_at"] {
        let mut leap_json = envelope(json!(ordinary), json!(ordinary));
        leap_json[field] = json!("2016-12-31T23:59:60.250Z");
        let mut next_json = leap_json.clone();
        next_json[field] = json!("2017-01-01T00:00:00.250Z");
        let leap: EventEnvelope = serde_json::from_value(leap_json).unwrap();
        let next: EventEnvelope = serde_json::from_value(next_json).unwrap();
        let time = |event: &EventEnvelope| {
            let (occurred, recorded) = owned_times(event);
            if field == "occurred_at" {
                occurred.unwrap()
            } else {
                recorded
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
        assert_ne!(leap, next, "{field} must remain an independent raw value");
        assert!(left < right);
    }
}

#[test]
fn prepared_event_unknown_facts_stay_none_and_serialize_as_explicit_null() {
    for omitted in [false, true] {
        let mut source = envelope(json!("2016-12-31T23:59:60Z"), json!("1970-01-01T00:00:00Z"));
        for field in ["occurred_at", "actor", "causation_id", "payload_ref"] {
            if omitted {
                source.as_object_mut().unwrap().remove(field);
            } else {
                source[field] = Value::Null;
            }
        }
        let event: EventEnvelope = serde_json::from_value(source.clone()).unwrap();
        assert_eq!(owned_times(&event).0, None);
        assert!(
            event.actor.is_none() && event.causation_id.is_none() && event.payload_ref.is_none()
        );
        assert_eq!(owned_times(&event).1.unix_seconds(), 0);
        for field in ["occurred_at", "actor", "causation_id", "payload_ref"] {
            source[field] = Value::Null;
        }
        assert_eq!(serde_json::to_value(event).unwrap(), source);
    }
}

#[test]
fn prepared_event_time_decode_invents_neither_recorded_time_nor_chronology() {
    let occurred = "+262142-12-31T23:59:59.999999999Z";
    let recorded = "-262143-01-01T00:00:00Z";
    let event = decode(occurred, recorded);
    let (left, right) = owned_times(&event);
    assert!(left.unwrap() > right);
    assert_eq!(
        serde_json::to_value(event).unwrap(),
        envelope(json!(occurred), json!(recorded))
    );
    let mut missing = envelope(Value::Null, json!("1970-01-01T00:00:00Z"));
    missing.as_object_mut().unwrap().remove("recorded_at");
    assert!(
        serde_json::from_value::<EventEnvelope>(missing).is_err(),
        "the recorder must supply recorded_at"
    );
    assert!(serde_json::from_value::<EventEnvelope>(envelope(Value::Null, Value::Null)).is_err());
}

#[test]
fn prepared_event_time_fields_keep_invalid_type_time_duplicate_and_unknown_rejection() {
    for field in ["occurred_at", "recorded_at"] {
        let original = envelope(json!("1970-01-01T00:00:00Z"), json!("1970-01-01T00:00:00Z"));
        for invalid in [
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
                serde_json::from_value::<EventEnvelope>(bad).is_err(),
                "invalid {field}"
            );
        }
        let source = serde_json::to_string(&original).unwrap();
        let duplicate = source.replacen(
            &format!("\"{field}\":"),
            &format!("\"{field}\":\"1970-01-01T00:00:00Z\",\"{field}\":"),
            1,
        );
        assert!(serde_json::from_str::<EventEnvelope>(&duplicate).is_err());
        let duplicate_null = source.replacen(
            &format!("\"{field}\":"),
            &format!("\"{field}\":null,\"{field}\":"),
            1,
        );
        assert!(serde_json::from_str::<EventEnvelope>(&duplicate_null).is_err());
    }
    let mut unknown = envelope(Value::Null, json!("1970-01-01T00:00:00Z"));
    unknown["trusted_timestamp"] = json!(true);
    assert!(serde_json::from_value::<EventEnvelope>(unknown).is_err());
}

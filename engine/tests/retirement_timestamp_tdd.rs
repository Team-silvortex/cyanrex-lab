//! Literal legacy StoredLegacyIdentity JSON, frozen before the retirement field cutover.
//! Pure serde/value coverage, not SQL decoding, persisted rewrites, retirement authority or clocks.
use cyanrex_engine::{
    services::collaboration_identity_store::StoredLegacyIdentity, timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn snapshot(retired_at: Value) -> Value {
    json!({
        "binding": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "username": "synthetic-student",
            "principal_id": "00000000-0000-4000-8000-000000000003"
        },
        "account_id": "00000000-0000-4000-8000-000000000004",
        "principal": {
            "reference": {
                "authority_id": "00000000-0000-4000-8000-000000000001",
                "principal_id": "00000000-0000-4000-8000-000000000003"
            },
            "kind": "human",
            "display_name": "Synthetic retired identity, not a Session",
            "status": "disabled"
        },
        "retired_at": retired_at
    })
}

fn decode(timestamp: &str) -> StoredLegacyIdentity {
    serde_json::from_value(snapshot(json!(timestamp))).unwrap()
}

// Added only after the literal serde corpus passed on the old field's implementation.
// Both the actual field and an actual constructor must cut over, not only a source spelling.
fn owned_retirement(identity: &StoredLegacyIdentity) -> Option<UtcTimestamp> {
    identity.retired_at
}

#[test]
fn retirement_public_optional_field_and_constructor_are_owned_without_losing_nanoseconds() {
    let template = decode("2000-01-01T00:00:00Z");
    let time = UtcTimestamp::parse_wire("2000-01-01T00:00:00.000000001Z").unwrap();
    let identity = StoredLegacyIdentity {
        retired_at: Some(time),
        ..template
    };
    assert_eq!(owned_retirement(&identity), Some(time));
    assert_eq!(
        serde_json::to_value(identity).unwrap(),
        snapshot(json!("2000-01-01T00:00:00.000000001Z"))
    );
    let active: StoredLegacyIdentity = serde_json::from_value(snapshot(Value::Null)).unwrap();
    assert_eq!(owned_retirement(&active), None);
}

#[test]
fn retirement_legacy_missing_and_null_remain_none_and_serialize_explicit_null() {
    let explicit: StoredLegacyIdentity = serde_json::from_value(snapshot(Value::Null)).unwrap();
    let mut omitted = snapshot(Value::Null);
    omitted.as_object_mut().unwrap().remove("retired_at");
    let absent: StoredLegacyIdentity = serde_json::from_value(omitted).unwrap();
    assert!(explicit.retired_at.is_none());
    assert!(absent.retired_at.is_none());
    assert_eq!(explicit, absent);
    for identity in [explicit, absent] {
        assert_eq!(
            serde_json::to_value(identity).unwrap(),
            snapshot(Value::Null)
        );
    }
}

#[test]
fn retirement_legacy_json_keeps_literal_calendar_offsets_leaps_and_full_range() {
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
        let identity = decode(input);
        assert_eq!(
            serde_json::to_value(identity).unwrap(),
            snapshot(json!(canonical)),
            "only the legacy timestamp spelling may normalize: {input}"
        );
    }
}

#[test]
fn retirement_legacy_json_autosi_keeps_zero_three_six_and_nine_digits() {
    for (input, canonical) in [
        ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
        ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
        (
            "1970-01-01T00:00:01.123400000Z",
            "1970-01-01T00:00:01.123400Z",
        ),
        (
            "1970-01-01T00:00:01.000000001Z",
            "1970-01-01T00:00:01.000000001Z",
        ),
    ] {
        assert_eq!(
            serde_json::to_value(decode(input)).unwrap(),
            snapshot(json!(canonical))
        );
    }
}

#[test]
fn retirement_legacy_whole_value_equality_preserves_identity_metadata_and_raw_leaps() {
    let original = decode("1970-01-01T00:00:01.123400Z");
    for same in [
        "1970-01-01T01:00:01.123400+01:00",
        "1969-12-31T23:00:01.123400-01:00",
        "1970-1-1T0:0:1.1234UTC",
    ] {
        assert_eq!(original, decode(same));
    }
    let mut changed = vec![original.clone(); 4];
    changed[0].binding.username = "another-student".parse().unwrap();
    changed[1].account_id = "00000000-0000-4000-8000-000000000005".parse().unwrap();
    changed[2].principal.display_name.push('!');
    changed[3].retired_at = None;
    for identity in changed {
        assert_ne!(
            original, identity,
            "time equivalence never erases identity fields"
        );
    }
    let leap = decode("2016-12-31T23:59:60.250Z");
    let next = decode("2017-01-01T00:00:00.250Z");
    assert_ne!(
        leap, next,
        "raw leap seconds are not flattened into the next minute"
    );
    assert_eq!(
        serde_json::to_value(leap).unwrap(),
        snapshot(json!("2016-12-31T23:59:60.250Z"))
    );
}

#[test]
fn retirement_legacy_json_rejects_invalid_timestamps_and_wrong_nonnull_types() {
    for invalid in [
        json!(0),
        json!(true),
        json!([]),
        json!({"time": "1970-01-01T00:00:00Z"}),
        json!(""),
        json!("1970-01-01"),
        json!("2026-02-30T00:00:00Z"),
        json!("1970-01-01T00:00:61Z"),
        json!("1970-01-01T00:00:00+24:00"),
        json!("-262144-01-01T00:00:00Z"),
        json!("+262143-01-01T00:00:00Z"),
    ] {
        assert!(
            serde_json::from_value::<StoredLegacyIdentity>(snapshot(invalid.clone())).is_err(),
            "{invalid}"
        );
    }
}

#[test]
fn retirement_legacy_json_keeps_required_unknown_and_duplicate_field_rejection() {
    for required in ["binding", "account_id", "principal"] {
        let mut missing = snapshot(Value::Null);
        missing.as_object_mut().unwrap().remove(required);
        assert!(
            serde_json::from_value::<StoredLegacyIdentity>(missing).is_err(),
            "{required}"
        );
    }
    let mut unknown = snapshot(Value::Null);
    unknown["future_retirement_authority"] = json!(true);
    assert!(serde_json::from_value::<StoredLegacyIdentity>(unknown).is_err());
    let source = serde_json::to_string(&snapshot(Value::Null)).unwrap();
    for duplicate in [
        r#""retired_at":null"#,
        r#""retired_at":"1970-01-01T00:00:00Z""#,
    ] {
        let raw = format!("{{{duplicate},{}", &source[1..]);
        assert!(
            serde_json::from_str::<StoredLegacyIdentity>(&raw).is_err(),
            "duplicate retired_at must not be collapsed by a Value map"
        );
    }
    let duplicate_account = format!(
        r#"{{"account_id":"00000000-0000-4000-8000-000000000004",{}"#,
        &source[1..]
    );
    assert!(serde_json::from_str::<StoredLegacyIdentity>(&duplicate_account).is_err());
}

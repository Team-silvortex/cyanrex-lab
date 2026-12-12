//! T0 migration oracle: exercise the original synthetic Chrono 0.4.45 expectations
//! directly against the project-owned UTC type and its consumers.
//! No network, wall-clock reads, database, production data or automatic migration is involved.
use cyanrex_engine::models::{collaboration::TaskSnapshot, script::UserScript};
use cyanrex_engine::timestamp::{TimestampSpan, UtcTimestamp};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, UNIX_EPOCH};

// Exercise the existing release parsers, rather than recreating their date/shape validation.
// The wrappers expose only private timestamp helpers inside this test compilation unit.
#[allow(dead_code)]
#[path = "../src/bin/cyanrex-release/evidence_output.rs"]
mod evidence_output;
#[allow(dead_code)]
#[path = "../src/bin/cyanrex-release/release_archive.rs"]
mod release_archive;
#[allow(dead_code)]
#[path = "../src/bin/cyanrex-release/strict_json.rs"]
mod strict_json;

#[allow(dead_code)]
mod release_metadata {
    include!("../src/bin/cyanrex-release/release_metadata.rs");

    pub(super) fn parse_time(value: &Value) -> Result<UtcTimestamp, String> {
        parse_timestamp(value, "synthetic createdAt")
    }
}

#[allow(dead_code)]
mod release_evidence {
    include!("../src/bin/cyanrex-release/evidence.rs");

    pub(super) fn validate_time(value: &Value) -> Result<(), String> {
        timestamp(value, "synthetic evidence time")
    }
}

fn instant(text: &str) -> UtcTimestamp {
    serde_json::from_value(json!(text)).unwrap()
}

// The new public value exposes the two raw parts separately. Check their old integer
// projections, including floor semantics before 1970 and collisions across leap seconds.
fn nanos_i64(value: UtcTimestamp) -> Option<i64> {
    let nanos =
        i128::from(value.unix_seconds()) * 1_000_000_000 + i128::from(value.subsec_nanoseconds());
    nanos.try_into().ok()
}

fn millis(value: UtcTimestamp) -> i64 {
    value.unix_seconds() * 1000 + i64::from(value.subsec_nanoseconds() / 1_000_000)
}

fn micros(value: UtcTimestamp) -> i64 {
    value.unix_seconds() * 1_000_000 + i64::from(value.subsec_nanoseconds() / 1000)
}

fn wire(value: impl Serialize) -> String {
    serde_json::to_value(value)
        .unwrap()
        .as_str()
        .unwrap()
        .to_owned()
}

#[test]
fn utc_serde_autosi_keeps_zero_three_six_or_nine_fraction_digits() {
    for (nanoseconds, expected) in [
        (0, "1970-01-01T00:00:01Z"),
        (1_000_000, "1970-01-01T00:00:01.001Z"),
        (100_000_000, "1970-01-01T00:00:01.100Z"),
        (123_400_000, "1970-01-01T00:00:01.123400Z"),
        (100_000, "1970-01-01T00:00:01.000100Z"),
        (1, "1970-01-01T00:00:01.000000001Z"),
        (123_456_789, "1970-01-01T00:00:01.123456789Z"),
    ] {
        let value = UtcTimestamp::from_unix_parts(1, nanoseconds).unwrap();
        assert_eq!(wire(value), expected);
        assert_eq!(instant(expected), value);
    }
}

#[test]
fn utc_serde_normalizes_offsets_without_losing_the_instant_or_precision() {
    for (source, expected, seconds, nanoseconds) in [
        ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z", 1, 0),
        ("1969-12-31T23:00:01-01:00", "1970-01-01T00:00:01Z", 1, 0),
        (
            "1970-01-01T00:00:00.100+00:00",
            "1970-01-01T00:00:00.100Z",
            0,
            100_000_000,
        ),
        (
            "1970-01-01T08:00:00.123400+08:00",
            "1970-01-01T00:00:00.123400Z",
            0,
            123_400_000,
        ),
        (
            "1970-01-01T00:59:59.999999999+01:00",
            "1969-12-31T23:59:59.999999999Z",
            -1,
            999_999_999,
        ),
    ] {
        let value = instant(source);
        assert_eq!(wire(value), expected, "{source}");
        assert_eq!(value.unix_seconds(), seconds, "{source}");
        assert_eq!(value.subsec_nanoseconds(), nanoseconds, "{source}");
    }
}

#[test]
fn existing_utc_json_parser_acceptance_is_not_silently_tightened() {
    // These are old serde/FromStr rules, not the stricter evidence timestamp grammar.
    for (source, expected) in [
        ("2026-12-03t01:02:03z", "2026-12-03T01:02:03Z"),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        ("2026-12-03T01:02:03Z\n", "2026-12-03T01:02:03Z"),
        ("2026- 12- 03T 01: 02: 03Z", "2026-12-03T01:02:03Z"),
        ("2026-12-03 01:02:03Z", "2026-12-03T01:02:03Z"),
        ("2026-12-03T01:02:03 uTc", "2026-12-03T01:02:03Z"),
        ("2026-12-03T09:02:03+0800", "2026-12-03T01:02:03Z"),
        (
            "\u{2003}2026-12-03T01:02:03Z\u{2003}",
            "2026-12-03T01:02:03Z",
        ),
        (
            "2026-\u{2003}12-\u{2003}03T\u{2003}01:\u{2003}02:\u{2003}03Z\u{a0}",
            "2026-12-03T01:02:03Z",
        ),
        (
            "2026-12-03T01:02:03.1234567899Z",
            "2026-12-03T01:02:03.123456789Z",
        ),
    ] {
        assert_eq!(wire(instant(source)), expected, "{source:?}");
    }
}

#[test]
fn negative_epoch_rounding_uses_floor_seconds_and_nonnegative_subseconds() {
    for (value, expected, seconds, subsecond, nanos, expected_micros) in [
        (
            UtcTimestamp::from_unix_parts(-1, 999_999_999).unwrap(),
            "1969-12-31T23:59:59.999999999Z",
            -1,
            999_999_999,
            -1,
            -1,
        ),
        (
            UtcTimestamp::try_from(UNIX_EPOCH - Duration::from_millis(1)).unwrap(),
            "1969-12-31T23:59:59.999Z",
            -1,
            999_000_000,
            -1_000_000,
            -1_000,
        ),
        (
            UtcTimestamp::try_from(UNIX_EPOCH - Duration::from_micros(1)).unwrap(),
            "1969-12-31T23:59:59.999999Z",
            -1,
            999_999_000,
            -1_000,
            -1,
        ),
    ] {
        assert_eq!(wire(value), expected);
        assert_eq!(value.unix_seconds(), seconds);
        assert_eq!(value.subsec_nanoseconds(), subsecond);
        assert_eq!(nanos_i64(value), Some(nanos));
        assert_eq!(millis(value), -1);
        assert_eq!(micros(value), expected_micros);
    }
}

#[test]
fn extended_years_and_full_utc_bounds_remain_representable() {
    for source in [
        "0000-01-01T00:00:00Z",
        "9999-12-31T23:59:59Z",
        "+10000-01-01T00:00:00Z",
        "-0001-01-01T00:00:00Z",
        "-4712-01-01T00:00:00Z",
        "-262143-01-01T00:00:00Z",
        "+262142-12-31T23:59:59.999999Z",
        "+262142-12-31T23:59:59.999999999Z",
    ] {
        assert_eq!(wire(instant(source)), source);
    }
    assert_eq!(wire(UtcTimestamp::MIN), "-262143-01-01T00:00:00Z");
    assert_eq!(wire(UtcTimestamp::MAX), "+262142-12-31T23:59:59.999999999Z");
    assert_eq!(UtcTimestamp::MIN.unix_seconds(), -8_334_601_228_800);
    assert_eq!(UtcTimestamp::MAX.unix_seconds(), 8_210_266_876_799);
    assert_eq!(nanos_i64(UtcTimestamp::MIN), None);
    assert_eq!(nanos_i64(UtcTimestamp::MAX), None);
    assert_eq!(
        UtcTimestamp::MIN.checked_sub(TimestampSpan::nanoseconds(1)),
        None
    );
    assert_eq!(
        UtcTimestamp::MAX.checked_add(TimestampSpan::nanoseconds(1)),
        None
    );
    for source in ["-262144-12-31T23:59:59Z", "+262143-01-01T00:00:00Z"] {
        assert!(serde_json::from_value::<UtcTimestamp>(json!(source)).is_err());
    }
}

#[test]
fn nanosecond_integer_boundaries_are_narrower_than_valid_calendar_dates() {
    for (text, expected) in [
        ("1677-09-21T00:12:43.145224192Z", Some(i64::MIN)),
        ("2262-04-11T23:47:16.854775807Z", Some(i64::MAX)),
        ("1677-09-21T00:12:43.145224191Z", None),
        ("2262-04-11T23:47:16.854775808Z", None),
    ] {
        let value = instant(text);
        assert_eq!(wire(value), text);
        assert_eq!(nanos_i64(value), expected, "{text}");
    }
}

#[test]
fn leap_second_wire_and_constructor_retain_the_extra_second() {
    let leap = instant("2016-12-31T23:59:60.250Z");
    assert_eq!(wire(leap), "2016-12-31T23:59:60.250Z");
    assert_eq!(leap.unix_seconds(), 1_483_228_799);
    assert_eq!(leap.subsec_nanoseconds(), 1_250_000_000);
    assert_eq!(millis(leap), 1_483_228_800_250);
    assert_eq!(nanos_i64(leap), Some(1_483_228_800_250_000_000));
    assert_eq!(
        UtcTimestamp::from_unix_parts(1_483_228_799, 1_250_000_000),
        Some(leap)
    );
    assert_eq!(
        UtcTimestamp::from_unix_parts(1_483_228_800, 1_250_000_000),
        None
    );
    assert_eq!(
        UtcTimestamp::from_unix_parts(1_483_228_799, 2_000_000_000),
        None
    );
    assert_eq!(
        wire(instant("2017-01-01T00:59:60.250+01:00")),
        "2016-12-31T23:59:60.250Z"
    );
    // Chrono represents minute-boundary leap claims, not a historical leap-second registry.
    assert_eq!(
        wire(instant("2016-12-31T12:34:60.250Z")),
        "2016-12-31T12:34:60.250Z"
    );
}

#[test]
fn leap_second_order_is_not_replaceable_with_a_posix_nanosecond_integer() {
    let before = instant("2016-12-31T23:59:59.999999999Z");
    let leap = instant("2016-12-31T23:59:60.250Z");
    let midnight = instant("2017-01-01T00:00:00Z");
    let same_posix_nanos = instant("2017-01-01T00:00:00.250Z");
    assert!(before < leap && leap < midnight && midnight < same_posix_nanos);
    assert_ne!(leap, same_posix_nanos);
    assert_eq!(nanos_i64(leap), Some(1_483_228_800_250_000_000));
    assert_eq!(nanos_i64(same_posix_nanos), Some(1_483_228_800_250_000_000));
    // Freeze the old non-injective semantics, including its counterintuitive cross-day result.
    assert_eq!((midnight - leap).num_nanoseconds(), Some(-250_000_000));
    assert_eq!((same_posix_nanos - leap).num_nanoseconds(), Some(0));
}

#[test]
fn leap_second_arithmetic_preserves_fractional_motion_but_is_not_associative() {
    let leap = instant("2016-12-31T23:59:60.250Z");
    for (delta, expected) in [
        (
            TimestampSpan::nanoseconds(1),
            "2016-12-31T23:59:60.250000001Z",
        ),
        (TimestampSpan::milliseconds(500), "2016-12-31T23:59:60.750Z"),
        (TimestampSpan::seconds(1), "2017-01-01T00:00:00.250Z"),
        (TimestampSpan::seconds(-1), "2016-12-31T23:59:59.250Z"),
    ] {
        assert_eq!(wire(leap.checked_add(delta).unwrap()), expected);
    }
    let round_trip = (leap + TimestampSpan::seconds(1)) - TimestampSpan::seconds(1);
    assert_eq!(wire(round_trip), "2016-12-31T23:59:59.250Z");
    assert_ne!(round_trip, leap);
    assert_eq!(
        wire(instant("2016-12-31T23:59:60.999999999Z") + TimestampSpan::nanoseconds(1)),
        "2017-01-01T00:00:00Z"
    );
}

#[test]
fn old_local_script_json_keeps_leap_seconds_and_offset_normalization() {
    let source = r#"{"id":"synthetic-script","username":"synthetic-owner","title":"text payload","script":"not executable evidence","created_at":"2016-12-31T23:59:60.250Z","updated_at":"1970-01-01T01:00:01.123400+01:00"}"#;
    let record: UserScript = serde_json::from_str(source).unwrap();
    assert_eq!(record.created_at.subsec_nanoseconds(), 1_250_000_000);
    let expected = json!({
        "id": "synthetic-script", "username": "synthetic-owner", "title": "text payload",
        "script": "not executable evidence", "created_at": "2016-12-31T23:59:60.250Z",
        "updated_at": "1970-01-01T00:00:01.123400Z"
    });
    assert_eq!(serde_json::to_value(record).unwrap(), expected);
}

#[test]
fn old_task_snapshot_json_keeps_extended_years_without_a_storage_rewrite() {
    let source = json!({
        "schema_version": 1,
        "reference": {"workspace": {
            "authority_id": "00000000-0000-4000-8000-000000000001",
            "workspace_id": "00000000-0000-4000-8000-000000000002"
        }, "task_id": "00000000-0000-4000-8000-000000000003"},
        "owner": {"authority_id": "00000000-0000-4000-8000-000000000001",
            "principal_id": "00000000-0000-4000-8000-000000000004"},
        "title": "synthetic manual work", "definition": null, "input_refs": [],
        "status": "draft", "revision": 1, "created_at": "-4712-01-01T00:00:00Z",
        "updated_at": "+262142-12-31T23:59:59.999999Z"
    });
    let record: TaskSnapshot = serde_json::from_value(source.clone()).unwrap();
    assert!(record.created_at < record.updated_at);
    assert_eq!(serde_json::to_value(record).unwrap(), source);
}

#[test]
fn optional_old_json_timestamps_preserve_null_and_present_values() {
    #[derive(Debug, Serialize, Deserialize)]
    struct Record {
        occurred_at: Option<UtcTimestamp>,
        recorded_at: UtcTimestamp,
    }
    for occurred_at in [Value::Null, json!("2016-12-31T23:59:60Z")] {
        let source = json!({"occurred_at": occurred_at, "recorded_at": "1970-01-01T00:00:00Z"});
        let record: Record = serde_json::from_value(source.clone()).unwrap();
        assert_eq!(serde_json::to_value(record).unwrap(), source);
    }
    for invalid in [
        Value::Null,
        json!(0),
        json!([]),
        json!({}),
        json!(""),
        json!("2026-02-30T00:00:00Z"),
        json!("2026-12-03T01:02:03"),
        json!("2026-12-03T01:02:61Z"),
        json!("+262143-01-01T00:00:00Z"),
    ] {
        assert!(
            serde_json::from_value::<UtcTimestamp>(invalid.clone()).is_err(),
            "{invalid}"
        );
    }
}

#[test]
fn release_archive_calendar_and_syntax_failures_keep_distinct_errors() {
    let source = "cyanrex-lab-0.6.9-20261203-010203.tar.gz";
    let archive = release_archive::parse_archive_name(source).unwrap();
    assert_eq!(archive.package_root, "cyanrex-lab-0.6.9-20261203-010203");
    assert_eq!(archive.version, "0.6.9");
    assert_eq!(wire(archive.timestamp), "2026-12-03T01:02:03Z");
    let leap =
        release_archive::parse_archive_name("cyanrex-lab-0.6.9-20161231-235960.tar.gz").unwrap();
    assert_eq!(wire(leap.timestamp), "2016-12-31T23:59:60Z");
    for source in [
        "cyanrex-lab-0.6.9-20260230-010203.tar.gz",
        "cyanrex-lab-0.6.9-20261203-240000.tar.gz",
        "cyanrex-lab-0.6.9-20261203-010261.tar.gz",
    ] {
        assert_eq!(
            release_archive::parse_archive_name(source).err().as_deref(),
            Some("candidate archive timestamp is invalid")
        );
    }
    for source in [
        "cyanrex-lab-0.6.9-20261203-010203.001.tar.gz",
        "cyanrex-lab-0.6.9-20261203-010203Z.tar.gz",
        "cyanrex-lab-0.6.9-2026123-010203.tar.gz",
        "cyanrex-lab-0.6.9-20261203-010203.tar.gz\n",
    ] {
        assert_eq!(
            release_archive::parse_archive_name(source).err(),
            Some(format!("invalid candidate archive name: {source}"))
        );
    }
}

#[test]
fn release_metadata_naive_utc_format_keeps_its_own_acceptance_and_error() {
    for (source, expected) in [
        ("2026-12-03T01:02:03Z", "2026-12-03T01:02:03Z"),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        ("2016-12-31T23:59:60Z", "2016-12-31T23:59:60Z"),
        ("+262142-12-31T23:59:59Z", "+262142-12-31T23:59:59Z"),
    ] {
        assert_eq!(
            wire(release_metadata::parse_time(&json!(source)).unwrap()),
            expected
        );
    }
    for invalid in [
        Value::Null,
        json!(0),
        json!(""),
        json!("2026-02-30T00:00:00Z"),
        json!("2026-12-03T01:02:03.001Z"),
        json!("2026-12-03T01:02:03+00:00"),
        json!("2026-12-03t01:02:03z"),
        json!("2026-12-03T01:02:03Z\n"),
        json!("+262143-01-01T00:00:00Z"),
    ] {
        assert_eq!(
            release_metadata::parse_time(&invalid),
            Err("synthetic createdAt must be an RFC3339 UTC timestamp".to_owned()),
            "{invalid}"
        );
    }
}

#[test]
fn release_evidence_requires_four_digit_year_uppercase_t_z_and_valid_calendar() {
    for source in [
        "2026-12-03T01:02:03Z",
        "2026-12-03T01:02:03.100Z",
        "2026-12-03T01:02:03.1234567899Z",
        "2016-12-31T23:59:60.250Z",
    ] {
        assert_eq!(
            release_evidence::validate_time(&json!(source)),
            Ok(()),
            "{source}"
        );
    }
    for invalid in [
        Value::Null,
        json!(0),
        json!(""),
        json!("2026-02-30T00:00:00Z"),
        json!("2026-1-2T1:2:3Z"),
        json!("2026-12-03T01:02:03+00:00"),
        json!("2026-12-03t01:02:03z"),
        json!("2026-12-03T01:02:03.Z"),
        json!("2026-12-03T01:02:03Z\n"),
        json!("+10000-01-01T00:00:00Z"),
        json!("2026-12-03T01:02:61Z"),
    ] {
        assert_eq!(
            release_evidence::validate_time(&invalid),
            Err("synthetic evidence time must be an RFC3339 UTC timestamp".to_owned()),
            "{invalid}"
        );
    }
}

#[test]
fn release_evidence_creation_keeps_fixed_milliseconds_even_for_zero_fraction() {
    for (source, expected) in [
        ("2026-12-03T01:02:03Z", "2026-12-03T01:02:03.000Z"),
        ("2026-12-03T01:02:03.123999999Z", "2026-12-03T01:02:03.123Z"),
        ("2016-12-31T23:59:60.250999999Z", "2016-12-31T23:59:60.250Z"),
    ] {
        assert_eq!(instant(source).to_rfc3339_millis_utc(), expected);
    }
}

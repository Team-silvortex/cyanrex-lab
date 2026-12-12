//! T1b contract: four deliberately distinct legacy parsing modes.
//! The accepted spelling and exact epoch tuple for each row were recorded with Chrono 0.4.45.
//! Synthetic inputs only; actual release-reader wiring is tested by timestamp_compatibility_tdd.

use cyanrex_engine::timestamp::{TimestampParseError, UtcTimestamp};
use serde_json::{json, Value};

#[path = "fixtures/utc/frozen.rs"]
mod frozen;
#[path = "utc_timestamp_parse/robustness.rs"]
mod robustness;

const WIRE: u8 = 1;
const RFC3339: u8 = 2;
const RELEASE: u8 = 4;
const ARCHIVE: u8 = 8;

#[derive(Clone, Copy, Debug)]
enum Mode {
    Wire,
    Rfc3339,
    Release,
    Archive,
}

impl Mode {
    const ALL: [Self; 4] = [Self::Wire, Self::Rfc3339, Self::Release, Self::Archive];

    fn bit(self) -> u8 {
        match self {
            Self::Wire => WIRE,
            Self::Rfc3339 => RFC3339,
            Self::Release => RELEASE,
            Self::Archive => ARCHIVE,
        }
    }

    fn parse(self, source: &str) -> Result<UtcTimestamp, TimestampParseError> {
        match self {
            Self::Wire => UtcTimestamp::parse_wire(source),
            Self::Rfc3339 => UtcTimestamp::parse_rfc3339(source),
            Self::Release => UtcTimestamp::parse_release_utc(source),
            Self::Archive => UtcTimestamp::parse_archive_utc(source),
        }
    }
}

// These are expected outputs, never parsed by the code under test to derive the time.
fn frozen_parts(canonical: &str) -> (i64, u32) {
    match canonical {
        "+10000-01-01T00:00:00Z" => (253_402_300_800, 0),
        "+10000-01-01T23:58:59Z" => (253_402_387_139, 0),
        "+262142-12-31T23:59:59.999999999Z" => (8_210_266_876_799, 999_999_999),
        "+262142-12-31T23:59:59Z" => (8_210_266_876_799, 0),
        "+262142-12-31T23:59:60.999999999Z" => (8_210_266_876_799, 1_999_999_999),
        "+262142-12-31T23:59:60Z" => (8_210_266_876_799, 1_000_000_000),
        "-0001-01-01T00:00:00Z" => (-62_198_755_200, 0),
        "-0001-12-31T00:01:00Z" => (-62_167_305_540, 0),
        "-262143-01-01T00:00:00Z" => (-8_334_601_228_800, 0),
        "-4712-01-01T00:00:00Z" => (-210_863_520_000, 0),
        "0000-01-01T00:00:00Z" => (-62_167_219_200, 0),
        "0001-01-01T00:00:00Z" => (-62_135_596_800, 0),
        "1969-12-31T23:59:59.999999999Z" => (-1, 999_999_999),
        "1969-12-31T23:59:59Z" => (-1, 0),
        "1969-12-31T23:59:60.250Z" => (-1, 1_250_000_000),
        "1970-01-01T00:00:00Z" => (0, 0),
        "2016-12-31T00:00:60.500Z" => (1_483_142_459, 1_500_000_000),
        "2016-12-31T12:34:60Z" => (1_483_187_699, 1_000_000_000),
        "2016-12-31T23:58:60.500Z" => (1_483_228_739, 1_500_000_000),
        "2016-12-31T23:59:60.123456789Z" => (1_483_228_799, 1_123_456_789),
        "2016-12-31T23:59:60.250Z" => (1_483_228_799, 1_250_000_000),
        "2016-12-31T23:59:60Z" => (1_483_228_799, 1_000_000_000),
        "2024-02-29T01:02:03Z" => (1_709_168_523, 0),
        "2024-02-29T12:34:56Z" => (1_709_210_096, 0),
        "2026-01-02T01:02:03Z" => (1_767_315_723, 0),
        "2026-12-02T01:03:03Z" => (1_796_173_383, 0),
        "2026-12-02T23:32:03Z" => (1_796_254_323, 0),
        "2026-12-03T01:02:03.000000001Z" => (1_796_259_723, 1),
        "2026-12-03T01:02:03.100Z" => (1_796_259_723, 100_000_000),
        "2026-12-03T01:02:03.123400Z" => (1_796_259_723, 123_400_000),
        "2026-12-03T01:02:03.123456789Z" => (1_796_259_723, 123_456_789),
        "2026-12-03T01:02:03Z" => (1_796_259_723, 0),
        "2026-12-03T02:32:03Z" => (1_796_265_123, 0),
        "9999-12-31T23:59:59Z" => (253_402_300_799, 0),
        "9999-12-31T23:59:60Z" => (253_402_300_799, 1_000_000_000),
        _ => panic!("missing literal timestamp fixture for {canonical}"),
    }
}

fn check(source: &str, accepted: u8, expected: &str) {
    for mode in Mode::ALL {
        let actual = mode.parse(source);
        let should_accept = accepted & mode.bit() != 0;
        assert_eq!(
            actual.is_ok(),
            should_accept,
            "candidate {mode:?}: {source:?}"
        );
        if let Ok(actual) = actual {
            assert_eq!(actual.to_utc_string(), expected, "{mode:?}: {source:?}");
            assert_eq!(
                (actual.unix_seconds(), actual.subsec_nanoseconds()),
                frozen_parts(expected),
                "{mode:?}: {source:?}"
            );
            assert_eq!(serde_json::to_value(actual).unwrap(), json!(expected));
        }
    }
    let parsed: Result<UtcTimestamp, TimestampParseError> = source.parse();
    let decoded = serde_json::from_value::<UtcTimestamp>(json!(source));
    assert_eq!(parsed.is_ok(), accepted & WIRE != 0, "FromStr: {source:?}");
    assert_eq!(decoded.is_ok(), accepted & WIRE != 0, "serde: {source:?}");
    if accepted & WIRE != 0 {
        assert_eq!(parsed.unwrap().to_utc_string(), expected);
        assert_eq!(decoded.unwrap().to_utc_string(), expected);
    }
}

#[test]
fn canonical_seconds_belong_to_wire_rfc3339_and_release_but_not_archive() {
    for source in [
        "1970-01-01T00:00:00Z",
        "1969-12-31T23:59:59Z",
        "0000-01-01T00:00:00Z",
        "9999-12-31T23:59:59Z",
        "2024-02-29T01:02:03Z",
    ] {
        check(source, WIRE | RFC3339 | RELEASE, source);
    }
}

#[test]
fn relaxed_wire_accepts_legacy_whitespace_zone_and_precision_forms() {
    for source in [
        "2026-12-03T01:02:03UTC",
        "2026-12-03T01:02:03 uTc",
        "2026-12-03T01:02:03\tUTC",
        "2026-12-03T01:02:03\nZ",
        "2026-12-03T01:02:03Z\n",
        "2026-12-03T01:02:03Z\u{a0}",
        "\u{2003}2026-12-03T01:02:03Z\u{2003}",
        "2026-\u{2003}12-\u{2003}03T\u{2003}01:\u{2003}02:\u{2003}03Z\u{a0}",
    ] {
        check(source, WIRE, "2026-12-03T01:02:03Z");
    }
    check(
        "2026-12-03t01:02:03z",
        WIRE | RFC3339,
        "2026-12-03T01:02:03Z",
    );
    check(
        "2026-12-03 01:02:03Z",
        WIRE | RFC3339,
        "2026-12-03T01:02:03Z",
    );
    check(
        "2026- 12- 03T 01: 02: 03Z",
        WIRE | RELEASE,
        "2026-12-03T01:02:03Z",
    );
    check(
        " 2026-12-03T01:02:03Z",
        WIRE | RELEASE,
        "2026-12-03T01:02:03Z",
    );
}

#[test]
fn release_keeps_naive_format_width_rules_without_accepting_other_wire_forms() {
    for (source, expected) in [
        ("1-1-1T0:0:0Z", "0001-01-01T00:00:00Z"),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        (" 2026- 1- 2T 1: 2: 3Z", "2026-01-02T01:02:03Z"),
        ("+10000-1-1T0:0:0Z", "+10000-01-01T00:00:00Z"),
    ] {
        check(source, WIRE | RELEASE, expected);
    }
}

#[test]
fn fractional_digits_truncate_after_nine_without_rounding_and_keep_autosi() {
    for (source, expected) in [
        ("2026-12-03T01:02:03.000Z", "2026-12-03T01:02:03Z"),
        ("2026-12-03T01:02:03.1Z", "2026-12-03T01:02:03.100Z"),
        ("2026-12-03T01:02:03.1234Z", "2026-12-03T01:02:03.123400Z"),
        (
            "2026-12-03T01:02:03.000000001Z",
            "2026-12-03T01:02:03.000000001Z",
        ),
        (
            "2026-12-03T01:02:03.12345678999999999Z",
            "2026-12-03T01:02:03.123456789Z",
        ),
        ("2026-12-03T01:02:03.0000000009Z", "2026-12-03T01:02:03Z"),
        (
            "2026-12-03T01:02:03.1000000000001Z",
            "2026-12-03T01:02:03.100Z",
        ),
        (
            "1969-12-31T23:59:59.9999999999Z",
            "1969-12-31T23:59:59.999999999Z",
        ),
    ] {
        check(source, WIRE | RFC3339, expected);
    }
}

#[test]
fn numeric_offsets_have_distinct_relaxed_and_rfc3339_grammars() {
    for source in [
        "2026-12-03T01:02:03+0130",
        "2026-12-03T01:02:03+01::30",
        "2026-12-03T01:02:03+01: : 30",
        "2026-12-03T01:02:03+01\u{2003}::\t30",
    ] {
        check(source, WIRE, "2026-12-02T23:32:03Z");
    }
    for (source, expected) in [
        ("2026-12-03T09:02:03+08:00", "2026-12-03T01:02:03Z"),
        ("2026-12-03T01:02:03-00:00", "2026-12-03T01:02:03Z"),
        ("2026-12-03T01:02:03\u{2212}01:30", "2026-12-03T02:32:03Z"),
        ("2026-12-03T01:02:03+23:59", "2026-12-02T01:03:03Z"),
        (
            "1970-01-01T00:59:59.999999999+01:00",
            "1969-12-31T23:59:59.999999999Z",
        ),
        ("0000-01-01T00:00:00+23:59", "-0001-12-31T00:01:00Z"),
        ("9999-12-31T23:59:59-23:59", "+10000-01-01T23:58:59Z"),
    ] {
        check(source, WIRE | RFC3339, expected);
    }
}

#[test]
fn signed_calendar_years_keep_both_local_and_utc_legacy_range_checks() {
    for source in [
        "-0001-01-01T00:00:00Z",
        "-4712-01-01T00:00:00Z",
        "+10000-01-01T00:00:00Z",
        "-262143-01-01T00:00:00Z",
        "+262142-12-31T23:59:59Z",
        "+262142-12-31T23:59:60Z",
    ] {
        check(source, WIRE | RELEASE, source);
    }
    for source in [
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:60.999999999Z",
    ] {
        check(source, WIRE, source);
    }
    for source in [
        "+262143-01-01T00:00:00Z",
        "-262144-12-31T23:59:59Z",
        "+262143-01-01T00:00:00+00:01",
        "-262144-12-31T23:59:59-00:01",
        "+262142-12-31T23:59:59-00:01",
        "-262143-01-01T00:00:00+00:01",
        "10000-01-01T00:00:00Z",
    ] {
        check(source, 0, "");
    }
}

#[test]
fn leap_claims_keep_raw_nanoseconds_even_after_offset_normalization() {
    for source in ["2016-12-31T23:59:60Z", "2016-12-31T12:34:60Z"] {
        check(source, WIRE | RFC3339 | RELEASE, source);
    }
    for (source, expected) in [
        ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
        ("1969-12-31T23:59:60.250Z", "1969-12-31T23:59:60.250Z"),
        ("2017-01-01T00:59:60.250+01:00", "2016-12-31T23:59:60.250Z"),
        ("2016-12-31T23:59:60.5+00:01", "2016-12-31T23:58:60.500Z"),
        ("2016-12-31T23:59:60.5+23:59", "2016-12-31T00:00:60.500Z"),
    ] {
        check(source, WIRE | RFC3339, expected);
    }
    let value = UtcTimestamp::parse_wire("2016-12-31T23:59:60.250Z").unwrap();
    assert_eq!(
        (value.unix_seconds(), value.subsec_nanoseconds()),
        (1_483_228_799, 1_250_000_000)
    );
    assert!(value.is_leap_second());
    assert_eq!(
        UtcTimestamp::parse_wire("+262142-12-31T23:59:60.999999999Z")
            .unwrap()
            .subsec_nanoseconds(),
        1_999_999_999
    );
}

#[test]
fn archive_parser_accepts_only_reachable_fifteen_ascii_character_timestamps() {
    for (source, expected) in [
        ("20261203-010203", "2026-12-03T01:02:03Z"),
        ("20161231-235960", "2016-12-31T23:59:60Z"),
        ("00000101-000000", "0000-01-01T00:00:00Z"),
        ("99991231-235960", "9999-12-31T23:59:60Z"),
        ("20240229-123456", "2024-02-29T12:34:56Z"),
    ] {
        check(source, ARCHIVE, expected);
    }
    for source in [
        "20260229-010203",
        "2026123-010203",
        "20261203-01020\u{ff13}",
        "20261203-010203\n",
        "20261203-010203Z",
        "20261203-010203.1",
        "20261203 010203",
        "20261203-240000",
        "20261203-010261",
        " 20261203-010203",
        "+100000101-000000",
    ] {
        check(source, 0, "");
    }
}

#[test]
fn invalid_calendars_incomplete_components_and_suffixes_are_never_normalized() {
    for source in [
        "",
        "not-a-timestamp",
        "2026-02-30T00:00:00Z",
        "2026-13-01T00:00:00Z",
        "2026-00-01T00:00:00Z",
        "2026-12-03T24:00:00Z",
        "2026-12-03T01:60:00Z",
        "2026-12-03T01:02:61Z",
        "2026-12-03T01:02:03",
        "2026-12-03T01:02:03.Z",
        "2026-12-03T01:02:03,1Z",
        "2026-12-03T01:02:03+24:00",
        "2026-12-03T01:02:03+00:60",
        "2026-12-03T01:02:03+01",
        "2026-12-03T01:02:03+1:30",
        "2026-12-03T01:02:03+00:00:01",
        "2026-12-03T01:02:03\u{2013}01:30",
        "2026-12-03T01:02:03 UTC+00:00",
        "2026-12-03T01:02:03Zjunk",
        "2026-12-03T01:02:03Z\0",
    ] {
        check(source, 0, "");
    }
}

#[test]
fn serde_deserialization_uses_wire_rules_but_rejects_nonstring_json_values() {
    for invalid in [
        Value::Null,
        json!(false),
        json!(0),
        json!(-1),
        json!(1.5),
        json!([]),
        json!({"timestamp": "1970-01-01T00:00:00Z"}),
    ] {
        assert!(serde_json::from_value::<UtcTimestamp>(invalid).is_err());
    }
    for source in [
        "\"1969-12-31T23:59:59.999999999Z\"",
        "\"2016-12-31T23:59:60.250Z\"",
        "\"+262142-12-31T23:59:60.999999999Z\"",
    ] {
        let canonical: String = serde_json::from_str(source).unwrap();
        let candidate: UtcTimestamp = serde_json::from_str(source).unwrap();
        assert_eq!(candidate.to_utc_string(), canonical);
        assert_eq!(
            (candidate.unix_seconds(), candidate.subsec_nanoseconds()),
            frozen_parts(&canonical)
        );
        assert_eq!(serde_json::to_string(&candidate).unwrap(), source);
    }
}

#[test]
fn parse_errors_have_no_raw_input_or_nested_library_details() {
    let inputs = [
        "private-fixture-alpha/not-a-date",
        "2026-12-03T01:02:03Z-private-fixture-beta",
    ];
    for mode in Mode::ALL {
        let first = mode.parse(inputs[0]).unwrap_err();
        let first_display = first.to_string();
        let first_debug = format!("{first:?}");
        assert!(!first_display.is_empty() && !first_debug.is_empty());
        for input in inputs {
            let error = mode.parse(input).unwrap_err();
            assert_eq!(error.to_string(), first_display);
            assert_eq!(format!("{error:?}"), first_debug);
            assert!(!error.to_string().contains("private-fixture"));
            assert!(!format!("{error:?}").contains("private-fixture"));
        }
    }
    for input in inputs {
        let error = serde_json::from_value::<UtcTimestamp>(json!(input)).unwrap_err();
        assert!(!error.to_string().contains("private-fixture"));
        assert!(!format!("{error:?}").contains("private-fixture"));
    }
}

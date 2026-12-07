//! Event export's two old text profiles are distinct from the existing JSON spelling.
//! Literal synthetic expectations remain fixed while Chrono becomes only an oracle.
use chrono::{DateTime, SecondsFormat, Utc};
use cyanrex_engine::timestamp::UtcTimestamp;

const CASES: &[(&str, &str, &str)] = &[
    (
        "1970-01-01T00:00:00Z",
        "1970-01-01T00:00:00+00:00",
        "19700101-000000",
    ),
    (
        "1970-01-01T00:00:01.100Z",
        "1970-01-01T00:00:01.100+00:00",
        "19700101-000001",
    ),
    (
        "1970-01-01T00:00:01.123400Z",
        "1970-01-01T00:00:01.123400+00:00",
        "19700101-000001",
    ),
    (
        "1970-01-01T00:00:01.123456789Z",
        "1970-01-01T00:00:01.123456789+00:00",
        "19700101-000001",
    ),
    (
        "1970-01-01T08:00:01.123400+08:00",
        "1970-01-01T00:00:01.123400+00:00",
        "19700101-000001",
    ),
    (
        "1969-12-31T23:59:59.999999999Z",
        "1969-12-31T23:59:59.999999999+00:00",
        "19691231-235959",
    ),
    (
        "0000-01-01T00:00:00Z",
        "0000-01-01T00:00:00+00:00",
        "00000101-000000",
    ),
    (
        "-0001-01-01T00:00:00Z",
        "-0001-01-01T00:00:00+00:00",
        "-00010101-000000",
    ),
    (
        "-4712-01-01T00:00:00Z",
        "-4712-01-01T00:00:00+00:00",
        "-47120101-000000",
    ),
    (
        "+10000-01-01T00:00:00Z",
        "+10000-01-01T00:00:00+00:00",
        "+100000101-000000",
    ),
    (
        "-262143-01-01T00:00:00Z",
        "-262143-01-01T00:00:00+00:00",
        "-2621430101-000000",
    ),
    (
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:59.999999999+00:00",
        "+2621421231-235959",
    ),
    (
        "2016-12-31T23:59:60Z",
        "2016-12-31T23:59:60+00:00",
        "20161231-235960",
    ),
    (
        "2017-01-01T00:59:60.250+01:00",
        "2016-12-31T23:59:60.250+00:00",
        "20161231-235960",
    ),
    (
        "+262142-12-31T23:59:60.999999999Z",
        "+262142-12-31T23:59:60.999999999+00:00",
        "+2621421231-235960",
    ),
];

#[test]
fn legacy_event_offset_and_compact_profiles_match_literal_expectations() {
    for &(input, offset, compact) in CASES {
        let old: DateTime<Utc> = input.parse().unwrap();
        assert_eq!(old.to_rfc3339(), offset, "offset: {input}");
        assert_eq!(
            old.format("%Y%m%d-%H%M%S").to_string(),
            compact,
            "compact: {input}"
        );
    }
}

#[test]
fn owned_offset_profile_preserves_autosi_and_explicit_utc_offset() {
    for &(input, expected, _) in CASES {
        let value = UtcTimestamp::parse_wire(input).unwrap();
        assert_eq!(value.to_rfc3339_utc_offset(), expected, "{input}");
    }
}

#[test]
fn owned_compact_profile_preserves_signed_years_leaps_and_second_truncation() {
    for &(input, _, expected) in CASES {
        let value = UtcTimestamp::parse_wire(input).unwrap();
        assert_eq!(value.to_compact_utc(), expected, "{input}");
    }
}

#[test]
fn existing_owned_display_json_and_millis_profiles_remain_unchanged() {
    for &(input, offset, _) in CASES {
        let value = UtcTimestamp::parse_wire(input).unwrap();
        let old: DateTime<Utc> = input.parse().unwrap();
        let expected = format!("{}Z", offset.strip_suffix("+00:00").unwrap());
        assert_eq!(value.to_string(), expected, "{input}");
        assert_eq!(serde_json::to_value(value).unwrap(), expected, "{input}");
        assert_eq!(
            value.to_rfc3339_millis_utc(),
            old.to_rfc3339_opts(SecondsFormat::Millis, true),
            "{input}"
        );
    }
}

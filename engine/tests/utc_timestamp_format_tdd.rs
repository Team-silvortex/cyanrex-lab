//! Event export's two old text profiles are distinct from the existing JSON spelling.
//! These synthetic profiles and epoch tuples were recorded with Chrono 0.4.45.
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
    // Construct independently from raw parts so parser errors cannot compensate for
    // formatting errors, including two differently offset spellings of one instant.
    let parts = [
        (0, 0),
        (1, 100_000_000),
        (1, 123_400_000),
        (1, 123_456_789),
        (1, 123_400_000),
        (-1, 999_999_999),
        (-62_167_219_200, 0),
        (-62_198_755_200, 0),
        (-210_863_520_000, 0),
        (253_402_300_800, 0),
        (-8_334_601_228_800, 0),
        (8_210_266_876_799, 999_999_999),
        (1_483_228_799, 1_000_000_000),
        (1_483_228_799, 1_250_000_000),
        (8_210_266_876_799, 1_999_999_999),
    ];
    assert_eq!(parts.len(), CASES.len());
    for (&(input, offset, compact), (seconds, nanos)) in CASES.iter().zip(parts) {
        let value = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
        assert_eq!(value.to_rfc3339_utc_offset(), offset, "offset: {input}");
        assert_eq!(value.to_compact_utc(), compact, "compact: {input}");
        assert_eq!(UtcTimestamp::parse_wire(input).unwrap(), value);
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
        let expected = format!("{}Z", offset.strip_suffix("+00:00").unwrap());
        let canonical = expected.strip_suffix('Z').unwrap();
        let (base, fraction) = canonical.split_once('.').unwrap_or((canonical, "000"));
        assert_eq!(value.to_string(), expected, "{input}");
        assert_eq!(serde_json::to_value(value).unwrap(), expected, "{input}");
        assert_eq!(
            value.to_rfc3339_millis_utc(),
            format!("{base}.{}Z", &fraction[..3]),
            "{input}"
        );
    }
}

//! T1 value boundary only: a project-owned UTC value, not a production cutover.
//! Chrono remains a differential oracle for the checked constructors and output format.
//! This target exercises no parser, arithmetic, SQL, deserialization, clock, network or storage.
use chrono::{DateTime, NaiveDate, SecondsFormat, Utc};
use cyanrex_engine::timestamp::UtcTimestamp;
use serde_json::Value;

const MIN_SECONDS: i64 = -8_334_601_228_800;
const MAX_SECONDS: i64 = 8_210_266_876_799;

fn assert_legacy_value(actual: &UtcTimestamp, expected: &DateTime<Utc>) {
    assert_eq!(actual.unix_seconds(), expected.timestamp());
    assert_eq!(
        actual.subsec_nanoseconds(),
        expected.timestamp_subsec_nanos()
    );
    assert_eq!(
        actual.is_leap_second(),
        expected.timestamp_subsec_nanos() >= 1_000_000_000
    );
    let expected_wire = expected.to_rfc3339_opts(SecondsFormat::AutoSi, true);
    assert_eq!(actual.to_utc_string(), expected_wire);
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        Value::String(expected_wire)
    );
}

fn legacy_calendar(
    year: i32,
    month: u8,
    day: u8,
    hour: u8,
    minute: u8,
    second: u8,
    nanos: u32,
) -> DateTime<Utc> {
    let (second, nanos) = if second == 60 {
        (59, nanos + 1_000_000_000)
    } else {
        (second, nanos)
    };
    NaiveDate::from_ymd_opt(year, month.into(), day.into())
        .unwrap()
        .and_hms_nano_opt(hour.into(), minute.into(), second.into(), nanos)
        .unwrap()
        .and_utc()
}

#[test]
fn ordinary_wire_and_json_keep_autosi_zero_three_six_or_nine_digits() {
    for (nanos, expected) in [
        (0, "1970-01-01T00:00:01Z"),
        (1_000_000, "1970-01-01T00:00:01.001Z"),
        (100_000_000, "1970-01-01T00:00:01.100Z"),
        (123_400_000, "1970-01-01T00:00:01.123400Z"),
        (100_000, "1970-01-01T00:00:01.000100Z"),
        (1, "1970-01-01T00:00:01.000000001Z"),
        (123_456_789, "1970-01-01T00:00:01.123456789Z"),
    ] {
        let actual = UtcTimestamp::from_unix_parts(1, nanos).unwrap();
        assert_eq!(actual.to_utc_string(), expected);
        assert_eq!(
            serde_json::to_string(&actual).unwrap(),
            format!("\"{expected}\"")
        );
        assert_legacy_value(&actual, &DateTime::from_timestamp(1, nanos).unwrap());
    }
}

#[test]
fn negative_epoch_preserves_floor_seconds_and_nonnegative_subseconds() {
    for (seconds, nanos, expected) in [
        (-1, 0, "1969-12-31T23:59:59Z"),
        (-1, 999_000_000, "1969-12-31T23:59:59.999Z"),
        (-1, 999_999_000, "1969-12-31T23:59:59.999999Z"),
        (-1, 999_999_999, "1969-12-31T23:59:59.999999999Z"),
        (-60, 1, "1969-12-31T23:59:00.000000001Z"),
    ] {
        let actual = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
        assert_eq!(actual.to_utc_string(), expected);
        assert_legacy_value(&actual, &DateTime::from_timestamp(seconds, nanos).unwrap());
    }
}

#[test]
fn calendar_constructor_preserves_astronomical_and_extended_years() {
    for (year, month, day, hour, minute, second, nanos, expected) in [
        (0, 1, 1, 0, 0, 0, 0, "0000-01-01T00:00:00Z"),
        (-1, 1, 1, 0, 0, 0, 0, "-0001-01-01T00:00:00Z"),
        (-4712, 1, 1, 0, 0, 0, 0, "-4712-01-01T00:00:00Z"),
        (9999, 12, 31, 23, 59, 59, 0, "9999-12-31T23:59:59Z"),
        (10000, 1, 1, 0, 0, 0, 0, "+10000-01-01T00:00:00Z"),
        (
            262142,
            12,
            31,
            23,
            59,
            59,
            999_999_000,
            "+262142-12-31T23:59:59.999999Z",
        ),
    ] {
        let actual =
            UtcTimestamp::from_calendar(year, month, day, hour, minute, second, nanos).unwrap();
        assert_eq!(actual.to_utc_string(), expected);
        assert_legacy_value(
            &actual,
            &legacy_calendar(year, month, day, hour, minute, second, nanos),
        );
    }
}

#[test]
fn min_and_max_constants_retain_legacy_normal_calendar_anchors() {
    assert_legacy_value(&UtcTimestamp::MIN, &DateTime::<Utc>::MIN_UTC);
    assert_legacy_value(&UtcTimestamp::MAX, &DateTime::<Utc>::MAX_UTC);
    assert_eq!(UtcTimestamp::MIN.unix_seconds(), MIN_SECONDS);
    assert_eq!(UtcTimestamp::MIN.subsec_nanoseconds(), 0);
    assert_eq!(UtcTimestamp::MIN.to_utc_string(), "-262143-01-01T00:00:00Z");
    assert_eq!(UtcTimestamp::MAX.unix_seconds(), MAX_SECONDS);
    assert_eq!(UtcTimestamp::MAX.subsec_nanoseconds(), 999_999_999);
    assert_eq!(
        UtcTimestamp::MAX.to_utc_string(),
        "+262142-12-31T23:59:59.999999999Z"
    );
    assert!(!UtcTimestamp::MIN.is_leap_second() && !UtcTimestamp::MAX.is_leap_second());
    assert_eq!(
        UtcTimestamp::from_calendar(-262143, 1, 1, 0, 0, 0, 0),
        Some(UtcTimestamp::MIN)
    );
    assert_eq!(
        UtcTimestamp::from_calendar(262142, 12, 31, 23, 59, 59, 999_999_999),
        Some(UtcTimestamp::MAX)
    );
}

#[test]
fn unix_parts_bound_seconds_independently_from_the_max_normal_anchor() {
    for seconds in [i64::MIN, MIN_SECONDS - 1, MAX_SECONDS + 1, i64::MAX] {
        for nanos in [0, 999_999_999, 1_000_000_000, 1_999_999_999, u32::MAX] {
            assert!(UtcTimestamp::from_unix_parts(seconds, nanos).is_none());
            assert!(DateTime::<Utc>::from_timestamp(seconds, nanos).is_none());
        }
    }
    for nanos in [0, 1, 999_999_999] {
        let actual = UtcTimestamp::from_unix_parts(MIN_SECONDS, nanos).unwrap();
        assert_legacy_value(
            &actual,
            &DateTime::from_timestamp(MIN_SECONDS, nanos).unwrap(),
        );
    }
    // MAX is Chrono's ordinary-nanosecond anchor, not an upper bound on raw leap tuples.
    for nanos in [999_999_999, 1_000_000_000, 1_999_999_999] {
        let actual = UtcTimestamp::from_unix_parts(MAX_SECONDS, nanos).unwrap();
        assert_legacy_value(
            &actual,
            &DateTime::from_timestamp(MAX_SECONDS, nanos).unwrap(),
        );
        if nanos >= 1_000_000_000 {
            assert!(actual > UtcTimestamp::MAX);
        }
    }
}

#[test]
fn raw_leap_parts_use_euclidean_minute_boundaries_even_before_epoch() {
    for seconds in [-121, -61, -1, 59, 119, 1_483_228_799, MAX_SECONDS] {
        for nanos in [1_000_000_000, 1_000_000_001, 1_250_000_000, 1_999_999_999] {
            let actual = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
            assert!(actual.is_leap_second());
            assert_legacy_value(&actual, &DateTime::from_timestamp(seconds, nanos).unwrap());
        }
    }
    for (seconds, expected) in [
        (-61, "1969-12-31T23:58:60.250Z"),
        (-1, "1969-12-31T23:59:60.250Z"),
    ] {
        assert_eq!(
            UtcTimestamp::from_unix_parts(seconds, 1_250_000_000)
                .unwrap()
                .to_utc_string(),
            expected
        );
    }
}

#[test]
fn invalid_raw_parts_are_rejected_without_normalization() {
    for seconds in [-120, -62, -60, -2, 0, 58, 60, 1_483_228_800] {
        for nanos in [1_000_000_000, 1_999_999_999, 2_000_000_000, u32::MAX] {
            assert!(UtcTimestamp::from_unix_parts(seconds, nanos).is_none());
            assert!(DateTime::<Utc>::from_timestamp(seconds, nanos).is_none());
        }
    }
    for seconds in [-61, -1, 59, MAX_SECONDS] {
        for nanos in [2_000_000_000, u32::MAX] {
            assert!(UtcTimestamp::from_unix_parts(seconds, nanos).is_none());
        }
    }
}

#[test]
fn calendar_leap_second_keeps_fractions_without_a_historical_registry() {
    for (year, month, day, hour, minute) in [
        (2016, 12, 31, 23, 59),
        (2016, 12, 31, 12, 34),
        (1969, 12, 31, 23, 59),
        (-4712, 1, 1, 0, 0),
        (262142, 12, 31, 23, 59),
    ] {
        for nanos in [0, 1, 1_000_000, 123_400_000, 250_000_000, 999_999_999] {
            let actual =
                UtcTimestamp::from_calendar(year, month, day, hour, minute, 60, nanos).unwrap();
            assert!(actual.is_leap_second());
            assert_legacy_value(
                &actual,
                &legacy_calendar(year, month, day, hour, minute, 60, nanos),
            );
        }
    }
    assert_eq!(
        UtcTimestamp::from_calendar(2016, 12, 31, 23, 59, 60, 250_000_000)
            .unwrap()
            .to_utc_string(),
        "2016-12-31T23:59:60.250Z"
    );
}

#[test]
fn calendar_constructor_rejects_invalid_fields_instead_of_carrying_them() {
    for (year, month, day, hour, minute, second, nanos) in [
        (i32::MIN, 1, 1, 0, 0, 0, 0),
        (i32::MAX, 1, 1, 0, 0, 0, 0),
        (-262144, 12, 31, 23, 59, 59, 0),
        (262143, 1, 1, 0, 0, 0, 0),
        (2026, 0, 1, 0, 0, 0, 0),
        (2026, 13, 1, 0, 0, 0, 0),
        (2026, 1, 0, 0, 0, 0, 0),
        (2026, 1, 32, 0, 0, 0, 0),
        (2026, 2, 29, 0, 0, 0, 0),
        (1900, 2, 29, 0, 0, 0, 0),
        (2026, 4, 31, 0, 0, 0, 0),
        (2026, 1, 1, 24, 0, 0, 0),
        (2026, 1, 1, 0, 60, 0, 0),
        (2026, 1, 1, 0, 0, 61, 0),
        (2026, 1, 1, 0, 0, u8::MAX, 0),
        (2026, 1, 1, 0, 0, 0, 1_000_000_000),
        (2026, 1, 1, 0, 0, 59, 1_000_000_000),
        (2026, 1, 1, 0, 0, 60, 1_000_000_000),
        (2026, 1, 1, 0, 0, 60, u32::MAX),
    ] {
        assert!(
            UtcTimestamp::from_calendar(year, month, day, hour, minute, second, nanos).is_none(),
            "invalid calendar fields must not normalize: {year}/{month}/{day} {hour}:{minute}:{second} {nanos}"
        );
    }
    for year in [0, -400, 2000, 2024] {
        let actual = UtcTimestamp::from_calendar(year, 2, 29, 0, 0, 0, 0).unwrap();
        assert_legacy_value(&actual, &legacy_calendar(year, 2, 29, 0, 0, 0, 0));
    }
}

#[test]
fn ordering_and_equality_keep_leap_representation_distinct_from_posix_collision() {
    let before = UtcTimestamp::from_unix_parts(1_483_228_799, 999_999_999).unwrap();
    let leap = UtcTimestamp::from_unix_parts(1_483_228_799, 1_250_000_000).unwrap();
    let midnight = UtcTimestamp::from_unix_parts(1_483_228_800, 0).unwrap();
    let same_posix = UtcTimestamp::from_unix_parts(1_483_228_800, 250_000_000).unwrap();
    assert!(before < leap && leap < midnight && midnight < same_posix);
    assert_ne!(leap, same_posix);
    let flattened = |value: &UtcTimestamp| {
        i128::from(value.unix_seconds()) * 1_000_000_000 + i128::from(value.subsec_nanoseconds())
    };
    assert_eq!(flattened(&leap), flattened(&same_posix));
    assert_ne!(leap.to_utc_string(), same_posix.to_utc_string());
}

#[test]
fn total_order_matches_legacy_seconds_then_raw_nanoseconds_across_full_range() {
    let parts = [
        (MIN_SECONDS, 0),
        (MIN_SECONDS, 1),
        (-1_000_000_000, 999_999_999),
        (-61, 1_999_999_999),
        (-60, 0),
        (-1, 999_999_999),
        (-1, 1_000_000_000),
        (-1, 1_999_999_999),
        (0, 0),
        (0, 999_999_999),
        (59, 999_999_999),
        (59, 1_250_000_000),
        (60, 0),
        (60, 250_000_000),
        (MAX_SECONDS, 999_999_999),
        (MAX_SECONDS, 1_000_000_000),
        (MAX_SECONDS, 1_999_999_999),
    ];
    for left in parts {
        for right in parts {
            let actual_left = UtcTimestamp::from_unix_parts(left.0, left.1).unwrap();
            let actual_right = UtcTimestamp::from_unix_parts(right.0, right.1).unwrap();
            let legacy_left = DateTime::<Utc>::from_timestamp(left.0, left.1).unwrap();
            let legacy_right = DateTime::<Utc>::from_timestamp(right.0, right.1).unwrap();
            assert_eq!(
                actual_left.cmp(&actual_right),
                legacy_left.cmp(&legacy_right)
            );
            assert_eq!(actual_left == actual_right, legacy_left == legacy_right);
            assert_eq!(actual_left.cmp(&actual_right), left.cmp(&right));
        }
    }
}

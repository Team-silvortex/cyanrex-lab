//! T1c arithmetic only: differential tests for the UTC compatibility value.
//! No production clock, parser, database, network or call-site migration is exercised.
use chrono::{DateTime, Duration as LegacySpan, Utc};
use cyanrex_engine::timestamp::{TimestampSpan, UtcTimestamp};
use std::{panic::catch_unwind, time::Duration as StdDuration};

const MIN_SECONDS: i64 = -8_334_601_228_800;
const MAX_SECONDS: i64 = 8_210_266_876_799;

fn assert_span(actual: TimestampSpan, expected: LegacySpan) {
    assert_eq!(actual.num_seconds(), expected.num_seconds());
    assert_eq!(actual.num_milliseconds(), expected.num_milliseconds());
    assert_eq!(actual.num_microseconds(), expected.num_microseconds());
    assert_eq!(actual.num_nanoseconds(), expected.num_nanoseconds());
    assert_eq!(actual.to_std().ok(), expected.to_std().ok());
}

fn assert_value(actual: Option<UtcTimestamp>, expected: Option<DateTime<Utc>>) {
    assert_eq!(
        actual.map(|value| (value.unix_seconds(), value.subsec_nanoseconds())),
        expected.map(|value| (value.timestamp(), value.timestamp_subsec_nanos()))
    );
}

fn calendar(
    year: i32,
    month: u8,
    day: u8,
    hour: u8,
    minute: u8,
    second: u8,
    nanos: u32,
) -> UtcTimestamp {
    UtcTimestamp::from_calendar(year, month, day, hour, minute, second, nanos).unwrap()
}

#[test]
fn span_constructors_and_signed_truncation_match_legacy_duration() {
    for (actual, expected) in [
        (TimestampSpan::seconds(0), LegacySpan::seconds(0)),
        (TimestampSpan::seconds(-1), LegacySpan::seconds(-1)),
        (TimestampSpan::minutes(5), LegacySpan::minutes(5)),
        (TimestampSpan::minutes(-5), LegacySpan::minutes(-5)),
        (TimestampSpan::hours(12), LegacySpan::hours(12)),
        (TimestampSpan::hours(-12), LegacySpan::hours(-12)),
        (
            TimestampSpan::milliseconds(1234),
            LegacySpan::milliseconds(1234),
        ),
        (
            TimestampSpan::milliseconds(-1234),
            LegacySpan::milliseconds(-1234),
        ),
        (TimestampSpan::milliseconds(i64::MAX), LegacySpan::MAX),
        (TimestampSpan::milliseconds(-i64::MAX), LegacySpan::MIN),
    ] {
        assert_span(actual, expected);
    }
    for nanos in [
        i64::MIN,
        -1_000_000_001,
        -999_999_999,
        -1_000_001,
        -999_999,
        -1,
        0,
        1,
        999_999,
        1_000_001,
        999_999_999,
        1_000_000_001,
        i64::MAX,
    ] {
        assert_span(
            TimestampSpan::nanoseconds(nanos),
            LegacySpan::nanoseconds(nanos),
        );
    }
    assert_eq!(TimestampSpan::nanoseconds(-999_999_999).num_seconds(), 0);
    assert_eq!(TimestampSpan::nanoseconds(-999_999).num_milliseconds(), 0);
    assert_eq!(TimestampSpan::nanoseconds(-1).num_microseconds(), Some(0));
    assert_eq!(
        TimestampSpan::nanoseconds(-1_000_001).num_milliseconds(),
        -1
    );
}

#[test]
fn span_try_minutes_and_panicking_constructors_keep_old_range() {
    let boundary = i64::MAX / 1000 / 60;
    for minutes in [
        i64::MIN,
        -boundary - 1,
        -boundary,
        -1,
        0,
        1,
        boundary,
        boundary + 1,
        i64::MAX,
    ] {
        let actual = TimestampSpan::try_minutes(minutes);
        let expected = LegacySpan::try_minutes(minutes);
        assert_eq!(actual.is_some(), expected.is_some());
        if let (Some(actual), Some(expected)) = (actual, expected) {
            assert_span(actual, expected);
        }
    }
    for value in [i64::MIN, i64::MAX] {
        assert!(catch_unwind(|| TimestampSpan::seconds(value)).is_err());
        assert!(catch_unwind(|| TimestampSpan::minutes(value)).is_err());
        assert!(catch_unwind(|| TimestampSpan::hours(value)).is_err());
    }
    assert!(catch_unwind(|| TimestampSpan::milliseconds(i64::MIN)).is_err());
}

#[test]
fn std_conversion_keeps_exact_legacy_limit_and_rejects_negative_duration() {
    for duration in [
        StdDuration::ZERO,
        StdDuration::new(0, 1),
        StdDuration::new(1, 999_999_999),
        StdDuration::new(9_223_372_036_854_775, 806_999_999),
        StdDuration::new(9_223_372_036_854_775, 807_000_000),
        StdDuration::new(9_223_372_036_854_775, 807_000_001),
        StdDuration::new(i64::MAX as u64, 0),
        StdDuration::MAX,
    ] {
        let actual = TimestampSpan::from_std(duration);
        let expected = LegacySpan::from_std(duration);
        assert_eq!(actual.is_ok(), expected.is_ok());
        if let (Ok(actual), Ok(expected)) = (actual, expected) {
            assert_span(actual, expected);
            assert_eq!(actual.to_std().unwrap(), duration);
        }
    }
    assert!(TimestampSpan::nanoseconds(-1).to_std().is_err());
    assert!(TimestampSpan::milliseconds(-i64::MAX).to_std().is_err());
    assert_eq!(
        TimestampSpan::seconds(0).to_std().unwrap(),
        StdDuration::ZERO
    );
}

#[test]
fn span_microsecond_and_nanosecond_overflow_is_an_option_not_a_wrap() {
    for millis in [i64::MAX, -i64::MAX, i64::MAX / 1000, -i64::MAX / 1000, 0] {
        assert_span(
            TimestampSpan::milliseconds(millis),
            LegacySpan::milliseconds(millis),
        );
    }
    assert_eq!(
        TimestampSpan::milliseconds(i64::MAX).num_milliseconds(),
        i64::MAX
    );
    assert_eq!(
        TimestampSpan::milliseconds(-i64::MAX).num_milliseconds(),
        -i64::MAX
    );
    assert_eq!(
        TimestampSpan::milliseconds(i64::MAX).num_microseconds(),
        None
    );
    assert_eq!(
        TimestampSpan::milliseconds(-i64::MAX).num_nanoseconds(),
        None
    );
    assert_eq!(
        TimestampSpan::nanoseconds(i64::MIN).num_nanoseconds(),
        Some(i64::MIN)
    );
    assert_eq!(
        TimestampSpan::nanoseconds(i64::MAX).num_nanoseconds(),
        Some(i64::MAX)
    );
}

#[test]
fn checked_operations_preserve_ordinary_bounds_negative_epoch_and_huge_spans() {
    let deltas = [
        (TimestampSpan::seconds(0), LegacySpan::seconds(0)),
        (TimestampSpan::nanoseconds(1), LegacySpan::nanoseconds(1)),
        (TimestampSpan::nanoseconds(-1), LegacySpan::nanoseconds(-1)),
        (
            TimestampSpan::milliseconds(999),
            LegacySpan::milliseconds(999),
        ),
        (
            TimestampSpan::milliseconds(-999),
            LegacySpan::milliseconds(-999),
        ),
        (TimestampSpan::seconds(1), LegacySpan::seconds(1)),
        (TimestampSpan::seconds(-1), LegacySpan::seconds(-1)),
        (TimestampSpan::minutes(1), LegacySpan::minutes(1)),
        (TimestampSpan::hours(-24), LegacySpan::hours(-24)),
        (TimestampSpan::milliseconds(i64::MAX), LegacySpan::MAX),
        (TimestampSpan::milliseconds(-i64::MAX), LegacySpan::MIN),
    ];
    for seconds in [
        MIN_SECONDS,
        MIN_SECONDS + 1,
        -86401,
        -86400,
        -61,
        -60,
        -1,
        0,
        59,
        60,
        86399,
        86400,
        MAX_SECONDS - 1,
        MAX_SECONDS,
    ] {
        for nanos in [
            0,
            1,
            250_000_000,
            999_999_999,
            1_000_000_000,
            1_250_000_000,
            1_999_999_999,
        ] {
            let Some(legacy) = DateTime::<Utc>::from_timestamp(seconds, nanos) else {
                continue;
            };
            let actual = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
            for (span, legacy_span) in deltas {
                assert_value(
                    actual.checked_add(span),
                    legacy.checked_add_signed(legacy_span),
                );
                assert_value(
                    actual.checked_sub(span),
                    legacy.checked_sub_signed(legacy_span),
                );
            }
        }
    }
    assert_eq!(
        UtcTimestamp::MIN.checked_sub(TimestampSpan::nanoseconds(1)),
        None
    );
    assert_eq!(
        UtcTimestamp::MAX.checked_add(TimestampSpan::nanoseconds(1)),
        None
    );
    assert_eq!(
        UtcTimestamp::from_unix_parts(-1, 999_999_999)
            .unwrap()
            .checked_add(TimestampSpan::nanoseconds(1)),
        UtcTimestamp::from_unix_parts(0, 0)
    );
}

#[test]
fn leap_fraction_motion_escape_and_noninvertibility_are_preserved() {
    let leap = calendar(2016, 12, 31, 23, 59, 60, 250_000_000);
    for (span, expected) in [
        (
            TimestampSpan::nanoseconds(1),
            "2016-12-31T23:59:60.250000001Z",
        ),
        (TimestampSpan::milliseconds(500), "2016-12-31T23:59:60.750Z"),
        (TimestampSpan::milliseconds(750), "2017-01-01T00:00:00Z"),
        (TimestampSpan::seconds(1), "2017-01-01T00:00:00.250Z"),
        (TimestampSpan::seconds(-1), "2016-12-31T23:59:59.250Z"),
        (
            TimestampSpan::milliseconds(-500),
            "2016-12-31T23:59:59.750Z",
        ),
    ] {
        assert_eq!(leap.checked_add(span).unwrap().to_utc_string(), expected);
    }
    assert_eq!(
        leap.checked_add(TimestampSpan::seconds(1))
            .unwrap()
            .checked_sub(TimestampSpan::seconds(1))
            .unwrap()
            .to_utc_string(),
        "2016-12-31T23:59:59.250Z"
    );
    assert_ne!(
        leap + TimestampSpan::seconds(1) - TimestampSpan::seconds(1),
        leap
    );
    let max_leap = calendar(262142, 12, 31, 23, 59, 60, 999_999_999);
    assert_eq!(
        max_leap.checked_add(TimestampSpan::seconds(0)),
        Some(max_leap)
    );
    assert_eq!(max_leap.checked_add(TimestampSpan::nanoseconds(1)), None);
    assert_eq!(
        max_leap.checked_sub(TimestampSpan::seconds(1)),
        Some(UtcTimestamp::MAX)
    );
}

#[test]
fn timestamp_difference_matches_day_local_leap_corrections_not_flattened_posix() {
    let mut values = Vec::new();
    for seconds in [
        MIN_SECONDS,
        MIN_SECONDS + 59,
        -172801,
        -172800,
        -86401,
        -86400,
        -61,
        -60,
        -1,
        0,
        59,
        60,
        86399,
        86400,
        86459,
        MAX_SECONDS,
    ] {
        for nanos in [
            0,
            1,
            999_999_999,
            1_000_000_000,
            1_250_000_000,
            1_999_999_999,
        ] {
            if let Some(legacy) = DateTime::<Utc>::from_timestamp(seconds, nanos) {
                values.push((
                    UtcTimestamp::from_unix_parts(seconds, nanos).unwrap(),
                    legacy,
                ));
            }
        }
    }
    for &(actual, legacy) in &values {
        for &(actual_rhs, legacy_rhs) in &values {
            let difference = actual.signed_duration_since(actual_rhs);
            assert_span(difference, legacy.signed_duration_since(legacy_rhs));
            assert_eq!(actual - actual_rhs, difference);
            assert_eq!(
                difference.cmp(&TimestampSpan::seconds(0)),
                legacy
                    .signed_duration_since(legacy_rhs)
                    .cmp(&LegacySpan::seconds(0))
            );
        }
    }
    let leap = calendar(2016, 12, 31, 23, 59, 60, 250_000_000);
    let midnight = calendar(2017, 1, 1, 0, 0, 0, 0);
    let same_posix = calendar(2017, 1, 1, 0, 0, 0, 250_000_000);
    assert!(leap < midnight);
    assert_eq!((midnight - leap).num_milliseconds(), -250);
    assert_eq!((same_posix - leap).num_nanoseconds(), Some(0));
    let later_minute = calendar(2017, 1, 1, 0, 0, 59, 0);
    assert_eq!((later_minute - leap).num_milliseconds(), 58_750);
}

#[test]
fn checked_operator_variants_and_assignments_share_the_same_contract() {
    for value in [
        UtcTimestamp::from_unix_parts(-1, 999_999_999).unwrap(),
        calendar(2016, 12, 31, 23, 59, 60, 250_000_000),
    ] {
        for span in [
            TimestampSpan::nanoseconds(1),
            TimestampSpan::milliseconds(-500),
            TimestampSpan::hours(1),
        ] {
            assert_eq!(value + span, value.checked_add(span).unwrap());
            assert_eq!(value - span, value.checked_sub(span).unwrap());
            let mut added = value;
            added += span;
            assert_eq!(added, value + span);
            let mut subtracted = value;
            subtracted -= span;
            assert_eq!(subtracted, value - span);
        }
    }
    assert!(catch_unwind(|| UtcTimestamp::MIN - TimestampSpan::nanoseconds(1)).is_err());
    assert!(catch_unwind(|| UtcTimestamp::MAX + TimestampSpan::nanoseconds(1)).is_err());
}

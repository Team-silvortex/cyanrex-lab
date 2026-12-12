//! T1c arithmetic against signed integer units and frozen Chrono 0.4.45 results.
//! No production clock, parser, database, network or call-site migration is exercised.
use cyanrex_engine::timestamp::{TimestampSpan, UtcTimestamp};
use std::{panic::catch_unwind, time::Duration as StdDuration};

const MIN_SECONDS: i64 = -8_334_601_228_800;
const MAX_SECONDS: i64 = 8_210_266_876_799;

const SECOND: i128 = 1_000_000_000;
const MAX_MILLIS: i128 = i64::MAX as i128;

fn assert_span(actual: TimestampSpan, nanos: i128) {
    assert_eq!(actual.num_seconds(), i64::try_from(nanos / SECOND).unwrap());
    assert_eq!(
        actual.num_milliseconds(),
        i64::try_from(nanos / 1_000_000).unwrap()
    );
    assert_eq!(actual.num_microseconds(), i64::try_from(nanos / 1000).ok());
    assert_eq!(actual.num_nanoseconds(), i64::try_from(nanos).ok());
    assert_eq!(
        actual.to_std().ok().map(|d| d.as_nanos()),
        u128::try_from(nanos).ok()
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
        (TimestampSpan::seconds(0), 0),
        (TimestampSpan::seconds(-1), -SECOND),
        (TimestampSpan::minutes(5), 300 * SECOND),
        (TimestampSpan::minutes(-5), -300 * SECOND),
        (TimestampSpan::hours(12), 43_200 * SECOND),
        (TimestampSpan::hours(-12), -43_200 * SECOND),
        (TimestampSpan::milliseconds(1234), 1_234_000_000),
        (TimestampSpan::milliseconds(-1234), -1_234_000_000),
        (
            TimestampSpan::milliseconds(i64::MAX),
            MAX_MILLIS * 1_000_000,
        ),
        (
            TimestampSpan::milliseconds(-i64::MAX),
            -MAX_MILLIS * 1_000_000,
        ),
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
        assert_span(TimestampSpan::nanoseconds(nanos), i128::from(nanos));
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
        let expected = i128::from(minutes) * 60 * SECOND;
        assert_eq!(actual.is_some(), expected.abs() <= MAX_MILLIS * 1_000_000);
        if let Some(actual) = actual {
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
        let expected = duration.as_nanos() as i128;
        assert_eq!(actual.is_ok(), expected <= MAX_MILLIS * 1_000_000);
        if let Ok(actual) = actual {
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
            i128::from(millis) * 1_000_000,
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
        TimestampSpan::seconds(0),
        TimestampSpan::nanoseconds(1),
        TimestampSpan::nanoseconds(-1),
        TimestampSpan::milliseconds(999),
        TimestampSpan::milliseconds(-999),
        TimestampSpan::seconds(1),
        TimestampSpan::seconds(-1),
        TimestampSpan::minutes(1),
        TimestampSpan::hours(-24),
        TimestampSpan::milliseconds(i64::MAX),
        TimestampSpan::milliseconds(-i64::MAX),
    ];
    // Each source tuple precedes the checked add and subtract results of all deltas.
    // "-" is overflow. Other cells store second displacement and raw result nanos.
    let mut rows = include_str!("fixtures/utc/shifts.txt").lines();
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
            let actual = UtcTimestamp::from_unix_parts(seconds, nanos);
            if nanos >= 1_000_000_000 && seconds.rem_euclid(60) != 59 {
                assert!(actual.is_none());
                continue;
            }
            let actual = actual.unwrap();
            let mut row = rows.next().unwrap().split_whitespace();
            assert_eq!(row.next().unwrap().parse::<i64>().unwrap(), seconds);
            assert_eq!(row.next().unwrap().parse::<u32>().unwrap(), nanos);
            for span in deltas {
                for result in [actual.checked_add(span), actual.checked_sub(span)] {
                    let cell = row.next().unwrap();
                    let expected = (cell != "-").then(|| {
                        let (delta, raw) = cell.split_once(':').unwrap();
                        (
                            seconds + delta.parse::<i64>().unwrap(),
                            raw.parse::<u32>().unwrap(),
                        )
                    });
                    assert_eq!(
                        result.map(|v| (v.unix_seconds(), v.subsec_nanoseconds())),
                        expected,
                        "{actual:?}, span {span:?}"
                    );
                }
            }
            assert_eq!(row.next(), None);
        }
    }
    assert_eq!(rows.next(), None);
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
            let value = UtcTimestamp::from_unix_parts(seconds, nanos);
            if nanos >= 1_000_000_000 && seconds.rem_euclid(60) != 59 {
                assert!(value.is_none());
                continue;
            }
            let flat = i128::from(seconds) * SECOND + i128::from(nanos);
            values.push((value.unwrap(), flat));
        }
    }
    // The legacy day-local correction to a signed POSIX difference is -1, 0 or +1
    // second. Preserve a separate result for every ordered pair, including ties.
    let corrections: Vec<_> = include_str!("fixtures/utc/difference.txt")
        .lines()
        .collect();
    assert_eq!(corrections.len(), values.len());
    for (&(actual, left), row) in values.iter().zip(corrections) {
        assert_eq!(row.len(), values.len());
        for (&(actual_rhs, right), cell) in values.iter().zip(row.bytes()) {
            let correction = match cell {
                b'-' => -SECOND,
                b'0' => 0,
                b'+' => SECOND,
                _ => panic!("invalid legacy leap correction"),
            };
            let expected = left - right + correction;
            let difference = actual.signed_duration_since(actual_rhs);
            assert_span(difference, expected);
            assert_eq!(actual - actual_rhs, difference);
            assert_eq!(difference.cmp(&TimestampSpan::seconds(0)), expected.cmp(&0));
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

//! Native clock compatibility on synthetic samples; no clock mutation, authority or SQL cutover.
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use cyanrex_engine::timestamp::UtcTimestamp;

fn assert_old_parts(reading: SystemTime, expected_millis: &str) {
    // Obtain the signed interval independently of the clock implementation's borrow rule.
    let signed_nanos = match reading.duration_since(UNIX_EPOCH) {
        Ok(d) => d.as_nanos() as i128,
        Err(e) => -(e.duration().as_nanos() as i128),
    };
    let value = UtcTimestamp::try_from(reading).unwrap();
    assert_eq!(
        (value.unix_seconds(), value.subsec_nanoseconds()),
        (
            signed_nanos.div_euclid(1_000_000_000) as i64,
            signed_nanos.rem_euclid(1_000_000_000) as u32
        )
    );
    assert!(
        !value.is_leap_second(),
        "SystemTime cannot supply an independent leap claim"
    );
    assert_eq!(value.to_rfc3339_millis_utc(), expected_millis);
}

#[test]
fn fixed_millis_always_has_three_digits_and_truncates_without_carrying() {
    for (seconds, nanos, expected) in [
        (0, 0, "1970-01-01T00:00:00.000Z"),
        (0, 1, "1970-01-01T00:00:00.000Z"),
        (0, 999_999, "1970-01-01T00:00:00.000Z"),
        (0, 1_000_000, "1970-01-01T00:00:00.001Z"),
        (0, 123_999_999, "1970-01-01T00:00:00.123Z"),
        (0, 999_999_999, "1970-01-01T00:00:00.999Z"),
        (-1, 0, "1969-12-31T23:59:59.000Z"),
        (-1, 999_999_999, "1969-12-31T23:59:59.999Z"),
    ] {
        let value = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
        let original_json = serde_json::to_string(&value).unwrap();
        assert_eq!(value.to_rfc3339_millis_utc(), expected);
        assert_eq!(
            (value.unix_seconds(), value.subsec_nanoseconds()),
            (seconds, nanos)
        );
        assert_eq!(
            serde_json::to_string(&value).unwrap(),
            original_json,
            "JSON remains AutoSi"
        );
    }
}

#[test]
fn fixed_millis_preserves_extended_years_full_bounds_and_independent_leap_spelling() {
    for (source, expected) in [
        ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00.000Z"),
        ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00.000Z"),
        ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00.000Z"),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00.000Z"),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999Z",
        ),
        ("2016-12-31T23:59:60Z", "2016-12-31T23:59:60.000Z"),
        ("1969-12-31T23:59:60.123456789Z", "1969-12-31T23:59:60.123Z"),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999Z",
        ),
    ] {
        let value = UtcTimestamp::parse_wire(source).unwrap();
        assert_eq!(value.to_rfc3339_millis_utc(), expected);
        assert_eq!(value.is_leap_second(), source.contains(":60"));
        assert_eq!(value.to_string(), source);
    }
}

#[test]
fn checked_system_time_conversion_keeps_epoch_and_signed_whole_seconds() {
    for (reading, expected) in [
        (UNIX_EPOCH, "1970-01-01T00:00:00.000Z"),
        (
            UNIX_EPOCH + Duration::from_secs(1),
            "1970-01-01T00:00:01.000Z",
        ),
        (
            UNIX_EPOCH - Duration::from_secs(1),
            "1969-12-31T23:59:59.000Z",
        ),
        (
            UNIX_EPOCH - Duration::from_secs(86_401),
            "1969-12-30T23:59:59.000Z",
        ),
        (
            UNIX_EPOCH + Duration::new(1, 123_400_000),
            "1970-01-01T00:00:01.123Z",
        ),
        (
            UNIX_EPOCH - Duration::new(1, 123_400_000),
            "1969-12-31T23:59:58.876Z",
        ),
    ] {
        assert_old_parts(reading, expected);
    }
}

#[cfg(unix)]
#[test]
fn checked_system_time_before_epoch_borrows_one_second_without_precision_loss() {
    for (duration, expected_seconds, expected_nanos, before, after) in [
        (
            Duration::from_nanos(1),
            -1,
            999_999_999,
            "1969-12-31T23:59:59.999Z",
            "1970-01-01T00:00:00.000Z",
        ),
        (
            Duration::new(1, 1),
            -2,
            999_999_999,
            "1969-12-31T23:59:58.999Z",
            "1970-01-01T00:00:01.000Z",
        ),
        (
            Duration::new(60, 123_456_789),
            -61,
            876_543_211,
            "1969-12-31T23:58:59.876Z",
            "1970-01-01T00:01:00.123Z",
        ),
        (
            Duration::new(0, 999_999_999),
            -1,
            1,
            "1969-12-31T23:59:59.000Z",
            "1970-01-01T00:00:00.999Z",
        ),
    ] {
        let reading = UNIX_EPOCH.checked_sub(duration).unwrap();
        let value = UtcTimestamp::try_from(reading).unwrap();
        assert_eq!(
            (value.unix_seconds(), value.subsec_nanoseconds()),
            (expected_seconds, expected_nanos)
        );
        assert_old_parts(reading, before);
        assert_old_parts(UNIX_EPOCH.checked_add(duration).unwrap(), after);
    }
}

#[cfg(all(target_os = "linux", target_pointer_width = "64"))]
#[test]
fn checked_system_time_full_legacy_bounds_and_adjacent_invalid_values_never_panic() {
    let earliest = UNIX_EPOCH
        .checked_sub(Duration::from_secs(8_334_601_228_800))
        .unwrap();
    let latest = UNIX_EPOCH
        .checked_add(Duration::new(8_210_266_876_799, 999_999_999))
        .unwrap();
    assert_eq!(UtcTimestamp::try_from(earliest).unwrap(), UtcTimestamp::MIN);
    assert_eq!(UtcTimestamp::try_from(latest).unwrap(), UtcTimestamp::MAX);
    for reading in [
        earliest.checked_sub(Duration::from_nanos(1)).unwrap(),
        latest.checked_add(Duration::from_nanos(1)).unwrap(),
        UNIX_EPOCH
            .checked_add(Duration::from_secs(i64::MAX as u64))
            .unwrap(),
        UNIX_EPOCH
            .checked_sub(Duration::from_secs(i64::MAX as u64))
            .unwrap(),
    ] {
        let result = std::panic::catch_unwind(|| UtcTimestamp::try_from(reading));
        let error = result.unwrap().unwrap_err();
        assert_eq!(
            error.to_string(),
            "system time is outside the UTC timestamp range"
        );
        assert_eq!(format!("{error:?}"), "TimestampClockError");
        assert!(std::error::Error::source(&error).is_none());
    }
}

#[cfg(all(target_os = "linux", target_pointer_width = "64"))]
#[test]
fn checked_system_time_deterministic_samples_match_old_conversion_across_the_range() {
    // Ordered Chrono 0.4.45 millis output for every generated SystemTime.
    let mut expected = include_str!("fixtures/utc/clock.txt").split_whitespace();
    let mut seed = 0x2f43_85bd_197c_a106_u64;
    for _ in 0..1024 {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        let seconds = (seed % 16_544_868_105_600) as i64 - 8_334_601_228_800;
        let nanos = (seed % 1_000_000_000) as u32;
        let reading = if seconds < 0 {
            UNIX_EPOCH
                .checked_sub(Duration::from_secs(seconds.unsigned_abs()))
                .unwrap()
                .checked_add(Duration::from_nanos(u64::from(nanos)))
                .unwrap()
        } else {
            UNIX_EPOCH
                .checked_add(Duration::new(seconds as u64, nanos))
                .unwrap()
        };
        assert_old_parts(reading, expected.next().unwrap());
    }
    assert_eq!(expected.next(), None);
}

#[test]
fn native_now_returns_an_ordinary_checked_value_without_claiming_monotonic_time() {
    let value = UtcTimestamp::now();
    assert!(!value.is_leap_second());
    assert_eq!(
        UtcTimestamp::from_unix_parts(value.unix_seconds(), value.subsec_nanoseconds()),
        Some(value)
    );
    let text = value.to_rfc3339_millis_utc();
    let fraction = text.rsplit_once('.').unwrap().1;
    assert_eq!(fraction.len(), 4);
    assert!(fraction.ends_with('Z') && fraction[..3].bytes().all(|byte| byte.is_ascii_digit()));
}

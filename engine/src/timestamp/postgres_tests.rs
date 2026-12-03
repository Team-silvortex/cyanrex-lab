//! Synthetic raw protocol vectors, never application records or a database migration.
use super::*;
use chrono::{DateTime, FixedOffset, Utc};

#[test]
fn binary_epoch_and_negative_microseconds_decode_without_rounding_or_leap_claims() {
    for (micros, text) in [
        (0_i64, "2000-01-01T00:00:00Z"),
        (-1, "1999-12-31T23:59:59.999999Z"),
        (1, "2000-01-01T00:00:00.000001Z"),
        (-946_684_800_000_001, "1969-12-31T23:59:59.999999Z"),
        (536_544_000_500_000, "2017-01-01T00:00:00.500Z"),
    ] {
        let value = decode_binary(&micros.to_be_bytes()).unwrap();
        assert_eq!(value.to_string(), text);
        assert!(!value.is_leap_second());
        assert_eq!(encode_micros(value).unwrap(), micros);
    }
}

#[test]
fn binary_decoder_checks_exact_width_infinity_and_complete_legacy_bounds() {
    for length in 0..=32 {
        if length != 8 {
            assert!(decode_binary(&vec![0; length]).is_err(), "length={length}");
        }
    }
    let min = -8_335_547_913_600_000_000_i64;
    let max = 8_209_320_191_999_999_999_i64;
    for (micros, text) in [
        (min, "-262143-01-01T00:00:00Z"),
        (max, "+262142-12-31T23:59:59.999999Z"),
    ] {
        assert_eq!(
            decode_binary(&micros.to_be_bytes()).unwrap().to_string(),
            text
        );
    }
    for micros in [
        i64::MIN,
        i64::MIN + 1,
        min - 1,
        max + 1,
        i64::MAX - 1,
        i64::MAX,
    ] {
        let result = std::panic::catch_unwind(|| decode_binary(&micros.to_be_bytes()));
        assert!(result.unwrap().is_err(), "out-of-range binary value");
    }
}

fn legacy_text(text: &str) -> Result<DateTime<Utc>, chrono::ParseError> {
    DateTime::<FixedOffset>::parse_from_str(text, "%Y-%m-%d %H:%M:%S%.f%#z")
        .map(|value| value.with_timezone(&Utc))
}

#[test]
fn text_decoder_retains_sql_whitespace_zone_and_numeric_grammar_not_wire_grammar() {
    for text in [
        "2026-12-03 01:02:03+00",
        "2026-12-03 01:02:03.123456+00",
        "2026-12-03 01:02:03+05:30",
        "2026-12-03 01:02:03-05:30",
        "2026-12-03 01:02:03+05",
        "2026-12-03 01:02:03+05:",
        "2026-12-03 01:02:03+05::   ",
        "2026-12-03 01:02:03+05 30",
        "2026-12-03 01:02:03−0530",
        "2026-12-03 01:02:03Z",
        "2026-12-03 01:02:03 z",
        "2026-12-03\t01:02:03+00",
        "2026-12-0301:02:03+00",
        "2026- 1- 2 1: 2: 3+00",
        "\u{2003}2026-12-03\u{2003}01:02:03+05:\u{2003}30",
        "2026-12-03 01:02:03.1234567890123+00",
        "2016-12-31 23:59:60.500+00",
        "0000-01-01 00:00:00+00",
        "-4712-01-01 00:00:00+00",
        "+10000-01-01 00:00:00+00",
        "+262142-12-31 23:59:59.999999+00",
    ] {
        let old = legacy_text(text).unwrap();
        let value = decode_text(text).unwrap();
        assert_eq!(
            (value.unix_seconds(), value.subsec_nanoseconds()),
            (old.timestamp(), old.timestamp_subsec_nanos()),
            "{text:?}"
        );
    }
}

#[test]
fn text_decoder_keeps_old_rejections_including_bc_and_unsigned_extended_output() {
    for text in [
        "infinity",
        "-infinity",
        "",
        "private-invalid-date",
        "🤔",
        "4713-01-01 00:00:00+00 BC",
        "10000-01-01 00:00:00+00",
        "262142-12-31 23:59:59.999999+00",
        "+262143-01-01 00:00:00+00",
        "2026-12-03T01:02:03+00",
        "2026-12-03t01:02:03+00",
        "2026 -12-03 01:02:03+00",
        "2026-12-03 01 :02:03+00",
        "2026-02-29 01:02:03+00",
        "2026-12-03 24:02:03+00",
        "2026-12-03 01:02:03+24",
        "2026-12-03 01:02:03+05:60",
        "2026-12-03 01:02:03+05:30:15",
        "2026-12-03 01:02:03-05:30:15",
        "2026-12-03 01:02:03UTC",
        "2026-12-03 01:02:03Z ",
        "2026-12-03 01:02:03+00:00 ",
        "2026-12-03 01:02:03.+00",
        "2026-12-03 01:02:03,123+00",
        "2026-12-03 01:02:03+0",
    ] {
        assert!(
            legacy_text(text).is_err(),
            "old grammar must reject {text:?}"
        );
        let result = std::panic::catch_unwind(|| decode_text(text));
        let error = result.unwrap().unwrap_err();
        assert_eq!(error.to_string(), "invalid PostgreSQL UTC timestamp");
        assert_eq!(format!("{error:?}"), "TimestampSqlError");
        assert!(std::error::Error::source(&error).is_none());
    }
}

#[test]
fn binary_decoder_is_checked_across_deterministic_full_width_inputs() {
    let mut seed = 0x6f81_0bd3_9c42_517a_u64;
    let mut accepted = 0;
    let mut rejected = 0;
    for _ in 0..4096 {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        let micros = seed as i64;
        let value = std::panic::catch_unwind(|| decode_binary(&micros.to_be_bytes())).unwrap();
        if let Ok(value) = value {
            accepted += 1;
            assert_eq!(encode_micros(value).unwrap(), micros);
            assert!(value.subsec_nanoseconds() < 1_000_000_000);
            assert_eq!(value.subsec_nanoseconds() % 1000, 0);
        } else {
            rejected += 1;
            assert!(!(-8_335_547_913_600_000_000..=8_209_320_191_999_999_999).contains(&micros));
        }
    }
    assert!(accepted > 3000 && rejected > 100);
}

#[test]
fn sql_text_character_boundary_mutations_match_the_old_parser_without_panics() {
    let mut inputs = std::collections::BTreeSet::new();
    for source in [
        "2026-12-03 01:02:03+00",
        "2026-12-03 01:02:03.12345678901+05:30",
        "2016-12-31 23:59:60.500-05",
        "-4712-01-01 00:00:00+00",
        "+262142-12-31 23:59:59.999999+00",
    ] {
        for index in source
            .char_indices()
            .map(|(index, _)| index)
            .chain([source.len()])
        {
            for inserted in [
                " ", "\t", "\u{2003}", "🤔", "\0", ":", "-", "+", "T", "Z", "0", "9",
            ] {
                inputs.insert(format!(
                    "{}{}{}",
                    &source[..index],
                    inserted,
                    &source[index..]
                ));
            }
            if let Some(next) = source[index..].chars().next() {
                inputs.insert(format!(
                    "{}{}",
                    &source[..index],
                    &source[index + next.len_utf8()..]
                ));
            }
        }
    }
    assert!(inputs.len() > 1500);
    let mut accepted = 0;
    let mut rejected = 0;
    for input in inputs {
        let old = legacy_text(&input);
        let value = std::panic::catch_unwind(|| decode_text(&input)).unwrap();
        match (old, value) {
            (Ok(old), Ok(value)) => {
                accepted += 1;
                assert_eq!(
                    (value.unix_seconds(), value.subsec_nanoseconds()),
                    (old.timestamp(), old.timestamp_subsec_nanos()),
                    "{input:?}"
                );
            }
            (Err(_), Err(_)) => rejected += 1,
            (old, value) => {
                panic!("SQL text grammar diverged for {input:?}: old={old:?} new={value:?}")
            }
        }
    }
    assert!(accepted > 100 && rejected > 1000);
}

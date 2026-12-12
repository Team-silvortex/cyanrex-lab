//! Deterministic perturbations against the pre-migration compatibility corpus.
use super::{check, frozen, Mode, ARCHIVE, RELEASE, RFC3339, WIRE};
use std::{collections::BTreeSet, panic::catch_unwind};

const SEEDS: &[&str] = &[
    "1970-01-01T00:00:00Z",
    "1969-12-31T23:59:59.999999999Z",
    "2024-02-29T12:34:56.123400Z",
    "2026-02-29T12:34:56Z",
    "2026-12-03t01:02:03z",
    "2026-12-03 01:02:03Z",
    "2026-1-2T1:2:3Z",
    " 2026- 1- 2T 1: 2: 3Z",
    "2026-12-03T01:02:03 uTc",
    "2026-12-03T01:02:03Z\n",
    "\u{2003}2026-12-03T01:02:03Z\u{a0}",
    "2026-\u{2003}12-03T\u{2003}01:02:03Z",
    "+1-1-1T0:0:0Z",
    "-0000-1-1T0:0:0Z",
    "-4712-01-01T00:00:00Z",
    "+10000-01-01T00:00:00Z",
    "-262143-01-01T00:00:00Z",
    "+262142-12-31T23:59:59.999999999Z",
    "+262142-12-31T23:59:60.999999999Z",
    "+262143-01-01T00:00:00+00:01",
    "-262143-01-01T00:00:00+00:01",
    "0000-01-01T00:00:00+23:59",
    "9999-12-31T23:59:59-23:59",
    "2016-12-31T23:59:60.250Z",
    "2017-01-01T00:59:60.250+01:00",
    "2016-12-31T12:34:60Z",
    "2026-12-03T01:02:03+0130",
    "2026-12-03T01:02:03+01::30",
    "2026-12-03T01:02:03+01\u{2003}::\t30",
    "2026-12-03T01:02:03\u{2212}01:30",
    "2026-12-03T01:02:03+23:59",
    "2026-12-03T01:02:03+24:00",
    "2026-12-03T01:02:03+00:60",
    "20261203-010203",
    "20161231-235960",
    "00000101-000000",
    "99991231-235960",
    "20260229-010203",
    "20261203-01020\u{ff13}",
    "2026-12-03T01:02:03\0Z",
    "\u{feff}2026-12-03T01:02:03Z",
];

const SYMBOLS: &[char] = &[
    '0', '1', '9', '+', '-', ':', '.', ',', 'T', 't', 'Z', 'z', 'U', ' ', '\t', '\n', '\0',
    '\u{2003}', '\u{a0}', '\u{2212}', '\u{2013}', '\u{ff13}', '\u{0661}', '\u{2028}', '\u{feff}',
];

fn long_inputs() -> Vec<String> {
    let zeros = "0".repeat(384);
    let digits = "9".repeat(1024);
    vec![
        format!("+{zeros}1-1-1T0:0:0Z"),
        format!("-{zeros}262143-01-01T00:00:00Z"),
        format!("+{zeros}262142-12-31T23:59:60Z"),
        format!("2026-12-03T01:02:03.123456789{digits}Z"),
        format!("2026-12-03T01:02:03.000000000{digits}Z"),
        format!("2016-12-31T23:59:60.123456789{digits}Z"),
    ]
}

fn perturb(seed: &str, seed_index: usize, corpus: &mut BTreeSet<String>) {
    corpus.insert(seed.to_owned());
    let mut boundaries: Vec<_> = seed.char_indices().map(|(index, _)| index).collect();
    boundaries.push(seed.len());
    // Bound work for the long numeric seeds while retaining their first and final boundaries.
    let stride = boundaries.len().div_ceil(64);
    for (position, &byte) in boundaries.iter().enumerate() {
        if position % stride != 0 && position + 1 != boundaries.len() {
            continue;
        }
        let symbol = SYMBOLS[(seed_index * 17 + position * 7) % SYMBOLS.len()];
        let mut inserted = seed.to_owned();
        inserted.insert(byte, symbol);
        corpus.insert(inserted);
        if let Some(original) = seed[byte..].chars().next() {
            let end = byte + original.len_utf8();
            let mut removed = seed.to_owned();
            removed.replace_range(byte..end, "");
            corpus.insert(removed);
            let mut substituted = seed.to_owned();
            substituted.replace_range(byte..end, &symbol.to_string());
            corpus.insert(substituted);
        }
    }
}

fn compare_all_modes(input: &str, expected: Option<frozen::Expected>) -> [bool; 4] {
    let mut accepted = [false; 4];
    for (index, mode) in Mode::ALL.into_iter().enumerate() {
        let oracle = expected.filter(|v| v.modes & mode.bit() != 0);
        let candidate = catch_unwind(|| mode.parse(input))
            .unwrap_or_else(|_| panic!("candidate panic in {mode:?}: {input:?}"));
        assert_eq!(
            candidate.is_ok(),
            oracle.is_some(),
            "acceptance mismatch in {mode:?}: {input:?}"
        );
        if let Some(oracle) = oracle {
            accepted[index] = true;
            let candidate = candidate.unwrap();
            assert_eq!(
                candidate.unix_seconds(),
                oracle.seconds,
                "{mode:?}: {input:?}"
            );
            assert_eq!(
                candidate.subsec_nanoseconds(),
                oracle.nanos,
                "{mode:?}: {input:?}"
            );
            assert_eq!(
                candidate.to_utc_string(),
                oracle.wire,
                "{mode:?}: {input:?}"
            );
        }
    }
    accepted
}

#[test]
fn deterministic_character_mutations_match_acceptance_and_values_in_every_mode() {
    let mut corpus = BTreeSet::new();
    for (index, seed) in SEEDS.iter().enumerate() {
        perturb(seed, index, &mut corpus);
    }
    for (index, seed) in long_inputs().iter().enumerate() {
        perturb(seed, SEEDS.len() + index, &mut corpus);
    }
    assert!(
        (2_000..=7_000).contains(&corpus.len()),
        "bounded synthetic corpus: {}",
        corpus.len()
    );
    let reference = frozen::cases(
        &corpus,
        include_str!("../fixtures/utc/wire.txt"),
        WIRE | RFC3339 | ARCHIVE | RELEASE,
    );
    let mut accepted = [0; 4];
    let mut rejected = [0; 4];
    for (input, expected) in corpus.iter().zip(reference) {
        for (index, success) in compare_all_modes(input, expected).into_iter().enumerate() {
            if success {
                accepted[index] += 1;
            } else {
                rejected[index] += 1;
            }
        }
    }
    for index in 0..4 {
        assert!(
            accepted[index] > 0 && rejected[index] > 0,
            "both outcomes must run for {:?}",
            Mode::ALL[index]
        );
    }
}

#[test]
fn long_leading_zero_years_and_fraction_truncation_keep_fixed_public_values() {
    let inputs = long_inputs();
    for (input, mask, expected) in [
        (&inputs[0], WIRE | RELEASE, "0001-01-01T00:00:00Z"),
        (&inputs[1], WIRE | RELEASE, "-262143-01-01T00:00:00Z"),
        (&inputs[2], WIRE | RELEASE, "+262142-12-31T23:59:60Z"),
        (&inputs[3], WIRE | RFC3339, "2026-12-03T01:02:03.123456789Z"),
        (&inputs[4], WIRE | RFC3339, "2026-12-03T01:02:03Z"),
        (&inputs[5], WIRE | RFC3339, "2016-12-31T23:59:60.123456789Z"),
    ] {
        check(input, mask, expected);
    }
    check("20161231-235960", ARCHIVE, "2016-12-31T23:59:60Z");
}

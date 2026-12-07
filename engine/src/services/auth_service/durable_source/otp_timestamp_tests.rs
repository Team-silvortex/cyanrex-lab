//! Independent legacy-time/HMAC oracle, frozen before the prepared OTP carrier cutover.
//! Public algorithm fixtures only; no database, public clock seam or authentication claim.
use super::super::otp_consumption::{self, ConsumptionError, Watermark};
use super::*;
use chrono::{DateTime, Utc};
use hmac::{Hmac, Mac};
use sha1::Sha1;
use sha2::{Digest, Sha256};

const SECRET: &str = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const KEY: &[u8] = b"12345678901234567890";
const OTHER_KEY: &[u8] = b"public-fixture-key-96927";
const LOW: i64 = 910_737;
const HIGH: i64 = 910_738;
const COLLISION: &str = "911617";
const LAST: i64 = 8_210_266_876_799;
const PARTS: &[(i64, u32)] = &[
    (-8_334_601_228_800, 0),
    (-61, 0),
    (-60, 999_999_999),
    (-31, 999_999_999),
    (-30, 0),
    (-1, 0),
    (-1, 999_999_999),
    (-1, 1_000_000_000),
    (-1, 1_999_999_999),
    (0, 0),
    (0, 1),
    (29, 999_999_999),
    (30, 0),
    (59, 999_999_999),
    (59, 1_000_000_000),
    (59, 1_999_999_999),
    (269, 999_999_999),
    (270, 0),
    (299, 999_999_999),
    (300, 0),
    (329, 999_999_999),
    (330, 0),
    (359, 999_999_999),
    (360, 0),
    (1_483_228_799, 999_999_999),
    (1_483_228_799, 1_250_000_000),
    (1_483_228_799, 1_999_999_999),
    (1_483_228_800, 250_000_000),
    (128_849_019_360, 0),
    (LAST, 999_999_999),
    (LAST, 1_999_999_999),
];

fn subject(seconds: i64, nanos: u32) -> crate::timestamp::UtcTimestamp {
    crate::timestamp::UtcTimestamp::from_unix_parts(seconds, nanos).unwrap()
}

fn legacy(seconds: i64, nanos: u32) -> DateTime<Utc> {
    DateTime::from_timestamp(seconds, nanos).unwrap()
}

fn independent_code(key: &[u8], counter: u64) -> String {
    let mut mac = Hmac::<Sha1>::new_from_slice(key).unwrap();
    mac.update(&counter.to_be_bytes());
    let digest = mac.finalize().into_bytes();
    let offset = usize::from(digest[19] & 15);
    let number = u32::from_be_bytes(digest[offset..offset + 4].try_into().unwrap());
    format!("{:06}", (number & 0x7fff_ffff) % 1_000_000)
}

fn independent_candidates(
    secret: &str,
    otp: &str,
    at: DateTime<Utc>,
) -> Option<(Vec<u8>, String, Vec<i64>)> {
    if at.timestamp() < 0 {
        return None;
    }
    let normalized = otp.trim();
    if normalized.len() != 6 || !normalized.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    let encoded: String = secret
        .trim()
        .to_ascii_uppercase()
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect();
    let decoded = data_encoding::BASE32.decode(encoded.as_bytes()).ok()?;
    if decoded.is_empty() {
        return None;
    }
    let current = at.timestamp().div_euclid(30);
    let matched = [current - 1, current, current + 1]
        .into_iter()
        .filter(|counter| {
            *counter >= 0 && independent_code(&decoded, *counter as u64) == normalized
        })
        .collect();
    Some((decoded, normalized.to_owned(), matched))
}

#[derive(Debug, PartialEq, Eq)]
struct LegacyProposal {
    counter: i64,
    binding: [u8; 32],
}

fn independent_proposal(
    secret: &str,
    otp: &str,
    at: DateTime<Utc>,
    previous: i64,
) -> Option<LegacyProposal> {
    if secret.len() > 128 || otp.len() > 64 {
        return None;
    }
    let (decoded, normalized, matched) = independent_candidates(secret, otp, at)?;
    if matched.iter().any(|counter| *counter <= previous) {
        return None;
    }
    let counter = *matched.last()?;
    let mut binding = Sha256::new();
    binding.update(b"cyanrex.prepared-otp-consumption.v1\0");
    binding.update((decoded.len() as u64).to_be_bytes());
    binding.update(decoded);
    binding.update(normalized);
    Some(LegacyProposal {
        counter,
        binding: binding.finalize().into(),
    })
}

fn check(secret: &str, otp: &str, seconds: i64, nanos: u32, previous: i64) {
    let at = subject(seconds, nanos);
    let old = legacy(seconds, nanos);
    let expected_valid = independent_candidates(secret, otp, old)
        .is_some_and(|(_, _, candidates)| !candidates.is_empty());
    assert_eq!(verify_at(secret, otp, at), expected_valid);
    let expected = independent_proposal(secret, otp, old, previous);
    let actual =
        otp_consumption::prepare(secret, otp, at, Watermark::from_stored(previous).unwrap());
    match (actual, expected) {
        (Ok(pending), Some(expected)) => {
            assert_eq!(pending.previous().stored(), previous);
            assert_eq!(pending.next().stored(), expected.counter);
            assert_eq!(pending.recheck(secret, otp, at), Ok(()));
        }
        (Err(error), None) => assert_eq!(error, ConsumptionError::InvalidCredentials),
        _ => panic!("prepared OTP differs from the independent legacy oracle"),
    }
}

#[test]
fn supplied_parts_preserve_legacy_matching_and_exact_consumption_counter() {
    let mut comparisons = 0;
    for &(seconds, nanos) in PARTS {
        let current = seconds.div_euclid(30).max(0);
        let mut codes = vec!["invalid".to_owned(), independent_code(KEY, u64::MAX)];
        for drift in -2..=2 {
            codes.push(independent_code(KEY, (current + drift).max(0) as u64));
        }
        for code in codes {
            for previous in [-1, 0, (current - 1).max(0), current, current + 1, i64::MAX] {
                check(SECRET, &code, seconds, nanos, previous);
                comparisons += 1;
            }
        }
    }
    assert_eq!(PARTS.len(), 31);
    assert_eq!(comparisons, 1_302);
}

#[test]
fn raw_leap_fraction_neither_advances_a_counter_nor_rescues_negative_floor_seconds() {
    for nanos in [1_000_000_000, 1_999_999_999] {
        assert!(!verify_at(
            SECRET,
            &independent_code(KEY, 0),
            subject(-1, nanos)
        ));
        assert!(verify_at(
            SECRET,
            &independent_code(KEY, 0),
            subject(59, nanos)
        ));
        assert!(!verify_at(
            SECRET,
            &independent_code(KEY, 3),
            subject(59, nanos)
        ));
        check(SECRET, &independent_code(KEY, 0), -1, nanos, -1);
        check(SECRET, &independent_code(KEY, 0), 59, nanos, -1);
        check(SECRET, &independent_code(KEY, 3), 59, nanos, -1);
    }
}

#[test]
fn collision_rechecks_keep_original_watermark_and_cannot_retarget_a_later_step() {
    assert_eq!(independent_code(KEY, LOW as u64), COLLISION);
    assert_eq!(independent_code(KEY, HIGH as u64), COLLISION);
    let times = [(LOW - 1) * 30, LOW * 30, (HIGH + 1) * 30];
    for initial in times {
        for previous in [-1, LOW - 1, LOW, HIGH, i64::MAX] {
            let Some(expected) =
                independent_proposal(SECRET, COLLISION, legacy(initial, 0), previous)
            else {
                check(SECRET, COLLISION, initial, 0, previous);
                continue;
            };
            let pending = otp_consumption::prepare(
                SECRET,
                COLLISION,
                subject(initial, 0),
                Watermark::from_stored(previous).unwrap(),
            )
            .unwrap();
            for later in times {
                let proposed = independent_proposal(SECRET, COLLISION, legacy(later, 0), previous);
                let valid = proposed.as_ref() == Some(&expected);
                assert_eq!(
                    pending
                        .recheck(SECRET, COLLISION, subject(later, 0))
                        .is_ok(),
                    valid
                );
            }
        }
    }
}

#[test]
fn final_binding_preserves_normalization_and_rejects_a_same_code_different_key() {
    let other = data_encoding::BASE32.encode(OTHER_KEY);
    let lower = SECRET.to_ascii_lowercase();
    let spaced = format!(" \t{}\n{} ", &lower[..16], &lower[16..]);
    let padded = "\u{2003}403154\u{00a0}";
    assert_eq!(independent_code(KEY, 10), "403154");
    assert_eq!(independent_code(OTHER_KEY, 10), "403154");
    let pending = otp_consumption::prepare(
        &spaced,
        padded,
        subject(300, 0),
        Watermark::from_stored(-1).unwrap(),
    )
    .unwrap();
    let initial = independent_proposal(&spaced, padded, legacy(300, 0), -1).unwrap();
    for (key, code) in [
        (SECRET, "403154"),
        (&lower, padded),
        (&other, "403154"),
        (SECRET, "000000"),
        ("", "403154"),
    ] {
        let proposal = independent_proposal(key, code, legacy(300, 0), -1);
        assert_eq!(
            pending.recheck(key, code, subject(300, 0)).is_ok(),
            proposal.as_ref() == Some(&initial)
        );
    }
}

#[tokio::test]
async fn actual_private_otp_functions_and_source_clock_callback_require_owned_utc() {
    use crate::timestamp::UtcTimestamp;
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };

    let _: fn(&str, &str, UtcTimestamp) -> bool = verify_at;
    type Prepare = fn(
        &str,
        &str,
        UtcTimestamp,
        Watermark,
    )
        -> std::result::Result<otp_consumption::PendingConsumption, ConsumptionError>;
    let _: Prepare = otp_consumption::prepare;
    type Recheck = fn(
        &otp_consumption::PendingConsumption,
        &str,
        &str,
        UtcTimestamp,
    ) -> std::result::Result<(), ConsumptionError>;
    let _: Recheck = otp_consumption::PendingConsumption::recheck;
    let native: fn(&DurableAuthSource) -> UtcTimestamp = DurableAuthSource::otp_now;
    let pool = crate::sqlx_compat::PgPoolOptions::new()
        .connect_lazy("postgres://synthetic@127.0.0.1/unused")
        .unwrap();
    let mut source = DurableAuthSource::new(pool, uuid::Uuid::from_u128(6301).try_into().unwrap());
    let before = UtcTimestamp::now();
    let sampled = native(&source);
    let after = UtcTimestamp::now();
    assert!(before <= sampled && sampled <= after);
    let samples = [
        UtcTimestamp::from_unix_parts(-1, 1_250_000_000).unwrap(),
        UtcTimestamp::from_unix_parts(59, 1_999_999_999).unwrap(),
        UtcTimestamp::MAX,
    ];
    let count = Arc::new(AtomicUsize::new(0));
    let observed = count.clone();
    source.otp_clock = Some(Arc::new(move || {
        samples[observed.fetch_add(1, Ordering::SeqCst)]
    }));
    assert_eq!(source.otp_now(), samples[0]);
    assert_eq!(source.clone().otp_now(), samples[1]);
    assert_eq!(source.otp_now(), samples[2]);
    assert_eq!(count.load(Ordering::SeqCst), 3);
}

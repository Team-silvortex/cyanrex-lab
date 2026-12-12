//! Frozen output of the v0.7.7 synthetic tests with Chrono 0.4.45.
//!
//! To reproduce `wire.txt`, run that revision's `Mode::oracle` for every sorted perturbation.
//! Combine successful mode bits after checking that all successful parses agree on the instant.
//! For `sql.txt`, use the SQL text test's `legacy_text` and bit 1 for success. Record
//! `timestamp()`, `timestamp_subsec_nanos()` and `to_rfc3339_opts(SecondsFormat::AutoSi, true)`.
//! Group identical (mask, seconds, nanos, normalized spelling) rows by zero-based input index.
//! The header pins total inputs, accepted inputs and SHA-256 of the length-prefixed inputs.
//! Unlisted inputs fail every mode.
//!
//! The same baseline produced `clock.txt` from the SystemTime loop in its original order
//! (Millis, UTC), `shifts.txt` from each checked add/sub pair and `difference.txt` from the
//! correction in whole seconds between each signed duration and the raw tuple difference.
//! Keep these independent of the implementation under test.
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

#[derive(Clone, Copy, Debug)]
pub struct Expected {
    pub modes: u8,
    pub seconds: i64,
    pub nanos: u32,
    pub wire: &'static str,
}

pub fn cases(
    inputs: &BTreeSet<String>,
    fixture: &'static str,
    allowed: u8,
) -> Vec<Option<Expected>> {
    // Indexes are meaningful only against the exact same ordered string corpus.
    let mut digest = Sha256::new();
    for input in inputs {
        digest.update((input.len() as u64).to_be_bytes());
        digest.update(input.as_bytes());
    }
    let mut rows = fixture.lines();
    let mut header = rows.next().unwrap().split_whitespace();
    assert_eq!(
        header.next().unwrap().parse::<usize>().unwrap(),
        inputs.len()
    );
    let accepted = header.next().unwrap().parse::<usize>().unwrap();
    assert_eq!(header.next().unwrap(), format!("{:x}", digest.finalize()));
    assert_eq!(header.next(), None);

    let mut expected = vec![None; inputs.len()];
    for row in rows {
        let mut fields = row.split_whitespace();
        let value = Expected {
            modes: fields.next().unwrap().parse().unwrap(),
            seconds: fields.next().unwrap().parse().unwrap(),
            nanos: fields.next().unwrap().parse().unwrap(),
            wire: fields.next().unwrap(),
        };
        assert!(value.modes != 0 && value.modes & !allowed == 0);
        assert!(fields.clone().next().is_some(), "missing input indexes");
        for index in fields {
            let slot = &mut expected[index.parse::<usize>().unwrap()];
            assert!(
                slot.replace(value).is_none(),
                "duplicate input index {index}"
            );
        }
    }
    assert_eq!(expected.iter().flatten().count(), accepted);
    expected
}

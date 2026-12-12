#![cfg(target_os = "linux")]
//! Only the local historical outcome may reach stdout.

#[path = "../src/bin/cyanrex-discovery/announce_output.rs"]
mod announce_output;

use cyanrex_engine::services::federation_mdns::AnnouncementOutcome;
use serde_json::{json, Value};

#[test]
fn every_outcome_has_one_fixed_bounded_line_and_only_withdrawal_reports_a_count() {
    assert_eq!(announce_output::MAX_OUTPUT_BYTES, 512);
    for (outcome, name, replies) in [
        (
            AnnouncementOutcome::Withdrawn { replies: 0 },
            "withdrawn",
            Some(0),
        ),
        (
            AnnouncementOutcome::Withdrawn { replies: u16::MAX },
            "withdrawn",
            Some(u16::MAX),
        ),
        (
            AnnouncementOutcome::ExistingResponse,
            "existing_response",
            None,
        ),
        (AnnouncementOutcome::CompetingProbe, "competing_probe", None),
        (AnnouncementOutcome::Conflict, "conflict", None),
    ] {
        let bytes = announce_output::encode(outcome).unwrap();
        assert!(bytes.len() <= announce_output::MAX_OUTPUT_BYTES);
        assert_eq!(bytes.last(), Some(&b'\n'));
        assert_eq!(bytes.iter().filter(|byte| **byte == b'\n').count(), 1);
        assert_eq!(
            serde_json::from_slice::<Value>(&bytes).unwrap(),
            json!({
                "schema_version":1,"kind":"unverified_lan_announcement",
                "verified":false,"name_ownership_verified":false,
                "outcome":name,"withdrawal_sent":replies.is_some(),"replies":replies
            })
        );
    }
}

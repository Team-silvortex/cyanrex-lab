#![cfg(target_os = "linux")]
//! Presence and browsing share the same unverified candidate vocabulary and output budget.

#[path = "../src/bin/cyanrex-discovery/output.rs"]
mod output;
#[path = "../src/bin/cyanrex-discovery/presence_output.rs"]
mod presence_output;

use cyanrex_engine::services::{
    federation_discovery::{
        lan::{CacheTime, LanCandidateCache, LanDiscoveredCandidate, LanSource},
        DiscoveryPolicy, ProtocolRange,
    },
    federation_mdns::PresenceOutcome,
};
use serde_json::{json, Value};

fn observation(address: &str) -> LanDiscoveredCandidate {
    let policy = DiscoveryPolicy::new(
        "a".repeat(64).parse().unwrap(),
        ProtocolRange::new(1, 2).unwrap(),
        vec!["cyanrex.task.v1".parse().unwrap()],
        vec![],
    )
    .unwrap();
    let mut cache = LanCandidateCache::new(policy, vec![1], 1).unwrap();
    let raw = serde_json::to_vec(&json!({
        "schema_version":1, "node_fingerprint":"b".repeat(64),
        "authority_id":"8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol":{"min":2,"max":3}, "offered_capabilities":["cyanrex.task.v1"],
        "required_capabilities":[], "issued_at":1000, "expires_at":1100,
        "hints":[{"kind":"direct","address":address}]
    }))
    .unwrap();
    let time = CacheTime::new(1010, 5).unwrap();
    cache
        .observe(&LanSource::new(1, "peer").unwrap(), &raw, 30, time)
        .unwrap();
    cache.snapshot(time).unwrap().remove(0)
}

fn decode(outcome: PresenceOutcome) -> Value {
    let bytes = presence_output::encode(outcome).unwrap();
    assert!(bytes.len() <= 256 * 1024);
    assert_eq!(bytes.last(), Some(&b'\n'));
    assert_eq!(bytes.iter().filter(|byte| **byte == b'\n').count(), 1);
    serde_json::from_slice(&bytes).unwrap()
}

#[test]
fn successful_withdrawal_keeps_the_browse_schema_for_each_unverified_candidate() {
    for candidates in [vec![], vec![observation("10.23.0.2:4433"); 64]] {
        let snapshot: Value =
            serde_json::from_slice(&output::encode(&candidates).unwrap()).unwrap();
        assert_eq!(
            decode(PresenceOutcome::Withdrawn {
                replies: 2,
                queries: 3,
                candidates
            }),
            json!({
                "schema_version":1, "kind":"unverified_lan_presence",
                "snapshot_only":true, "verified":false, "name_ownership_verified":false,
                "outcome":"withdrawn", "withdrawal_sent":true, "replies":2, "queries":3,
                "candidates":snapshot["candidates"]
            })
        );
    }
}

#[test]
fn conflicts_never_report_partial_statistics_or_an_empty_snapshot() {
    for (outcome, name) in [
        (PresenceOutcome::ExistingResponse, "existing_response"),
        (PresenceOutcome::CompetingProbe, "competing_probe"),
        (PresenceOutcome::Conflict, "conflict"),
    ] {
        assert_eq!(
            decode(outcome),
            json!({
                "schema_version":1, "kind":"unverified_lan_presence",
                "snapshot_only":true, "verified":false, "name_ownership_verified":false,
                "outcome":name, "withdrawal_sent":false, "replies":null, "queries":null,
                "candidates":null
            })
        );
    }
}

#[test]
fn excess_or_out_of_profile_observations_reject_the_entire_line() {
    let valid = observation("10.23.0.2:4433");
    for candidates in [
        vec![valid.clone(); 65],
        vec![valid, observation("[fd12:3456::7]:4433")],
    ] {
        assert_eq!(
            presence_output::encode(PresenceOutcome::Withdrawn {
                replies: 0,
                queries: 0,
                candidates
            }),
            Err(())
        );
    }
}

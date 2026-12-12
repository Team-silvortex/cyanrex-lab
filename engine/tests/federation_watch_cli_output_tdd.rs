#![cfg(target_os = "linux")]
//! The stream reports the latest observation, never a cumulative list or a grant.

#[path = "../src/bin/cyanrex-discovery/output.rs"]
mod output;
#[path = "../src/bin/cyanrex-discovery/watch_output.rs"]
mod watch_output;

use cyanrex_engine::services::{
    federation_discovery::{
        lan::{CacheTime, LanCandidateCache, LanDiscoveredCandidate, LanSource},
        DiscoveryPolicy, ProtocolRange,
    },
    federation_mdns::{PresenceOutcome, PresencePhase, PresenceSnapshot},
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

fn snapshot(phase: PresencePhase) -> PresenceSnapshot {
    PresenceSnapshot {
        revision: 23,
        phase,
        candidates: vec![],
    }
}

fn row(snapshot: &PresenceSnapshot, outcome: Option<&PresenceOutcome>) -> Value {
    let bytes = watch_output::encode(snapshot, outcome).unwrap();
    assert!(bytes.len() <= output::MAX_OUTPUT_BYTES);
    assert_eq!(bytes.last(), Some(&b'\n'));
    assert_eq!(bytes.iter().filter(|b| **b == b'\n').count(), 1);
    serde_json::from_slice(&bytes).unwrap()
}

fn expected(phase: &str, outcome: Option<&str>, candidates: Value) -> Value {
    json!({
        "schema_version":1, "kind":"unverified_lan_watch", "snapshot_only":true,
        "verified":false, "name_ownership_verified":false, "revision":23,
        "phase":phase, "candidates":candidates, "outcome":outcome,
        "withdrawal_sent":phase=="withdrawn",
    })
}

#[test]
fn active_rows_reuse_the_browse_schema_and_are_complete_even_when_empty() {
    for candidates in [vec![], vec![observation("10.23.0.2:4433"); 64]] {
        let browse: Value = serde_json::from_slice(&output::encode(&candidates).unwrap()).unwrap();
        let mut active = snapshot(PresencePhase::Active);
        active.candidates = candidates;
        assert_eq!(
            row(&active, None),
            expected("active", None, browse["candidates"].clone())
        );
    }
}

#[test]
fn invalid_active_candidates_reject_the_entire_row() {
    let valid = observation("10.23.0.2:4433");
    for candidates in [
        vec![valid.clone(); 65],
        vec![valid, observation("[fd12:3456::7]:4433")],
    ] {
        let mut active = snapshot(PresencePhase::Active);
        active.candidates = candidates;
        assert_eq!(watch_output::encode(&active, None), Err(()));
    }
}

#[test]
fn non_active_phases_never_replay_candidates_or_report_premature_withdrawal() {
    for (phase, name) in [
        (PresencePhase::Probing, "probing"),
        (PresencePhase::Stopping, "stopping"),
    ] {
        assert_eq!(
            row(&snapshot(phase), None),
            expected(name, None, Value::Null)
        );
    }
    let outcome = PresenceOutcome::Withdrawn {
        replies: 2,
        queries: 3,
        candidates: vec![observation("10.23.0.2:4433")],
    };
    assert_eq!(
        row(&snapshot(PresencePhase::Withdrawn), Some(&outcome)),
        expected("withdrawn", Some("withdrawn"), Value::Null)
    );
    for (outcome, name) in [
        (PresenceOutcome::ExistingResponse, "existing_response"),
        (PresenceOutcome::CompetingProbe, "competing_probe"),
        (PresenceOutcome::Conflict, "conflict"),
    ] {
        assert_eq!(
            row(&snapshot(PresencePhase::Conflict), Some(&outcome)),
            expected("conflict", Some(name), Value::Null)
        );
    }
}

#[test]
fn no_line_for_incomplete_mismatched_or_failed_terminal_states() {
    for phase in [
        PresencePhase::Withdrawn,
        PresencePhase::Conflict,
        PresencePhase::Cancelled,
        PresencePhase::Failed,
    ] {
        assert_eq!(watch_output::encode(&snapshot(phase), None), Err(()));
    }
    let outcome = PresenceOutcome::Withdrawn {
        replies: 0,
        queries: 0,
        candidates: vec![],
    };
    for phase in [
        PresencePhase::Probing,
        PresencePhase::Active,
        PresencePhase::Stopping,
        PresencePhase::Conflict,
        PresencePhase::Cancelled,
        PresencePhase::Failed,
    ] {
        assert_eq!(
            watch_output::encode(&snapshot(phase), Some(&outcome)),
            Err(())
        );
    }
    assert_eq!(
        watch_output::encode(
            &snapshot(PresencePhase::Withdrawn),
            Some(&PresenceOutcome::Conflict)
        ),
        Err(())
    );
}

#[test]
fn idle_waits_do_not_repeat_rows_and_the_join_is_required_for_the_terminal_row() {
    let mut next = [
        (23, 23, PresencePhase::Probing),
        (23, 24, PresencePhase::Active),
        (24, 24, PresencePhase::Active),
        (24, 28, PresencePhase::Active),
        (28, 30, PresencePhase::Withdrawn),
    ]
    .into_iter();
    let mut bytes = vec![];
    let terminal = watch_output::updates(
        snapshot(PresencePhase::Probing),
        |after| {
            let (expected, revision, phase) = next.next().unwrap();
            assert_eq!(after, expected);
            PresenceSnapshot {
                revision,
                ..snapshot(phase)
            }
        },
        |current| {
            bytes.extend(watch_output::encode(current, None)?);
            Ok::<_, ()>(())
        },
    )
    .unwrap();
    let rows = serde_json::Deserializer::from_slice(&bytes)
        .into_iter::<Value>()
        .map(|value| value.unwrap()["revision"].as_u64().unwrap())
        .collect::<Vec<_>>();
    assert_eq!(rows, [23, 24, 28]);
    assert_eq!(terminal.revision, 30);
    assert_eq!(terminal.phase, PresencePhase::Withdrawn);
}

#[test]
fn a_failed_write_ends_observation_without_waiting_for_another_revision() {
    let result = watch_output::updates(
        snapshot(PresencePhase::Active),
        |_| panic!("must return to the watch owner immediately"),
        |_| Err(74),
    );
    assert!(matches!(result, Err(74)));
}

use super::*;
use cyanrex_engine::services::federation_discovery::lan::{
    CacheTime, LanCandidateCache, LanSource,
};

fn observed(instance: &str) -> LanDiscoveredCandidate {
    let local = "a".repeat(64).parse().unwrap();
    let mut cache = LanCandidateCache::new(policy(&local, 3).unwrap(), vec![1], 8).unwrap();
    let offer = serde_json::to_vec(&serde_json::json!({
        "schema_version":1, "node_fingerprint":"b".repeat(64),
        "authority_id":"8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol":{"min":2,"max":4}, "offered_capabilities":[], "required_capabilities":[],
        "issued_at":1000,"expires_at":1050,"hints":[{"kind":"direct","address":"10.3.4.5:4433"}]
    }))
    .unwrap();
    let now = CacheTime::new(1001, 1).unwrap();
    cache
        .observe(&LanSource::new(1, instance).unwrap(), &offer, 5, now)
        .unwrap();
    cache.snapshot(now).unwrap().pop().unwrap()
}

#[test]
fn only_one_live_matching_observation_can_confirm_an_explicit_selection() {
    let row = observed("peer");
    let selected = Selection {
        pin: "b".repeat(64).parse().unwrap(),
        instance: "peer",
        protocol: 3,
        target: "10.3.4.5:4433".parse().unwrap(),
    };
    let check = |selection: &Selection, elapsed, unix| {
        selection.matches(std::slice::from_ref(&row), elapsed, unix)
    };
    assert!(check(&selected, 5, 1005));
    assert!(!check(&selected, 6, 1005));
    assert!(!check(&selected, 5, 1050));
    assert!(!selected.matches(&[], 2, 1002));
    assert!(!selected.matches(&[row.clone(), observed("other")], 2, 1002));
    assert!(!check(
        &Selection {
            instance: "another",
            ..selected.clone()
        },
        2,
        1002
    ));
    assert!(!check(
        &Selection {
            protocol: 2,
            ..selected.clone()
        },
        2,
        1002
    ));
    assert!(!check(
        &Selection {
            pin: "c".repeat(64).parse().unwrap(),
            ..selected.clone()
        },
        2,
        1002
    ));
    for endpoint in ["10.3.4.6:4433", "10.3.4.5:4434"] {
        assert!(!check(
            &Selection {
                target: endpoint.parse().unwrap(),
                ..selected.clone()
            },
            2,
            1002
        ));
    }
}

#[test]
fn subnet_must_contain_distinct_private_host_addresses() {
    let source = "10.3.4.2".parse().unwrap();
    let mask = "255.255.255.0".parse().unwrap();
    for ip in [
        "10.3.5.2",
        "10.3.4.0",
        "10.3.4.255",
        "10.3.4.2",
        "10.3.4.254",
        "8.8.8.8",
    ] {
        assert_eq!(
            on_link(source, mask, ip.parse().unwrap()),
            ip == "10.3.4.254"
        );
    }
}

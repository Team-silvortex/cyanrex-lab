//! Registry wall-clock policy remains distinct from signatures, job leases and execution clocks.
use super::*;
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    time::SystemTime,
};

fn registry(ttl: Duration, retention: Duration) -> RunnerAgentRegistry {
    RunnerAgentRegistry::new(
        Some("synthetic-test-token-at-least-32-bytes".into()),
        ttl,
        retention,
    )
    .unwrap()
}

fn registration(id: &str) -> RunnerAgentRegisterRequest {
    RunnerAgentRegisterRequest {
        agent_id: id.into(),
        protocol_version: 1,
        agent_version: "synthetic-v1".into(),
        isolation: RunnerAgentIsolation::VirtualMachine,
        max_concurrent: 2,
        capabilities: vec!["bpftool".into(), "btf".into(), "bpftool".into()],
        labels: BTreeMap::from([("synthetic-label".into(), "synthetic-value".into())]),
    }
}

fn heartbeat(id: &str) -> RunnerAgentHeartbeatRequest {
    RunnerAgentHeartbeatRequest {
        agent_id: id.into(),
        state: RunnerAgentState::Draining,
        active_jobs: 1,
        available_slots: 1,
        kernel_release: Some(" synthetic-kernel ".into()),
        message: Some(" synthetic-message ".into()),
    }
}

fn record(id: &str, last_seen_at: UtcTimestamp) -> AgentRecord {
    AgentRecord {
        agent_id: id.into(),
        protocol_version: 1,
        agent_version: "synthetic-v1".into(),
        isolation: RunnerAgentIsolation::VirtualMachine,
        state: RunnerAgentState::Degraded,
        max_concurrent: 2,
        active_jobs: 1,
        available_slots: 1,
        capabilities: vec!["bpftool".into()],
        labels: BTreeMap::new(),
        kernel_release: None,
        message: None,
        registered_at: last_seen_at,
        last_seen_at,
    }
}

fn native() -> UtcTimestamp {
    UtcTimestamp::try_from(SystemTime::now()).unwrap()
}

#[test]
fn registration_and_heartbeat_keep_native_brackets_single_samples_and_full_fractional_ttl() {
    let ttl = Duration::new(7, 123_456_789);
    let registry = registry(ttl, Duration::new(20, 987_654_321));
    let before = native();
    let registered = registry.register(registration("synthetic-agent")).unwrap();
    let after = native();
    assert!(before <= registered.registered_at && registered.registered_at <= after);
    assert_eq!(registered.registered_at, registered.last_seen_at);
    assert_eq!(
        registered.expires_at - registered.last_seen_at,
        TimestampSpan::from_std(ttl).unwrap()
    );
    assert_eq!(registered.state, RunnerAgentState::Healthy);
    assert_eq!(registered.active_jobs, 0);
    assert_eq!(registered.available_slots, 2);
    assert_eq!(registered.capabilities, ["bpftool", "btf"]);
    let before = native();
    let updated = registry.heartbeat(heartbeat("synthetic-agent")).unwrap();
    let after = native();
    assert!(before <= updated.last_seen_at && updated.last_seen_at <= after);
    assert_eq!(updated.registered_at, registered.registered_at);
    assert_eq!(
        updated.expires_at - updated.last_seen_at,
        TimestampSpan::from_std(ttl).unwrap()
    );
    assert_eq!(updated.state, RunnerAgentState::Draining);
    assert_eq!(updated.active_jobs, 1);
    assert_eq!(updated.available_slots, 1);
    assert_eq!(updated.kernel_release.as_deref(), Some("synthetic-kernel"));
    assert_eq!(updated.message.as_deref(), Some("synthetic-message"));
    assert_eq!(updated.labels, registered.labels);
}

#[test]
fn expiry_is_strictly_after_the_exact_full_span_without_replacing_reported_state_or_capacity() {
    let ttl = Duration::new(10, 123_456_789);
    let registry = registry(ttl, Duration::from_secs(20));
    let seen: UtcTimestamp = "2000-01-01T00:00:00.000000001Z".parse().unwrap();
    for state in [
        RunnerAgentState::Healthy,
        RunnerAgentState::Degraded,
        RunnerAgentState::Draining,
        RunnerAgentState::Offline,
    ] {
        let mut stored = record("synthetic-agent", seen);
        stored.state = state;
        let expiry = seen + TimestampSpan::from_std(ttl).unwrap();
        assert_eq!(
            registry
                .view(&stored, expiry - TimestampSpan::nanoseconds(1))
                .state,
            state
        );
        let exact = registry.view(&stored, expiry);
        assert_eq!(exact.state, state);
        assert_eq!(exact.expires_at, expiry);
        let late = registry.view(&stored, expiry + TimestampSpan::nanoseconds(1));
        assert_eq!(late.state, RunnerAgentState::Offline);
        assert_eq!(late.active_jobs, 1);
        assert_eq!(late.available_slots, 1);
        assert_eq!(stored.state, state);
        assert_eq!(stored.last_seen_at, seen);
    }
}

#[test]
fn retention_equality_is_kept_one_nanosecond_later_is_pruned_and_future_seen_stays() {
    let retention = Duration::new(20, 123_456_789);
    let registry = registry(Duration::from_secs(10), retention);
    let seen: UtcTimestamp = "2000-01-01T00:00:00.000000001Z".parse().unwrap();
    let boundary = seen + TimestampSpan::from_std(retention).unwrap();
    for (now, retained) in [
        (boundary - TimestampSpan::nanoseconds(1), true),
        (boundary, true),
        (boundary + TimestampSpan::nanoseconds(1), false),
        (seen - TimestampSpan::seconds(10), true),
    ] {
        let mut agents =
            HashMap::from([("synthetic-agent".into(), record("synthetic-agent", seen))]);
        registry.prune(&mut agents, now);
        assert_eq!(agents.len(), usize::from(retained));
        if retained {
            assert_eq!(agents["synthetic-agent"].last_seen_at, seen);
        }
    }
}

#[test]
fn raw_leap_expiry_and_retention_match_independent_chrono_operand_local_arithmetic() {
    let cases = [
        "1969-12-31T23:59:59.999999999Z",
        "1969-12-31T23:59:60.250Z",
        "2016-12-31T23:59:59.999999999Z",
        "2016-12-31T23:59:60.250Z",
        "2017-01-01T00:00:00.250Z",
        "2017-01-01T00:00:01Z",
    ];
    let timeouts = [
        Duration::ZERO,
        Duration::from_nanos(1),
        Duration::from_millis(750),
        Duration::new(1, 250_000_000),
    ];
    // Chrono 0.4.45 observations indexed by (seen, timeout). Each tuple stores the
    // expiry and the first sample index where the agent is offline or pruned.
    // Index 6 means no sample crosses that boundary. These can differ at leaps.
    let observations = [
        [
            ("1969-12-31T23:59:59.999999999Z", 1, 1),
            ("1970-01-01T00:00:00Z", 2, 1),
            ("1970-01-01T00:00:00.749999999Z", 2, 2),
            ("1970-01-01T00:00:01.249999999Z", 2, 2),
        ],
        [
            ("1969-12-31T23:59:60.250Z", 2, 2),
            ("1969-12-31T23:59:60.250000001Z", 2, 2),
            ("1970-01-01T00:00:00Z", 2, 2),
            ("1970-01-01T00:00:00.500Z", 2, 2),
        ],
        [
            ("2016-12-31T23:59:59.999999999Z", 3, 3),
            ("2017-01-01T00:00:00Z", 4, 3),
            ("2017-01-01T00:00:00.749999999Z", 5, 5),
            ("2017-01-01T00:00:01.249999999Z", 6, 6),
        ],
        [
            ("2016-12-31T23:59:60.250Z", 4, 5),
            ("2016-12-31T23:59:60.250000001Z", 4, 5),
            ("2017-01-01T00:00:00Z", 4, 6),
            ("2017-01-01T00:00:00.500Z", 5, 6),
        ],
        [
            ("2017-01-01T00:00:00.250Z", 5, 5),
            ("2017-01-01T00:00:00.250000001Z", 5, 5),
            ("2017-01-01T00:00:01Z", 6, 6),
            ("2017-01-01T00:00:01.500Z", 6, 6),
        ],
        [
            ("2017-01-01T00:00:01Z", 6, 6),
            ("2017-01-01T00:00:01.000000001Z", 6, 6),
            ("2017-01-01T00:00:01.750Z", 6, 6),
            ("2017-01-01T00:00:02.250Z", 6, 6),
        ],
    ];
    assert_eq!(cases.len(), observations.len());
    for (seen_idx, input) in cases.into_iter().enumerate() {
        let stored = record("synthetic-agent", input.parse().unwrap());
        for (span_idx, timeout) in timeouts.into_iter().enumerate() {
            let registry = registry(timeout, timeout);
            let (expiry, offline, prune) = observations[seen_idx][span_idx];
            for (now_idx, now_input) in cases.into_iter().enumerate() {
                let now: UtcTimestamp = now_input.parse().unwrap();
                let view = registry.view(&stored, now);
                assert_eq!(view.expires_at.to_utc_string(), expiry);
                assert_eq!(view.state == RunnerAgentState::Offline, now_idx >= offline);
                let mut agents = HashMap::from([("synthetic-agent".into(), stored.clone())]);
                registry.prune(&mut agents, now);
                assert_eq!(agents.len(), usize::from(now_idx < prune));
            }
        }
    }
}

#[test]
fn inventory_native_generation_sorting_online_counts_and_all_read_prune_entrypoints_stay() {
    let registry = registry(Duration::from_secs(10), Duration::from_secs(20));
    let future: UtcTimestamp = "2100-01-01T00:00:00Z".parse().unwrap();
    registry
        .agents()
        .insert("z-agent".into(), record("z-agent", future));
    let mut offline = record("a-agent", future);
    offline.state = RunnerAgentState::Offline;
    registry.agents().insert("a-agent".into(), offline);
    registry
        .agents()
        .insert("old-agent".into(), record("old-agent", UtcTimestamp::MIN));
    let before = native();
    let inventory = registry.inventory();
    let after = native();
    assert!(before <= inventory.generated_at && inventory.generated_at <= after);
    assert!(inventory.enabled);
    assert_eq!(inventory.total_agents, 2);
    assert_eq!(inventory.online_agents, 1);
    assert_eq!(
        inventory
            .agents
            .iter()
            .map(|agent| agent.agent_id.as_str())
            .collect::<Vec<_>>(),
        ["a-agent", "z-agent"]
    );
    assert_eq!(inventory.agents[0].state, RunnerAgentState::Offline);
    assert_eq!(inventory.agents[1].state, RunnerAgentState::Degraded);
    assert!(!registry.agents().contains_key("old-agent"));
    registry
        .agents()
        .insert("old-agent".into(), record("old-agent", UtcTimestamp::MIN));
    let mut ids = registry.active_agent_ids();
    ids.sort();
    assert_eq!(ids, ["a-agent", "z-agent"]);
    assert!(!registry.agents().contains_key("old-agent"));
    registry
        .agents()
        .insert("old-agent".into(), record("old-agent", UtcTimestamp::MIN));
    assert!(registry.agent("old-agent").is_none());
    assert!(!registry.agents().contains_key("old-agent"));
    assert_eq!(registry.agent("z-agent").unwrap().last_seen_at, future);
}

#[test]
fn reregister_resets_time_and_runtime_metadata_in_place_even_at_shared_capacity() {
    let registry = registry(Duration::from_secs(10), Duration::from_secs(20));
    let future: UtcTimestamp = "2100-01-01T00:00:00Z".parse().unwrap();
    for index in 0..MAX_REGISTERED_AGENTS {
        let id = format!("agent-{index:03}");
        registry.agents().insert(id.clone(), record(&id, future));
    }
    let cloned = registry.clone();
    assert!(matches!(
        cloned.register(registration("overflow-agent")),
        Err(RunnerAgentRegistryError::Invalid(_))
    ));
    let mut request = registration("agent-000");
    request.agent_version = "synthetic-v2".into();
    request.max_concurrent = 3;
    let before = native();
    let replacement = cloned.register(request).unwrap();
    let after = native();
    assert!(before <= replacement.registered_at && replacement.registered_at <= after);
    assert_eq!(replacement.registered_at, replacement.last_seen_at);
    assert_eq!(replacement.state, RunnerAgentState::Healthy);
    assert_eq!(replacement.active_jobs, 0);
    assert_eq!(replacement.available_slots, 3);
    assert_eq!(replacement.kernel_release, None);
    assert_eq!(replacement.message, None);
    assert_eq!(replacement.agent_version, "synthetic-v2");
    assert_eq!(registry.agents().len(), MAX_REGISTERED_AGENTS);
    assert_eq!(
        registry.agent("agent-000").unwrap().last_seen_at,
        replacement.last_seen_at
    );
}

#[test]
fn invalid_registration_and_invalid_heartbeat_state_do_not_reach_prune_or_mutate_records() {
    // A malformed timeout would panic in view/prune; invalid input must return before either.
    let registry = registry(Duration::MAX, Duration::MAX);
    registry
        .agents()
        .insert("old-agent".into(), record("old-agent", UtcTimestamp::MIN));
    let mut request = registration("synthetic-agent");
    request.protocol_version = 2;
    assert!(matches!(
        registry.register(request),
        Err(RunnerAgentRegistryError::Invalid(_))
    ));
    let mut request = heartbeat("old-agent");
    request.state = RunnerAgentState::Offline;
    assert!(matches!(
        registry.heartbeat(request),
        Err(RunnerAgentRegistryError::Invalid(_))
    ));
    assert_eq!(registry.agents().len(), 1);
    assert_eq!(
        registry.agents()["old-agent"].last_seen_at,
        UtcTimestamp::MIN
    );
}

#[test]
fn capacity_invalid_heartbeat_prunes_first_but_leaves_selected_record_unchanged() {
    let registry = registry(Duration::from_secs(10), Duration::from_secs(20));
    registry.register(registration("synthetic-agent")).unwrap();
    registry
        .agents()
        .insert("old-agent".into(), record("old-agent", UtcTimestamp::MIN));
    let before = registry.agent("synthetic-agent").unwrap();
    // Reinsert after agent() performed its own prune, so heartbeat must perform this prune.
    registry
        .agents()
        .insert("old-agent".into(), record("old-agent", UtcTimestamp::MIN));
    let mut request = heartbeat("synthetic-agent");
    request.active_jobs = 2;
    request.available_slots = 1;
    assert!(matches!(
        registry.heartbeat(request),
        Err(RunnerAgentRegistryError::Invalid(_))
    ));
    assert!(!registry.agents().contains_key("old-agent"));
    let after = registry.agent("synthetic-agent").unwrap();
    assert_eq!(
        serde_json::to_value(after).unwrap(),
        serde_json::to_value(before).unwrap()
    );
}

#[test]
fn out_of_range_ttl_and_retention_keep_original_expect_prefixes_and_no_insert() {
    let ttl_registry = registry(Duration::MAX, Duration::MAX);
    let failure = catch_unwind(AssertUnwindSafe(|| {
        ttl_registry.register(registration("synthetic-agent"))
    }))
    .err()
    .unwrap();
    let text = failure
        .downcast_ref::<String>()
        .map(String::as_str)
        .unwrap();
    assert!(text.contains("agent heartbeat TTL is within chrono range"));
    assert!(ttl_registry.agents().is_empty());
    let retention_registry = registry(Duration::from_secs(10), Duration::MAX);
    let failure = catch_unwind(AssertUnwindSafe(|| retention_registry.inventory()))
        .err()
        .unwrap();
    let text = failure
        .downcast_ref::<String>()
        .map(String::as_str)
        .unwrap();
    assert!(text.contains("agent retention is within chrono range"));
    assert!(retention_registry.agents().is_empty());
}

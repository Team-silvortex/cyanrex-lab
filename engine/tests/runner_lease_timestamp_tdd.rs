//! Serialize-only Runner display compatibility, frozen before the owned-time cutover.
//! Supplied DTO values do not acquire slots, authorize execution or define monotonic deadlines.
use chrono::{DateTime, Utc};
use cyanrex_engine::{
    models::runner::{RunnerLeaseView, RunnerOverview, RunnerStatus},
    timestamp::UtcTimestamp,
};
use serde::Serialize;
use serde_json::{json, Value};

const TIMES: &[(&str, &str)] = &[
    ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
    ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
    ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
    ("1970-01-01T00:00:01.123400Z", "1970-01-01T00:00:01.123400Z"),
    (
        "1970-01-01T00:00:01.123456789Z",
        "1970-01-01T00:00:01.123456789Z",
    ),
    (
        "1970-01-01T08:00:01.123400+08:00",
        "1970-01-01T00:00:01.123400Z",
    ),
    (
        "1969-12-31T23:59:59.999999999Z",
        "1969-12-31T23:59:59.999999999Z",
    ),
    ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
    ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
    ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
    ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
    ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
    (
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:59.999999999Z",
    ),
    ("1969-12-31T23:59:60.250Z", "1969-12-31T23:59:60.250Z"),
    ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
    ("2017-01-01T00:59:60.250+01:00", "2016-12-31T23:59:60.250Z"),
    (
        "+262142-12-31T23:59:60.999999999Z",
        "+262142-12-31T23:59:60.999999999Z",
    ),
];

#[derive(Debug, Clone, Serialize)]
struct LegacyLeaseView {
    runner_id: String,
    username: String,
    runtime_backend: String,
    started_at: DateTime<Utc>,
    deadline: DateTime<Utc>,
}

fn legacy_view(started_at: &str, deadline: &str) -> LegacyLeaseView {
    LegacyLeaseView {
        runner_id: "synthetic-runner".into(),
        username: "synthetic-owner".into(),
        runtime_backend: "aya".into(),
        started_at: started_at.parse().unwrap(),
        deadline: deadline.parse().unwrap(),
    }
}

fn view(started_at: &str, deadline: &str) -> RunnerLeaseView {
    RunnerLeaseView {
        runner_id: "synthetic-runner".into(),
        username: "synthetic-owner".into(),
        runtime_backend: "aya".into(),
        started_at: started_at.parse().unwrap(),
        deadline: deadline.parse().unwrap(),
    }
}

fn status() -> RunnerStatus {
    RunnerStatus {
        mode: "literal-mode".into(),
        isolation: "literal-isolation".into(),
        instance_id: "synthetic-instance".into(),
        max_concurrent: 9,
        max_per_user: 4,
        active_total: 3,
        active_for_current_user: 1,
        available_slots: 6,
        execution_timeout_seconds: 45,
    }
}

fn expected(started_at: &str, deadline: &str) -> Value {
    json!({
        "runner_id": "synthetic-runner", "username": "synthetic-owner",
        "runtime_backend": "aya", "started_at": started_at, "deadline": deadline
    })
}

#[test]
fn independent_old_chrono_lease_oracle_matches_literal_json_precision_and_years() {
    for &(input, canonical) in TIMES {
        let old = legacy_view(input, input);
        assert_eq!(
            serde_json::to_value(&old).unwrap(),
            expected(canonical, canonical)
        );
        assert_eq!(old.clone().started_at, old.started_at);
        assert!(format!("{old:?}").contains("LegacyLeaseView"));
    }
}

#[test]
fn actual_lease_view_keeps_both_fields_and_exact_old_serialized_bytes() {
    for &(input, canonical) in TIMES {
        // Vary either time independently: a DTO must not normalize/invent duration coherence.
        for (start, end, canonical_start, canonical_end) in [
            (
                input,
                "1970-01-01T00:00:00Z",
                canonical,
                "1970-01-01T00:00:00Z",
            ),
            (
                "1970-01-01T00:00:00Z",
                input,
                "1970-01-01T00:00:00Z",
                canonical,
            ),
        ] {
            let current = view(start, end);
            let old = legacy_view(start, end);
            assert_eq!(
                serde_json::to_vec(&current).unwrap(),
                serde_json::to_vec(&old).unwrap()
            );
            let actual = serde_json::to_value(&current).unwrap();
            assert_eq!(actual, expected(canonical_start, canonical_end));
            assert_eq!(actual.as_object().unwrap().len(), 5);
        }
    }
}

#[test]
fn lease_view_clone_and_debug_keep_the_original_public_capabilities() {
    let current = view("2016-12-31T23:59:60.250Z", "1969-12-31T23:59:59.999999999Z");
    let mut cloned = current.clone();
    cloned.runner_id.push_str("-clone");
    cloned.username.push_str("-clone");
    cloned.runtime_backend.push_str("-clone");
    assert_eq!(current.runner_id, "synthetic-runner");
    assert_eq!(current.username, "synthetic-owner");
    assert_eq!(current.runtime_backend, "aya");
    assert_eq!(cloned.started_at, current.started_at);
    assert_eq!(cloned.deadline, current.deadline);
    assert!(format!("{current:?}").contains("RunnerLeaseView"));
}

#[test]
fn overview_preserves_complete_shape_and_supplied_vector_order_including_ties() {
    let mut tied = view("1970-01-01T00:00:02Z", "1970-01-01T00:00:03Z");
    tied.runner_id = "z-first-tied".into();
    let mut second_tied = tied.clone();
    second_tied.runner_id = "a-second-tied".into();
    let oldest = view("1970-01-01T00:00:01Z", "1970-01-01T00:00:02Z");
    let overview = RunnerOverview {
        status: status(),
        active_leases: vec![tied, oldest, second_tied],
    };
    let actual = serde_json::to_value(overview.clone()).unwrap();
    assert_eq!(actual.as_object().unwrap().len(), 2);
    assert_eq!(
        actual["status"],
        json!({
            "mode": "literal-mode", "isolation": "literal-isolation",
            "instance_id": "synthetic-instance", "max_concurrent": 9, "max_per_user": 4,
            "active_total": 3, "active_for_current_user": 1, "available_slots": 6,
            "execution_timeout_seconds": 45
        })
    );
    let leases = actual["active_leases"].as_array().unwrap();
    assert_eq!(leases.len(), 3);
    assert_eq!(leases[0]["runner_id"], "z-first-tied");
    assert_eq!(leases[1]["started_at"], "1970-01-01T00:00:01Z");
    assert_eq!(leases[2]["runner_id"], "a-second-tied");
    assert_eq!(overview.active_leases.len(), 3);
    assert!(format!("{overview:?}").contains("RunnerOverview"));
}

#[test]
fn empty_overview_keeps_an_explicit_empty_vector() {
    let overview = RunnerOverview {
        status: status(),
        active_leases: vec![],
    };
    assert_eq!(
        serde_json::to_value(overview).unwrap()["active_leases"],
        json!([])
    );
}

fn owned_started_at(value: &RunnerLeaseView) -> UtcTimestamp {
    value.started_at
}

fn owned_deadline(value: &RunnerLeaseView) -> UtcTimestamp {
    value.deadline
}

#[test]
fn actual_lease_time_fields_are_owned_for_read_and_write_without_raw_value_flattening() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let owned = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
        let mut current = view("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z");
        current.started_at = owned;
        current.deadline = owned;
        assert_eq!(owned_started_at(&current), owned);
        assert_eq!(owned_deadline(&current), owned);
        assert_eq!(owned_started_at(&current).unix_seconds(), seconds);
        assert_eq!(owned_started_at(&current).subsec_nanoseconds(), nanos);
        assert_eq!(
            serde_json::to_value(current).unwrap(),
            expected(input, input)
        );
    }
}

//! Runner Agent DTO compatibility, frozen against actual Chrono carriers before migration.
//! Synthetic serde values are not registration, credentials, heartbeat or execution evidence.
use chrono::{DateTime, Utc};
use cyanrex_engine::models::runner_agent::{
    RunnerAgentHeartbeatRequest, RunnerAgentInventory, RunnerAgentIsolation,
    RunnerAgentRegisterRequest, RunnerAgentRegistrationResponse, RunnerAgentState, RunnerAgentView,
};
use cyanrex_engine::timestamp::UtcTimestamp;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

const TIMES: &[(&str, &str)] = &[
    ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
    ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
    ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
    (
        "1970-01-01T08:00:00.123400+08:00",
        "1970-01-01T00:00:00.123400Z",
    ),
    (
        "1970-01-01T00:00:01.000000001Z",
        "1970-01-01T00:00:01.000000001Z",
    ),
    (
        "1970-01-01T00:59:59.999999999+01:00",
        "1969-12-31T23:59:59.999999999Z",
    ),
    (
        "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
        "2026-12-03T01:02:03Z",
    ),
    ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
    ("2026-12-03t01:02:03z", "2026-12-03T01:02:03Z"),
    ("2026-12-03T09:02:03+0800", "2026-12-03T01:02:03Z"),
    ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
    ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
    ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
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
    (
        "2016-12-31T23:59:60.123456789999Z",
        "2016-12-31T23:59:60.123456789Z",
    ),
];

const TIME_FIELDS: &[&str] = &["registered_at", "last_seen_at", "expires_at"];
const VIEW_FIELDS: &[&str] = &[
    "agent_id",
    "protocol_version",
    "agent_version",
    "isolation",
    "state",
    "max_concurrent",
    "active_jobs",
    "available_slots",
    "capabilities",
    "labels",
    "kernel_release",
    "message",
    "registered_at",
    "last_seen_at",
    "expires_at",
];

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyView {
    agent_id: String,
    protocol_version: u16,
    agent_version: String,
    isolation: RunnerAgentIsolation,
    state: RunnerAgentState,
    max_concurrent: u16,
    active_jobs: u16,
    available_slots: u16,
    capabilities: Vec<String>,
    labels: BTreeMap<String, String>,
    kernel_release: Option<String>,
    message: Option<String>,
    registered_at: DateTime<Utc>,
    last_seen_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyInventory {
    generated_at: DateTime<Utc>,
    enabled: bool,
    total_agents: usize,
    online_agents: usize,
    agents: Vec<LegacyView>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyRegistration {
    #[serde(flatten)]
    agent: LegacyView,
    credential: String,
    signature_scheme: String,
}

fn expected_view(time: &str) -> Value {
    json!({
        "agent_id": "synthetic-agent", "protocol_version": 1, "agent_version": "synthetic-v1",
        "isolation": "virtual_machine", "state": "degraded", "max_concurrent": 3,
        "active_jobs": 2, "available_slots": 1, "capabilities": ["z", "a", "z"],
        "labels": {"z": "not a timestamp", "a": "synthetic"},
        "kernel_release": null, "message": "synthetic / 检查边界\nnot authority",
        "registered_at": time, "last_seen_at": time, "expires_at": time
    })
}

fn expected_inventory(time: &str) -> Value {
    json!({"generated_at": time, "enabled": false, "total_agents": 9, "online_agents": 7,
        "agents": [expected_view(time)]})
}

fn expected_registration(time: &str) -> Value {
    let mut value = expected_view(time);
    value["credential"] = json!("synthetic-not-a-real-credential");
    value["signature_scheme"] = json!("synthetic-scheme");
    value
}

fn same_decode<Current: DeserializeOwned + Serialize, Old: DeserializeOwned + Serialize>(
    text: &str,
) {
    let current = serde_json::from_str::<Current>(text);
    let old = serde_json::from_str::<Old>(text);
    assert_eq!(
        current.is_ok(),
        old.is_ok(),
        "old/current acceptance mismatch"
    );
    if let (Ok(current), Ok(old)) = (current, old) {
        assert_eq!(
            serde_json::to_value(current).unwrap(),
            serde_json::to_value(old).unwrap()
        );
    }
}

fn view_parity(value: &Value) {
    same_decode::<RunnerAgentView, LegacyView>(&value.to_string());
}

#[test]
fn actual_old_view_fields_and_independent_chrono_oracle_keep_literal_time_corpus() {
    for &(input, canonical) in TIMES {
        let wanted = expected_view(canonical);
        for field in TIME_FIELDS {
            let mut original = wanted.clone();
            original[field] = json!(input);
            let current: RunnerAgentView = serde_json::from_value(original.clone()).unwrap();
            let old: LegacyView = serde_json::from_value(original).unwrap();
            assert_eq!(serde_json::to_value(&current).unwrap(), wanted);
            assert_eq!(
                serde_json::to_vec(&current).unwrap(),
                serde_json::to_vec(&old).unwrap()
            );
            assert_eq!(wanted.as_object().unwrap().len(), 15);
        }
    }
}

#[test]
fn inventory_and_flatten_registration_keep_whole_shape_and_all_timestamp_inputs() {
    for &(input, canonical) in TIMES {
        let mut inventory = expected_inventory(canonical);
        inventory["generated_at"] = json!(input);
        for field in TIME_FIELDS {
            inventory["agents"][0][field] = json!(input);
        }
        let current: RunnerAgentInventory = serde_json::from_value(inventory.clone()).unwrap();
        let old: LegacyInventory = serde_json::from_value(inventory).unwrap();
        assert_eq!(
            serde_json::to_value(&current).unwrap(),
            expected_inventory(canonical)
        );
        assert_eq!(
            serde_json::to_vec(&current).unwrap(),
            serde_json::to_vec(&old).unwrap()
        );

        let mut registration = expected_registration(canonical);
        for field in TIME_FIELDS {
            registration[field] = json!(input);
        }
        let current: RunnerAgentRegistrationResponse =
            serde_json::from_value(registration.clone()).unwrap();
        let old: LegacyRegistration = serde_json::from_value(registration).unwrap();
        assert_eq!(
            serde_json::to_value(&current).unwrap(),
            expected_registration(canonical)
        );
        assert_eq!(
            serde_json::to_vec(&current).unwrap(),
            serde_json::to_vec(&old).unwrap()
        );
        assert_eq!(
            serde_json::to_value(&current)
                .unwrap()
                .as_object()
                .unwrap()
                .len(),
            17
        );
        assert!(serde_json::to_value(current)
            .unwrap()
            .get("agent")
            .is_none());
    }
}

#[test]
fn old_timestamp_invalid_types_dates_ranges_and_missing_required_fields_stay_rejected() {
    let valid = expected_view("2000-01-01T00:00:00Z");
    for field in TIME_FIELDS {
        for invalid in [
            Value::Null,
            json!(0),
            json!(true),
            json!([]),
            json!({"time": "2000-01-01T00:00:00Z"}),
            json!(""),
            json!("2000-01-01"),
            json!("2000-01-01T00:00:00"),
            json!("2026-02-30T00:00:00Z"),
            json!("2000-01-01T24:00:00Z"),
            json!("2000-01-01T00:00:61Z"),
            json!("+262143-01-01T00:00:00Z"),
            json!("-262144-12-31T23:59:59Z"),
            json!("infinity"),
            json!("-infinity"),
            json!("+262142-12-31T23:59:59-00:01"),
            json!("-262143-01-01T00:00:00+00:01"),
        ] {
            let mut original = valid.clone();
            original[field] = invalid;
            assert!(serde_json::from_value::<RunnerAgentView>(original.clone()).is_err());
            view_parity(&original);
            let mut flattened = original;
            flattened["credential"] = json!("synthetic-not-a-real-credential");
            flattened["signature_scheme"] = json!("synthetic-scheme");
            assert!(
                serde_json::from_value::<RunnerAgentRegistrationResponse>(flattened.clone())
                    .is_err()
            );
            same_decode::<RunnerAgentRegistrationResponse, LegacyRegistration>(
                &flattened.to_string(),
            );
        }
    }
    for field in VIEW_FIELDS {
        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove(*field);
        view_parity(&missing);
        let optional = matches!(*field, "kernel_release" | "message");
        assert_eq!(
            serde_json::from_value::<RunnerAgentView>(missing).is_ok(),
            optional,
            "missing {field}"
        );
        if !optional {
            let mut null = valid.clone();
            null[field] = Value::Null;
            assert!(
                serde_json::from_value::<RunnerAgentView>(null.clone()).is_err(),
                "null {field}"
            );
            view_parity(&null);
        }
    }
}

#[test]
fn generated_at_is_required_and_keeps_the_same_old_timestamp_rejections() {
    for invalid in [
        Value::Null,
        json!(0),
        json!(false),
        json!(""),
        json!("infinity"),
        json!("2000-01-01"),
    ] {
        let mut value = expected_inventory("2000-01-01T00:00:00Z");
        value["generated_at"] = invalid;
        assert!(serde_json::from_value::<RunnerAgentInventory>(value.clone()).is_err());
        same_decode::<RunnerAgentInventory, LegacyInventory>(&value.to_string());
    }
    let mut missing = expected_inventory("2000-01-01T00:00:00Z");
    missing.as_object_mut().unwrap().remove("generated_at");
    assert!(serde_json::from_value::<RunnerAgentInventory>(missing.clone()).is_err());
    same_decode::<RunnerAgentInventory, LegacyInventory>(&missing.to_string());
    for field in [
        "generated_at",
        "enabled",
        "total_agents",
        "online_agents",
        "agents",
    ] {
        for null in [false, true] {
            let mut value = expected_inventory("2000-01-01T00:00:00Z");
            if null {
                value[field] = Value::Null;
            } else {
                value.as_object_mut().unwrap().remove(field);
            }
            assert!(serde_json::from_value::<RunnerAgentInventory>(value.clone()).is_err());
            same_decode::<RunnerAgentInventory, LegacyInventory>(&value.to_string());
        }
    }
    for field in VIEW_FIELDS
        .iter()
        .copied()
        .chain(["credential", "signature_scheme"])
    {
        for null in [false, true] {
            let mut value = expected_registration("2000-01-01T00:00:00Z");
            if null {
                value[field] = Value::Null;
            } else {
                value.as_object_mut().unwrap().remove(field);
            }
            let optional = matches!(field, "kernel_release" | "message");
            assert_eq!(
                serde_json::from_value::<RunnerAgentRegistrationResponse>(value.clone()).is_ok(),
                optional,
                "flatten missing/null {field}"
            );
            same_decode::<RunnerAgentRegistrationResponse, LegacyRegistration>(&value.to_string());
        }
    }
}

#[test]
fn unknown_keys_remain_ignored_but_every_known_map_duplicate_is_rejected() {
    let time = "2000-01-01T00:00:00Z";
    let mut future = expected_view(time);
    future["future_metadata"] = json!({"time": "infinity", "ignored": [null, true]});
    let actual: RunnerAgentView = serde_json::from_value(future.clone()).unwrap();
    assert_eq!(serde_json::to_value(actual).unwrap(), expected_view(time));
    view_parity(&future);
    let mut future = expected_inventory(time);
    future["future_metadata"] = json!({"generated_at": "infinity", "ignored": [null, true]});
    let actual: RunnerAgentInventory = serde_json::from_value(future.clone()).unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected_inventory(time)
    );
    same_decode::<RunnerAgentInventory, LegacyInventory>(&future.to_string());
    let mut future = expected_registration(time);
    future["future_metadata"] = json!({"registered_at": "infinity", "ignored": [null, true]});
    let actual: RunnerAgentRegistrationResponse = serde_json::from_value(future.clone()).unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected_registration(time)
    );
    same_decode::<RunnerAgentRegistrationResponse, LegacyRegistration>(&future.to_string());
    for value in [
        expected_view(time),
        expected_inventory(time),
        expected_registration(time),
    ] {
        let text = value.to_string();
        for (field, extra) in value.as_object().unwrap() {
            let duplicate = format!("{},\"{field}\":{extra}}}", &text[..text.len() - 1]);
            if value.get("credential").is_some() {
                assert!(
                    serde_json::from_str::<RunnerAgentRegistrationResponse>(&duplicate).is_err(),
                    "flatten duplicate {field}"
                );
                same_decode::<RunnerAgentRegistrationResponse, LegacyRegistration>(&duplicate);
            } else if value.get("agents").is_some() {
                assert!(
                    serde_json::from_str::<RunnerAgentInventory>(&duplicate).is_err(),
                    "inventory duplicate {field}"
                );
                same_decode::<RunnerAgentInventory, LegacyInventory>(&duplicate);
            } else {
                assert!(
                    serde_json::from_str::<RunnerAgentView>(&duplicate).is_err(),
                    "view duplicate {field}"
                );
                same_decode::<RunnerAgentView, LegacyView>(&duplicate);
            }
        }
    }
}

#[test]
fn sequence_forms_preserve_struct_field_order_and_flatten_remains_map_only() {
    let time = "2000-01-01T00:00:00Z";
    let view = expected_view(time);
    let sequence = VIEW_FIELDS
        .iter()
        .map(|field| view[field].clone())
        .collect::<Vec<_>>();
    let actual: RunnerAgentView = serde_json::from_value(json!(sequence)).unwrap();
    assert_eq!(serde_json::to_value(actual).unwrap(), view);
    view_parity(&json!(sequence));
    for invalid in [
        json!(&sequence[..14]),
        json!([sequence.clone(), vec![Value::Null]].concat()),
        json!([]),
    ] {
        assert!(serde_json::from_value::<RunnerAgentView>(invalid.clone()).is_err());
        view_parity(&invalid);
    }
    let inventory = json!([time, false, 9, 7, [sequence]]);
    let actual: RunnerAgentInventory = serde_json::from_value(inventory.clone()).unwrap();
    assert_eq!(
        serde_json::to_value(actual).unwrap(),
        expected_inventory(time)
    );
    same_decode::<RunnerAgentInventory, LegacyInventory>(&inventory.to_string());
    let flattened_sequence = json!([
        view.clone(),
        "synthetic-not-a-real-credential",
        "synthetic-scheme"
    ]);
    assert!(
        serde_json::from_value::<RunnerAgentRegistrationResponse>(flattened_sequence.clone())
            .is_err()
    );
    same_decode::<RunnerAgentRegistrationResponse, LegacyRegistration>(
        &flattened_sequence.to_string(),
    );
    let nested = json!({"agent": view, "credential": "synthetic-not-a-real-credential", "signature_scheme": "synthetic-scheme"});
    assert!(serde_json::from_value::<RunnerAgentRegistrationResponse>(nested.clone()).is_err());
    same_decode::<RunnerAgentRegistrationResponse, LegacyRegistration>(&nested.to_string());
}

#[test]
fn dto_order_counts_labels_and_enum_values_are_supplied_not_recomputed_or_sorted() {
    let time = "2000-01-01T00:00:00Z";
    for isolation in [
        "shared_kernel",
        "container",
        "virtual_machine",
        "dedicated_host",
    ] {
        for state in ["healthy", "degraded", "draining", "offline"] {
            let mut value = expected_view(time);
            value["isolation"] = json!(isolation);
            value["state"] = json!(state);
            value["active_jobs"] = json!(u16::MAX);
            value["available_slots"] = json!(u16::MAX);
            let actual: RunnerAgentView = serde_json::from_value(value.clone()).unwrap();
            assert_eq!(serde_json::to_value(actual).unwrap(), value);
            view_parity(&value);
        }
    }
    let mut inventory = expected_inventory(time);
    let mut first = expected_view(time);
    first["agent_id"] = json!("z-first");
    let mut last = expected_view(time);
    last["agent_id"] = json!("a-last");
    inventory["agents"] = json!([first, last]);
    let actual: RunnerAgentInventory = serde_json::from_value(inventory.clone()).unwrap();
    assert_eq!(serde_json::to_value(actual).unwrap(), inventory);
    let mut empty = expected_inventory(time);
    empty["agents"] = json!([]);
    let actual: RunnerAgentInventory = serde_json::from_value(empty.clone()).unwrap();
    assert_eq!(serde_json::to_value(actual).unwrap(), empty);
}

#[test]
fn clone_and_debug_capabilities_remain_for_view_inventory_and_flatten_response() {
    let time = "2016-12-31T23:59:60.250Z";
    let view: RunnerAgentView = serde_json::from_value(expected_view(time)).unwrap();
    let mut cloned = view.clone();
    cloned.agent_id.push_str("-cloned");
    cloned.capabilities.push("clone-only".into());
    cloned.labels.clear();
    assert_eq!(view.agent_id, "synthetic-agent");
    assert_eq!(view.capabilities.len(), 3);
    assert_eq!(view.labels.len(), 2);
    assert_eq!(cloned.registered_at, view.registered_at);
    assert!(format!("{view:?}").contains("RunnerAgentView"));
    let inventory: RunnerAgentInventory = serde_json::from_value(expected_inventory(time)).unwrap();
    let mut cloned = inventory.clone();
    cloned.agents.clear();
    assert_eq!(inventory.agents.len(), 1);
    assert!(format!("{inventory:?}").contains("RunnerAgentInventory"));
    let response: RunnerAgentRegistrationResponse =
        serde_json::from_value(expected_registration(time)).unwrap();
    let mut cloned = response.clone();
    cloned.agent.agent_id.push_str("-cloned");
    cloned.credential.clear();
    cloned.signature_scheme.clear();
    assert_eq!(
        serde_json::to_value(&response).unwrap(),
        expected_registration(time)
    );
    assert!(format!("{response:?}").contains("RunnerAgentRegistrationResponse"));
}

#[test]
fn register_and_heartbeat_requests_keep_no_timestamp_fields_or_new_required_metadata() {
    let register = json!({"agent_id": "synthetic-agent", "protocol_version": 1,
        "agent_version": "synthetic-v1", "isolation": "virtual_machine", "max_concurrent": 2});
    let mut future = register.clone();
    future["registered_at"] = json!("not a timestamp field");
    let request: RunnerAgentRegisterRequest = serde_json::from_value(future).unwrap();
    let mut expected = register;
    expected["capabilities"] = json!([]);
    expected["labels"] = json!({});
    assert_eq!(serde_json::to_value(request).unwrap(), expected);
    let heartbeat = json!({"agent_id": "synthetic-agent", "state": "draining", "active_jobs": 1, "available_slots": 0});
    let mut future = heartbeat.clone();
    future["last_seen_at"] = json!(false);
    let request: RunnerAgentHeartbeatRequest = serde_json::from_value(future).unwrap();
    let mut expected = heartbeat;
    expected["kernel_release"] = Value::Null;
    expected["message"] = Value::Null;
    assert_eq!(serde_json::to_value(request).unwrap(), expected);
}

fn owned_view_times(value: &RunnerAgentView) -> [UtcTimestamp; 3] {
    [value.registered_at, value.last_seen_at, value.expires_at]
}

fn owned_generated_at(value: &RunnerAgentInventory) -> UtcTimestamp {
    value.generated_at
}

#[test]
fn actual_four_time_fields_support_owned_reads_and_writes_preserving_raw_leap_parts() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let owned = UtcTimestamp::from_unix_parts(seconds, nanos).unwrap();
        let mut view: RunnerAgentView = serde_json::from_value(expected_view(input)).unwrap();
        view.registered_at = owned;
        view.last_seen_at = owned;
        view.expires_at = owned;
        assert_eq!(owned_view_times(&view), [owned; 3]);
        let mut inventory: RunnerAgentInventory =
            serde_json::from_value(expected_inventory(input)).unwrap();
        inventory.generated_at = owned;
        assert_eq!(owned_generated_at(&inventory), owned);
        assert_eq!(owned_generated_at(&inventory).unix_seconds(), seconds);
        assert_eq!(owned_generated_at(&inventory).subsec_nanoseconds(), nanos);
        assert_eq!(serde_json::to_value(view).unwrap(), expected_view(input));
        assert_eq!(
            serde_json::to_value(inventory).unwrap(),
            expected_inventory(input)
        );
    }
}

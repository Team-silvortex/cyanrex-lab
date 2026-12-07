//! Job DTO serde compatibility against independent legacy Chrono carriers.
//! Supplied values are not queue admission, lease ownership, execution or transport evidence.
use chrono::{DateTime, Utc};
use cyanrex_engine::models::runner_job::{
    RunnerJobClaim, RunnerJobClaimResponse, RunnerJobInventory, RunnerJobState, RunnerJobView,
};
use cyanrex_engine::timestamp::UtcTimestamp;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use serde_json::{json, Value};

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
const CLAIM_TIMES: &[&str] = &["claimed_at", "deadline"];
const VIEW_TIMES: &[&str] = &["created_at", "claimed_at", "deadline", "completed_at"];
const CLAIM_FIELDS: &[&str] = &[
    "job_id",
    "kind",
    "message",
    "source",
    "program_name",
    "lease_token",
    "claimed_at",
    "deadline",
];
const VIEW_FIELDS: &[&str] = &[
    "job_id",
    "kind",
    "state",
    "target_agent_id",
    "assigned_agent_id",
    "owner_username",
    "message",
    "source_bytes",
    "program_name",
    "timeout_seconds",
    "result_message",
    "output",
    "created_at",
    "claimed_at",
    "deadline",
    "completed_at",
];

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyClaim {
    job_id: String,
    kind: String,
    message: String,
    source: Option<String>,
    program_name: Option<String>,
    lease_token: String,
    claimed_at: DateTime<Utc>,
    deadline: DateTime<Utc>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyView {
    job_id: String,
    kind: String,
    state: RunnerJobState,
    target_agent_id: Option<String>,
    assigned_agent_id: Option<String>,
    owner_username: Option<String>,
    message: String,
    source_bytes: Option<usize>,
    program_name: Option<String>,
    timeout_seconds: u64,
    result_message: Option<String>,
    output: Option<String>,
    created_at: DateTime<Utc>,
    claimed_at: Option<DateTime<Utc>>,
    deadline: Option<DateTime<Utc>>,
    completed_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyInventory {
    generated_at: DateTime<Utc>,
    total_jobs: usize,
    jobs: Vec<LegacyView>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
struct LegacyClaimResponse {
    job: Option<LegacyClaim>,
}

fn claim(time: &str) -> Value {
    json!({"job_id": "synthetic-job", "kind": "literal-kind", "message": "检查\nnot authority",
        "source": "synthetic source", "program_name": "synthetic-program",
        "lease_token": "synthetic-not-a-real-lease", "claimed_at": time, "deadline": time})
}

fn view(time: &str) -> Value {
    json!({"job_id": "synthetic-job", "kind": "literal-kind", "state": "cancel_requested",
        "target_agent_id": "target", "assigned_agent_id": "assigned", "owner_username": "owner",
        "message": "synthetic / 检查", "source_bytes": 17, "program_name": "synthetic-program",
        "timeout_seconds": 9, "result_message": "not a receipt", "output": "synthetic output",
        "created_at": time, "claimed_at": time, "deadline": time, "completed_at": time})
}

fn inventory(time: &str) -> Value {
    json!({"generated_at": time, "total_jobs": 99, "jobs": [view(time)]})
}

fn parity<Current: DeserializeOwned + Serialize, Old: DeserializeOwned + Serialize>(text: &str) {
    let current = serde_json::from_str::<Current>(text);
    let old = serde_json::from_str::<Old>(text);
    assert_eq!(
        current.is_ok(),
        old.is_ok(),
        "old/current acceptance differs"
    );
    if let (Ok(current), Ok(old)) = (current, old) {
        assert_eq!(
            serde_json::to_vec(&current).unwrap(),
            serde_json::to_vec(&old).unwrap()
        );
    }
}

fn claim_parity(value: &Value) {
    parity::<RunnerJobClaim, LegacyClaim>(&value.to_string());
}

fn view_parity(value: &Value) {
    parity::<RunnerJobView, LegacyView>(&value.to_string());
}

#[test]
fn claim_both_required_times_keep_literal_legacy_json_bytes() {
    for &(input, canonical) in TIMES {
        for field in CLAIM_TIMES {
            let mut supplied = claim(canonical);
            supplied[field] = json!(input);
            let current: RunnerJobClaim = serde_json::from_value(supplied.clone()).unwrap();
            assert_eq!(serde_json::to_value(&current).unwrap(), claim(canonical));
            assert_eq!(
                serde_json::to_value(&current)
                    .unwrap()
                    .as_object()
                    .unwrap()
                    .len(),
                8
            );
            claim_parity(&supplied);
        }
    }
}

#[test]
fn view_all_four_times_keep_optional_some_values_and_exact_legacy_json_bytes() {
    for &(input, canonical) in TIMES {
        for field in VIEW_TIMES {
            let mut supplied = view(canonical);
            supplied[field] = json!(input);
            let current: RunnerJobView = serde_json::from_value(supplied.clone()).unwrap();
            assert_eq!(serde_json::to_value(&current).unwrap(), view(canonical));
            assert_eq!(
                serde_json::to_value(&current)
                    .unwrap()
                    .as_object()
                    .unwrap()
                    .len(),
                16
            );
            view_parity(&supplied);
        }
    }
}

#[test]
fn inventory_and_nonflattened_claim_response_keep_nested_shape_and_precise_times() {
    for &(input, canonical) in TIMES {
        let mut supplied = inventory(canonical);
        supplied["generated_at"] = json!(input);
        for field in VIEW_TIMES {
            supplied["jobs"][0][field] = json!(input);
        }
        let current: RunnerJobInventory = serde_json::from_value(supplied.clone()).unwrap();
        assert_eq!(
            serde_json::to_value(&current).unwrap(),
            inventory(canonical)
        );
        parity::<RunnerJobInventory, LegacyInventory>(&supplied.to_string());
        let mut supplied = claim(canonical);
        for field in CLAIM_TIMES {
            supplied[field] = json!(input);
        }
        let response = json!({"job": supplied});
        let current: RunnerJobClaimResponse = serde_json::from_value(response.clone()).unwrap();
        assert_eq!(
            serde_json::to_value(&current).unwrap(),
            json!({"job": claim(canonical)})
        );
        parity::<RunnerJobClaimResponse, LegacyClaimResponse>(&response.to_string());
    }
    for empty in [
        json!({}),
        json!({"job": null}),
        claim("2000-01-01T00:00:00Z"),
    ] {
        let current: RunnerJobClaimResponse = serde_json::from_value(empty.clone()).unwrap();
        assert!(
            current.job.is_none(),
            "the response is not a flattened claim"
        );
        assert_eq!(serde_json::to_vec(&current).unwrap(), br#"{"job":null}"#);
        parity::<RunnerJobClaimResponse, LegacyClaimResponse>(&empty.to_string());
    }
}

fn invalid_times() -> Vec<Value> {
    vec![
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
    ]
}

#[test]
fn invalid_timestamp_types_dates_and_ranges_keep_required_and_optional_grammar() {
    let time = "2000-01-01T00:00:00Z";
    for invalid in invalid_times() {
        for field in CLAIM_TIMES {
            let mut supplied = claim(time);
            supplied[field] = invalid.clone();
            assert!(serde_json::from_value::<RunnerJobClaim>(supplied.clone()).is_err());
            claim_parity(&supplied);
            parity::<RunnerJobClaimResponse, LegacyClaimResponse>(
                &json!({"job": supplied}).to_string(),
            );
        }
        for field in VIEW_TIMES {
            let mut supplied = view(time);
            supplied[field] = invalid.clone();
            let optional_null = *field != "created_at" && invalid.is_null();
            assert_eq!(
                serde_json::from_value::<RunnerJobView>(supplied.clone()).is_ok(),
                optional_null
            );
            view_parity(&supplied);
            parity::<RunnerJobInventory, LegacyInventory>(
                &json!({"generated_at": time, "total_jobs": 1, "jobs": [supplied]}).to_string(),
            );
        }
        let mut supplied = inventory(time);
        supplied["generated_at"] = invalid;
        assert!(serde_json::from_value::<RunnerJobInventory>(supplied.clone()).is_err());
        parity::<RunnerJobInventory, LegacyInventory>(&supplied.to_string());
    }
}

#[test]
fn required_fields_and_optional_missing_or_null_fields_keep_the_old_contract() {
    let time = "2000-01-01T00:00:00Z";
    for null in [false, true] {
        for field in CLAIM_FIELDS {
            let mut supplied = claim(time);
            if null {
                supplied[field] = Value::Null;
            } else {
                supplied.as_object_mut().unwrap().remove(*field);
            }
            let optional = matches!(*field, "source" | "program_name");
            assert_eq!(
                serde_json::from_value::<RunnerJobClaim>(supplied.clone()).is_ok(),
                optional
            );
            claim_parity(&supplied);
        }
        for field in VIEW_FIELDS {
            let mut supplied = view(time);
            if null {
                supplied[field] = Value::Null;
            } else {
                supplied.as_object_mut().unwrap().remove(*field);
            }
            let optional = !matches!(
                *field,
                "job_id" | "kind" | "state" | "message" | "timeout_seconds" | "created_at"
            );
            assert_eq!(
                serde_json::from_value::<RunnerJobView>(supplied.clone()).is_ok(),
                optional
            );
            view_parity(&supplied);
            if optional {
                let current: RunnerJobView = serde_json::from_value(supplied).unwrap();
                assert!(serde_json::to_value(current).unwrap()[field].is_null());
            }
        }
        for field in ["generated_at", "total_jobs", "jobs"] {
            let mut supplied = inventory(time);
            if null {
                supplied[field] = Value::Null;
            } else {
                supplied.as_object_mut().unwrap().remove(field);
            }
            assert!(serde_json::from_value::<RunnerJobInventory>(supplied.clone()).is_err());
            parity::<RunnerJobInventory, LegacyInventory>(&supplied.to_string());
        }
    }
}

fn duplicate(value: &Value, field: &str) -> String {
    let text = value.to_string();
    format!("{},\"{field}\":{}}}", &text[..text.len() - 1], value[field])
}

#[test]
fn known_duplicates_are_rejected_and_unknown_fields_are_ignored_without_flattening() {
    let time = "2000-01-01T00:00:00Z";
    let mut supplied = claim(time);
    supplied["future"] = json!({"claimed_at": "invalid", "unknown": [null, true]});
    let current: RunnerJobClaim = serde_json::from_value(supplied.clone()).unwrap();
    assert_eq!(serde_json::to_value(current).unwrap(), claim(time));
    claim_parity(&supplied);
    let mut supplied = view(time);
    supplied["future"] = json!({"deadline": "infinity"});
    let current: RunnerJobView = serde_json::from_value(supplied.clone()).unwrap();
    assert_eq!(serde_json::to_value(current).unwrap(), view(time));
    view_parity(&supplied);
    let mut supplied = inventory(time);
    supplied["future"] = json!({"generated_at": "invalid"});
    let current: RunnerJobInventory = serde_json::from_value(supplied.clone()).unwrap();
    assert_eq!(serde_json::to_value(current).unwrap(), inventory(time));
    parity::<RunnerJobInventory, LegacyInventory>(&supplied.to_string());
    let response = json!({"job": claim(time), "future": {"job": "ignored"}});
    let current: RunnerJobClaimResponse = serde_json::from_value(response.clone()).unwrap();
    assert_eq!(
        serde_json::to_value(current).unwrap(),
        json!({"job": claim(time)})
    );
    parity::<RunnerJobClaimResponse, LegacyClaimResponse>(&response.to_string());
    for field in CLAIM_FIELDS {
        let text = duplicate(&claim(time), field);
        assert!(serde_json::from_str::<RunnerJobClaim>(&text).is_err());
        parity::<RunnerJobClaim, LegacyClaim>(&text);
    }
    for field in VIEW_FIELDS {
        let text = duplicate(&view(time), field);
        assert!(serde_json::from_str::<RunnerJobView>(&text).is_err());
        parity::<RunnerJobView, LegacyView>(&text);
    }
    for field in ["generated_at", "total_jobs", "jobs"] {
        let text = duplicate(&inventory(time), field);
        assert!(serde_json::from_str::<RunnerJobInventory>(&text).is_err());
        parity::<RunnerJobInventory, LegacyInventory>(&text);
    }
    for value in [json!({"job": null}), json!({"job": claim(time)})] {
        let text = duplicate(&value, "job");
        assert!(serde_json::from_str::<RunnerJobClaimResponse>(&text).is_err());
        parity::<RunnerJobClaimResponse, LegacyClaimResponse>(&text);
    }
}

fn sequence(value: &Value, fields: &[&str]) -> Value {
    json!(fields
        .iter()
        .map(|field| value[*field].clone())
        .collect::<Vec<_>>())
}

#[test]
fn struct_sequences_preserve_field_order_and_nested_optional_job_shape() {
    let time = "2000-01-01T00:00:00Z";
    let claim_sequence = sequence(&claim(time), CLAIM_FIELDS);
    let current: RunnerJobClaim = serde_json::from_value(claim_sequence.clone()).unwrap();
    assert_eq!(serde_json::to_value(current).unwrap(), claim(time));
    claim_parity(&claim_sequence);
    let view_sequence = sequence(&view(time), VIEW_FIELDS);
    let current: RunnerJobView = serde_json::from_value(view_sequence.clone()).unwrap();
    assert_eq!(serde_json::to_value(current).unwrap(), view(time));
    view_parity(&view_sequence);
    let supplied = json!([time, 99, [view_sequence]]);
    let current: RunnerJobInventory = serde_json::from_value(supplied.clone()).unwrap();
    assert_eq!(serde_json::to_value(current).unwrap(), inventory(time));
    parity::<RunnerJobInventory, LegacyInventory>(&supplied.to_string());
    for supplied in [json!([claim_sequence]), json!([null]), json!([])] {
        parity::<RunnerJobClaimResponse, LegacyClaimResponse>(&supplied.to_string());
    }
    for malformed in [
        json!([]),
        json!([1]),
        json!([null, null, null, null, null, null, null, null, null]),
    ] {
        assert!(serde_json::from_value::<RunnerJobClaim>(malformed.clone()).is_err());
        claim_parity(&malformed);
    }
}

// This subject-only adapter is deliberately separate from the frozen Chrono oracle structs.
// The owned-field RED phase will change this alias/accessor, not the legacy expectation.
type SubjectTime = UtcTimestamp;

fn subject_parts(time: SubjectTime) -> (i64, u32) {
    (time.unix_seconds(), time.subsec_nanoseconds())
}

#[test]
fn all_seven_actual_job_time_fields_require_owned_utc_for_read_and_write() {
    let time = "2000-01-01T00:00:00Z";
    let supplied = UtcTimestamp::from_unix_parts(-1, 1_250_000_000).unwrap();
    let mut claimed: RunnerJobClaim = serde_json::from_value(claim(time)).unwrap();
    claimed.claimed_at = supplied;
    claimed.deadline = supplied;
    let mut projected: RunnerJobView = serde_json::from_value(view(time)).unwrap();
    projected.created_at = supplied;
    projected.claimed_at = Some(supplied);
    projected.deadline = Some(supplied);
    projected.completed_at = Some(supplied);
    let mut listed: RunnerJobInventory = serde_json::from_value(inventory(time)).unwrap();
    listed.generated_at = supplied;
    let actual: [UtcTimestamp; 7] = [
        claimed.claimed_at,
        claimed.deadline,
        projected.created_at,
        projected.claimed_at.unwrap(),
        projected.deadline.unwrap(),
        projected.completed_at.unwrap(),
        listed.generated_at,
    ];
    assert_eq!(actual, [supplied; 7]);
    assert_eq!(subject_parts(supplied), (-1, 1_250_000_000));
}

#[test]
fn actual_time_fields_keep_nanoseconds_raw_leap_parts_and_supplied_nonchronological_order() {
    let leap = "2016-12-31T23:59:60.250Z";
    let later = "2017-01-01T00:00:00.250Z";
    let mut supplied = claim(leap);
    supplied["deadline"] = json!("1970-01-01T00:00:01.000000001Z");
    let current: RunnerJobClaim = serde_json::from_value(supplied.clone()).unwrap();
    assert_eq!(
        subject_parts(current.claimed_at),
        (1_483_228_799, 1_250_000_000)
    );
    assert_eq!(subject_parts(current.deadline), (1, 1));
    claim_parity(&supplied);
    let mut first = view(later);
    first["job_id"] = json!("z-first");
    first["claimed_at"] = json!(leap);
    first["deadline"] = json!("1969-12-31T23:59:59.999999999Z");
    first["completed_at"] = json!("1970-01-01T00:00:01.000000001Z");
    let actual: RunnerJobView = serde_json::from_value(first.clone()).unwrap();
    assert_eq!(
        subject_parts(actual.created_at),
        (1_483_228_800, 250_000_000)
    );
    assert_eq!(
        subject_parts(actual.claimed_at.unwrap()),
        (1_483_228_799, 1_250_000_000)
    );
    assert_eq!(subject_parts(actual.deadline.unwrap()), (-1, 999_999_999));
    assert_eq!(subject_parts(actual.completed_at.unwrap()), (1, 1));
    let mut second = view(leap);
    second["job_id"] = json!("a-second");
    let supplied = json!({"generated_at": leap, "total_jobs": 99, "jobs": [first, second]});
    let actual: RunnerJobInventory = serde_json::from_value(supplied.clone()).unwrap();
    assert_eq!(
        subject_parts(actual.generated_at),
        (1_483_228_799, 1_250_000_000)
    );
    assert_eq!(actual.total_jobs, 99);
    assert_eq!(
        actual
            .jobs
            .iter()
            .map(|job| job.job_id.as_str())
            .collect::<Vec<_>>(),
        ["z-first", "a-second"]
    );
    assert_eq!(serde_json::to_value(actual.clone()).unwrap(), supplied);
    parity::<RunnerJobInventory, LegacyInventory>(&supplied.to_string());
    let empty = json!({"generated_at": later, "total_jobs": 8, "jobs": []});
    let actual: RunnerJobInventory = serde_json::from_value(empty.clone()).unwrap();
    assert_eq!(serde_json::to_value(actual).unwrap(), empty);
    parity::<RunnerJobInventory, LegacyInventory>(&empty.to_string());
}

#[test]
fn supplied_job_states_remain_literal_metadata_not_time_driven_transitions() {
    for state in [
        "queued",
        "claimed",
        "cancel_requested",
        "succeeded",
        "failed",
        "cancelled",
        "expired",
    ] {
        let mut supplied = view("-0001-01-01T00:00:00Z");
        supplied["state"] = json!(state);
        let actual: RunnerJobView = serde_json::from_value(supplied.clone()).unwrap();
        assert_eq!(serde_json::to_value(actual).unwrap(), supplied);
        view_parity(&supplied);
    }
    let mut invalid = view("2000-01-01T00:00:00Z");
    invalid["state"] = json!("unknown");
    assert!(serde_json::from_value::<RunnerJobView>(invalid.clone()).is_err());
    view_parity(&invalid);
}

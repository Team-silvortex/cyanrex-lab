//! Literal LabTeacherFeedback serde compatibility, frozen against the actual old field.
//! These model checks do not prove SQL, persistence, authorization or report equality.
use cyanrex_engine::{
    models::learning::{LabAttempt, LabTeacherFeedback},
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn feedback(timestamp: &str) -> LabTeacherFeedback {
    LabTeacherFeedback {
        reviewer: "synthetic-teacher".into(),
        comment: "Review text / 检查边界\nnot execution evidence".into(),
        revision: 7,
        updated_at: timestamp.parse().unwrap(),
    }
}

fn expected(timestamp: Value) -> Value {
    json!({
        "reviewer": "synthetic-teacher",
        "comment": "Review text / 检查边界\nnot execution evidence",
        "revision": 7,
        "updated_at": timestamp
    })
}

fn attempt(feedback: Option<LabTeacherFeedback>) -> LabAttempt {
    LabAttempt {
        id: "00000000-0000-4000-8000-000000000001".into(),
        username: "synthetic-student".into(),
        lab_id: "01-first-program".into(),
        template_id: None,
        source: "synthetic payload\nnot a runner result".into(),
        source_sha256: "fixed synthetic digest".into(),
        run_success: false,
        stage: "compile".into(),
        attach_expected: true,
        attach_verified: false,
        completed: false,
        feedback: vec!["first".into(), "第二项".into()],
        teacher_feedback: feedback,
        created_at: "2017-01-01T01:00:00.123456789+01:00".parse().unwrap(),
    }
}

fn expected_attempt(feedback: Value) -> Value {
    json!({
        "id": "00000000-0000-4000-8000-000000000001",
        "username": "synthetic-student",
        "lab_id": "01-first-program",
        "template_id": null,
        "source": "synthetic payload\nnot a runner result",
        "source_sha256": "fixed synthetic digest",
        "run_success": false,
        "stage": "compile",
        "attach_expected": true,
        "attach_verified": false,
        "completed": false,
        "feedback": ["first", "第二项"],
        "teacher_feedback": feedback,
        "created_at": "2017-01-01T00:00:00.123456789Z"
    })
}

// The enclosing attempt clock deliberately remains outside this owned-time slice.
fn unchanged_attempt_time(value: &LabAttempt) -> chrono::DateTime<chrono::Utc> {
    value.created_at
}

// Added only after all literal serde contracts passed on the actual old public field.
fn owned_feedback_time(value: &LabTeacherFeedback) -> UtcTimestamp {
    value.updated_at
}

#[test]
fn teacher_feedback_actual_public_time_is_owned_without_nanosecond_or_leap_flattening() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let value = feedback(input);
        let time = owned_feedback_time(&value);
        assert_eq!(time.unix_seconds(), seconds);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), input);
        assert_eq!(serde_json::to_value(value).unwrap(), expected(json!(input)));
    }
}

#[test]
fn teacher_feedback_literal_times_preserve_complete_nested_attempt_json() {
    for (input, canonical) in [
        ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
        ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z"),
        (
            "1970-01-01T08:00:00.123400+08:00",
            "1970-01-01T00:00:00.123400Z",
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
        ("-0001-01-01T00:00:00Z", "-0001-01-01T00:00:00Z"),
        ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
        ("0000-01-01T00:00:00Z", "0000-01-01T00:00:00Z"),
        ("+10000-01-01T00:00:00Z", "+10000-01-01T00:00:00Z"),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999999999Z",
        ),
        ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
        (
            "2016-12-31T23:59:60.123456789999Z",
            "2016-12-31T23:59:60.123456789Z",
        ),
    ] {
        let row = attempt(Some(feedback(input)));
        assert_eq!(
            serde_json::to_value(unchanged_attempt_time(&row)).unwrap(),
            "2017-01-01T00:00:00.123456789Z"
        );
        let expected = expected_attempt(expected(json!(canonical)));
        assert_eq!(serde_json::to_value(&row).unwrap(), expected, "{input}");
        let decoded: LabAttempt = serde_json::from_value(expected.clone()).unwrap();
        assert_eq!(serde_json::to_value(decoded).unwrap(), expected);
    }
}

#[test]
fn teacher_feedback_autosi_keeps_zero_three_six_and_nine_digits() {
    for (input, canonical) in [
        ("1970-01-01T00:00:01.000Z", "1970-01-01T00:00:01Z"),
        ("1970-01-01T00:00:01.001000000Z", "1970-01-01T00:00:01.001Z"),
        (
            "1970-01-01T00:00:01.123400000Z",
            "1970-01-01T00:00:01.123400Z",
        ),
        (
            "1970-01-01T00:00:01.000000001Z",
            "1970-01-01T00:00:01.000000001Z",
        ),
    ] {
        assert_eq!(
            serde_json::to_value(feedback(input)).unwrap(),
            expected(json!(canonical))
        );
    }
}

#[test]
fn teacher_feedback_missing_or_null_attempt_field_remains_none_and_serializes_null() {
    let canonical = expected_attempt(Value::Null);
    for missing in [false, true] {
        let mut source = canonical.clone();
        if missing {
            source.as_object_mut().unwrap().remove("teacher_feedback");
        }
        let row: LabAttempt = serde_json::from_value(source).unwrap();
        assert!(row.teacher_feedback.is_none());
        assert_eq!(serde_json::to_value(row).unwrap(), canonical);
    }
}

#[test]
fn teacher_feedback_required_fields_and_bad_timestamp_values_keep_rejection() {
    let valid = expected(json!("2000-01-01T00:00:00Z"));
    for key in ["reviewer", "comment", "revision", "updated_at"] {
        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove(key);
        assert!(serde_json::from_value::<LabTeacherFeedback>(missing).is_err());
        let mut null = valid.clone();
        null[key] = Value::Null;
        assert!(serde_json::from_value::<LabTeacherFeedback>(null).is_err());
    }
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
    ] {
        let mut source = valid.clone();
        source["updated_at"] = invalid;
        assert!(serde_json::from_value::<LabTeacherFeedback>(source.clone()).is_err());
        assert!(serde_json::from_value::<LabAttempt>(expected_attempt(source)).is_err());
    }
}

#[test]
fn teacher_feedback_keeps_existing_unknown_acceptance_and_known_duplicate_rejection() {
    let canonical = expected(json!("2000-01-01T00:00:00Z"));
    let mut future = canonical.clone();
    future["future_field"] = json!({"ignored": ["future metadata", null, true]});
    let feedback: LabTeacherFeedback = serde_json::from_value(future.clone()).unwrap();
    assert_eq!(serde_json::to_value(feedback).unwrap(), canonical);
    let mut nested = expected_attempt(future);
    nested["future_attempt_field"] = json!({"not_authority": true});
    let row: LabAttempt = serde_json::from_value(nested).unwrap();
    assert_eq!(
        serde_json::to_value(row).unwrap(),
        expected_attempt(canonical.clone())
    );
    let original = serde_json::to_string(&canonical).unwrap();
    for (key, value) in [
        ("reviewer", json!("another")),
        ("comment", json!("another")),
        ("revision", json!(8)),
        ("updated_at", json!("2000-01-02T00:00:00Z")),
    ] {
        let duplicate = format!("{},\"{key}\":{value}}}", &original[..original.len() - 1]);
        assert!(serde_json::from_str::<LabTeacherFeedback>(&duplicate).is_err());
    }
}

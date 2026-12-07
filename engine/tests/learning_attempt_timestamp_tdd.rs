//! Actual learning values frozen before the attempt/progress/activity time cutover.
//! Literal serde only: no clocks, aggregation, SQL, persistence or authorization claim.
use cyanrex_engine::{
    models::learning::{
        LabAttempt, LabDefinition, LabProgress, LabProgressStatus, LabTeacherFeedback,
        StudentLearningOverview,
    },
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

const TIMES: &[(&str, &str)] = &[
    ("1970-01-01T00:00:00Z", "1970-01-01T00:00:00Z"),
    ("1970-01-01T01:00:01+01:00", "1970-01-01T00:00:01Z"),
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

// Added only after the literal corpus passed against all four actual old public fields.
fn owned_attempt_time(value: &LabAttempt) -> UtcTimestamp {
    value.created_at
}

fn owned_last_attempt_time(value: &LabProgress) -> Option<UtcTimestamp> {
    value.last_attempt_at
}

fn owned_completed_time(value: &LabProgress) -> Option<UtcTimestamp> {
    value.completed_at
}

fn owned_activity_time(value: &StudentLearningOverview) -> Option<UtcTimestamp> {
    value.last_activity_at
}

#[test]
fn learning_actual_public_time_fields_are_owned_without_nanosecond_or_leap_flattening() {
    for (input, seconds, nanos) in [
        ("1970-01-01T00:00:01.000000001Z", 1, 1),
        ("1969-12-31T23:59:59.999999999Z", -1, 999_999_999),
        ("2016-12-31T23:59:60.250Z", 1_483_228_799, 1_250_000_000),
    ] {
        let row = attempt(input);
        let time = owned_attempt_time(&row);
        assert_eq!(time.unix_seconds(), seconds);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(time.to_utc_string(), input);
        assert_eq!(serde_json::to_value(row).unwrap(), expected_attempt(input));
        let overview = student(input);
        assert_eq!(owned_activity_time(&overview), Some(time));
        assert_eq!(owned_last_attempt_time(&overview.labs[0]), Some(time));
        assert_eq!(owned_completed_time(&overview.labs[0]), Some(time));
        assert_eq!(owned_last_attempt_time(&overview.labs[1]), None);
        assert_eq!(owned_completed_time(&overview.labs[1]), None);
        assert_eq!(
            serde_json::to_value(overview).unwrap(),
            expected_student(input)
        );
    }
}

fn attempt(timestamp: &str) -> LabAttempt {
    LabAttempt {
        id: "00000000-0000-4000-8000-000000000001".into(),
        username: "synthetic-student".into(),
        lab_id: "synthetic-lab".into(),
        template_id: Some("synthetic-template".into()),
        source: "synthetic optional payload\nnot executable evidence".into(),
        source_sha256: "synthetic digest".into(),
        run_success: false,
        stage: "compile".into(),
        attach_expected: true,
        attach_verified: false,
        completed: false,
        feedback: vec!["first".into(), "检查边界".into()],
        teacher_feedback: Some(LabTeacherFeedback {
            reviewer: "synthetic-teacher".into(),
            comment: "Not automated assessment".into(),
            revision: u32::MAX,
            updated_at: "2016-12-31T23:59:60.500Z".parse().unwrap(),
        }),
        created_at: timestamp.parse().unwrap(),
    }
}

fn expected_attempt(timestamp: &str) -> Value {
    json!({
        "id": "00000000-0000-4000-8000-000000000001",
        "username": "synthetic-student",
        "lab_id": "synthetic-lab",
        "template_id": "synthetic-template",
        "source": "synthetic optional payload\nnot executable evidence",
        "source_sha256": "synthetic digest",
        "run_success": false,
        "stage": "compile",
        "attach_expected": true,
        "attach_verified": false,
        "completed": false,
        "feedback": ["first", "检查边界"],
        "teacher_feedback": {
            "reviewer": "synthetic-teacher", "comment": "Not automated assessment",
            "revision": 4294967295_u32, "updated_at": "2016-12-31T23:59:60.500Z"
        },
        "created_at": timestamp
    })
}

#[test]
fn attempt_literal_timestamp_corpus_preserves_complete_json_and_roundtrip() {
    for &(input, canonical) in TIMES {
        let expected = expected_attempt(canonical);
        let row = attempt(input);
        assert_eq!(serde_json::to_value(row).unwrap(), expected, "{input}");
        let mut source = expected.clone();
        source["created_at"] = json!(input);
        let decoded: LabAttempt = serde_json::from_value(source).unwrap();
        assert_eq!(serde_json::to_value(decoded).unwrap(), expected, "{input}");
        assert_eq!(expected.as_object().unwrap().len(), 14);
    }
}

#[test]
fn attempt_required_fields_and_invalid_creation_times_remain_rejected() {
    let valid = expected_attempt("2000-01-01T00:00:00Z");
    for key in [
        "id",
        "username",
        "lab_id",
        "source",
        "source_sha256",
        "run_success",
        "stage",
        "attach_expected",
        "attach_verified",
        "completed",
        "feedback",
        "created_at",
    ] {
        let mut missing = valid.clone();
        missing.as_object_mut().unwrap().remove(key);
        assert!(
            serde_json::from_value::<LabAttempt>(missing).is_err(),
            "missing {key}"
        );
        let mut null = valid.clone();
        null[key] = Value::Null;
        assert!(
            serde_json::from_value::<LabAttempt>(null).is_err(),
            "null {key}"
        );
    }
    for invalid in [
        Value::Null,
        json!(0),
        json!(true),
        json!([]),
        json!({"timestamp": "2000-01-01T00:00:00Z"}),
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
        let mut source = valid.clone();
        source["created_at"] = invalid;
        assert!(serde_json::from_value::<LabAttempt>(source).is_err());
    }
}

#[test]
fn attempt_optional_fields_keep_legacy_missing_and_null_behavior() {
    for field in ["teacher_feedback", "template_id"] {
        let mut canonical = expected_attempt("2000-01-01T00:00:00Z");
        canonical[field] = Value::Null;
        for missing in [false, true] {
            let mut source = canonical.clone();
            if missing {
                source.as_object_mut().unwrap().remove(field);
            }
            let row: LabAttempt = serde_json::from_value(source).unwrap();
            assert_eq!(serde_json::to_value(row).unwrap(), canonical);
        }
    }
    let mut legacy = expected_attempt("2000-01-01T00:00:00Z");
    legacy.as_object_mut().unwrap().remove("teacher_feedback");
    legacy.as_object_mut().unwrap().remove("template_id");
    let row: LabAttempt = serde_json::from_value(legacy).unwrap();
    assert!(row.teacher_feedback.is_none());
    assert!(row.template_id.is_none());
}

#[test]
fn attempt_unknown_fields_remain_accepted_and_known_duplicates_rejected() {
    let canonical = expected_attempt("2000-01-01T00:00:00Z");
    let mut future = canonical.clone();
    future["future_metadata"] = json!({"ignored": [null, true, "not authority"]});
    future["teacher_feedback"]["future_metadata"] = json!({"ignored": true});
    let row: LabAttempt = serde_json::from_value(future).unwrap();
    assert_eq!(serde_json::to_value(row).unwrap(), canonical);
    let text = serde_json::to_string(&canonical).unwrap();
    for (key, value) in canonical.as_object().unwrap() {
        let duplicate = format!("{},\"{key}\":{value}}}", &text[..text.len() - 1]);
        assert!(
            serde_json::from_str::<LabAttempt>(&duplicate).is_err(),
            "duplicate {key}"
        );
    }
}

fn lab(id: &str, position: u8) -> LabDefinition {
    LabDefinition {
        id: id.into(),
        position,
        title: format!("Synthetic lab {position}"),
        summary: "Metadata, not execution evidence".into(),
        doc_slug: format!("synthetic-{position}"),
        template_id: None,
    }
}

fn student(timestamp: &str) -> StudentLearningOverview {
    StudentLearningOverview {
        username: "synthetic-student".into(),
        completed_labs: 1,
        total_labs: 2,
        total_attempts: 3,
        last_activity_at: Some(timestamp.parse().unwrap()),
        labs: vec![
            LabProgress {
                lab: lab("completed-lab", 2),
                status: LabProgressStatus::Completed,
                attempts: 3,
                latest_stage: Some("assess".into()),
                latest_feedback: vec!["first".into(), "检查边界".into()],
                last_attempt_at: Some(timestamp.parse().unwrap()),
                completed_at: Some(timestamp.parse().unwrap()),
            },
            LabProgress {
                lab: lab("empty-lab", 1),
                status: LabProgressStatus::NotStarted,
                attempts: 0,
                latest_stage: None,
                latest_feedback: vec![],
                last_attempt_at: None,
                completed_at: None,
            },
        ],
    }
}

fn expected_student(timestamp: &str) -> Value {
    json!({
        "username": "synthetic-student", "completed_labs": 1, "total_labs": 2, "total_attempts": 3,
        "last_activity_at": timestamp,
        "labs": [
            {
                "lab": {"id": "completed-lab", "position": 2, "title": "Synthetic lab 2",
                    "summary": "Metadata, not execution evidence", "doc_slug": "synthetic-2", "template_id": null},
                "status": "completed", "attempts": 3, "latest_stage": "assess",
                "latest_feedback": ["first", "检查边界"], "last_attempt_at": timestamp, "completed_at": timestamp
            },
            {
                "lab": {"id": "empty-lab", "position": 1, "title": "Synthetic lab 1",
                    "summary": "Metadata, not execution evidence", "doc_slug": "synthetic-1", "template_id": null},
                "status": "not_started", "attempts": 0, "latest_stage": null,
                "latest_feedback": [], "last_attempt_at": null, "completed_at": null
            }
        ]
    })
}

#[test]
fn progress_and_activity_literal_corpus_keeps_complete_serialize_output_and_order() {
    for &(input, canonical) in TIMES {
        let row = student(input);
        let expected = expected_student(canonical);
        assert_eq!(serde_json::to_value(&row).unwrap(), expected, "{input}");
        assert_eq!(
            serde_json::to_value(&row.labs[0]).unwrap(),
            expected["labs"][0]
        );
        assert_eq!(
            serde_json::to_value(&row.labs[1]).unwrap(),
            expected["labs"][1]
        );
        assert_eq!(expected.as_object().unwrap().len(), 6);
        assert_eq!(expected["labs"][0].as_object().unwrap().len(), 7);
    }
}

#[test]
fn absent_activity_and_empty_progress_are_null_and_not_omitted() {
    let row = StudentLearningOverview {
        username: "empty-student".into(),
        completed_labs: 0,
        total_labs: 0,
        total_attempts: 0,
        last_activity_at: None,
        labs: vec![],
    };
    assert_eq!(
        serde_json::to_value(row).unwrap(),
        json!({
            "username": "empty-student", "completed_labs": 0, "total_labs": 0,
            "total_attempts": 0, "last_activity_at": null, "labs": []
        })
    );
}

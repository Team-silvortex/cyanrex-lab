//! Actual TeacherLearningOverview Serialize output, frozen before generated_at cutover.
//! Synthetic public values only: no Deserialize/Eq, aggregation, sorting, SQL or authority claim.
//! Chrono is named only to pin deliberately unchanged nested activity/progress field types.
use cyanrex_engine::{
    models::learning::{
        LabDefinition, LabProgress, LabProgressStatus, StudentLearningOverview,
        TeacherLearningOverview,
    },
    timestamp::UtcTimestamp,
};
use serde_json::{json, Value};

fn lab(id: &str, position: u8, template_id: Option<&str>) -> LabDefinition {
    LabDefinition {
        id: id.into(),
        position,
        title: format!("Synthetic lab {position}"),
        summary: "Metadata, not execution evidence".into(),
        doc_slug: format!("synthetic-lab-{position}"),
        template_id: template_id.map(str::to_owned),
    }
}

fn report(timestamp: &str) -> TeacherLearningOverview {
    TeacherLearningOverview {
        generated_at: UtcTimestamp::parse_wire(timestamp).unwrap(),
        total_labs: 2,
        active_students: 2,
        students: vec![
            StudentLearningOverview {
                username: "synthetic-z".into(),
                completed_labs: 1,
                total_labs: 2,
                total_attempts: 3,
                last_activity_at: Some("2017-01-01T01:00:00.123400+01:00".parse().unwrap()),
                labs: vec![
                    LabProgress {
                        lab: lab("synthetic-last", 2, Some("synthetic-template")),
                        status: LabProgressStatus::Completed,
                        attempts: 3,
                        latest_stage: Some("synthetic-stage".into()),
                        latest_feedback: vec!["first feedback".into(), "检查边界".into()],
                        last_attempt_at: Some("2016-12-31T23:59:60.250Z".parse().unwrap()),
                        completed_at: Some("1969-12-31T23:59:59.999999999Z".parse().unwrap()),
                    },
                    LabProgress {
                        lab: lab("synthetic-first", 1, None),
                        status: LabProgressStatus::NotStarted,
                        attempts: 0,
                        latest_stage: None,
                        latest_feedback: vec![],
                        last_attempt_at: None,
                        completed_at: None,
                    },
                ],
            },
            StudentLearningOverview {
                username: "synthetic-a".into(),
                completed_labs: 0,
                total_labs: 2,
                total_attempts: 0,
                last_activity_at: None,
                labs: vec![],
            },
        ],
    }
}

// Added after the complete Serialize corpus passed with the actual old generated_at field.
fn owned_generated_at(overview: &TeacherLearningOverview) -> UtcTimestamp {
    overview.generated_at
}

#[test]
fn teacher_overview_public_generation_field_is_owned_and_preserves_nanoseconds() {
    for (input, nanos) in [
        ("2000-01-01T00:00:00.000000001Z", 1),
        ("2016-12-31T23:59:60.250Z", 1_250_000_000),
        ("+262142-12-31T23:59:59.999999999Z", 999_999_999),
    ] {
        let overview = report(input);
        let time = owned_generated_at(&overview);
        assert_eq!(time.subsec_nanoseconds(), nanos);
        assert_eq!(serde_json::to_value(overview).unwrap(), expected(input));
    }
}

fn legacy_activity(student: &StudentLearningOverview) -> &Option<chrono::DateTime<chrono::Utc>> {
    &student.last_activity_at
}

fn legacy_progress_times(
    progress: &LabProgress,
) -> (
    &Option<chrono::DateTime<chrono::Utc>>,
    &Option<chrono::DateTime<chrono::Utc>>,
) {
    (&progress.last_attempt_at, &progress.completed_at)
}

fn expected(timestamp: &str) -> Value {
    json!({
        "generated_at": timestamp,
        "total_labs": 2,
        "active_students": 2,
        "students": [
            {
                "username": "synthetic-z",
                "completed_labs": 1,
                "total_labs": 2,
                "total_attempts": 3,
                "last_activity_at": "2017-01-01T00:00:00.123400Z",
                "labs": [
                    {
                        "lab": {
                            "id": "synthetic-last", "position": 2, "title": "Synthetic lab 2",
                            "summary": "Metadata, not execution evidence", "doc_slug": "synthetic-lab-2",
                            "template_id": "synthetic-template"
                        },
                        "status": "completed", "attempts": 3,
                        "latest_stage": "synthetic-stage", "latest_feedback": ["first feedback", "检查边界"],
                        "last_attempt_at": "2016-12-31T23:59:60.250Z",
                        "completed_at": "1969-12-31T23:59:59.999999999Z"
                    },
                    {
                        "lab": {
                            "id": "synthetic-first", "position": 1, "title": "Synthetic lab 1",
                            "summary": "Metadata, not execution evidence", "doc_slug": "synthetic-lab-1",
                            "template_id": null
                        },
                        "status": "not_started", "attempts": 0,
                        "latest_stage": null, "latest_feedback": [],
                        "last_attempt_at": null, "completed_at": null
                    }
                ]
            },
            {
                "username": "synthetic-a", "completed_labs": 0, "total_labs": 2,
                "total_attempts": 0, "last_activity_at": null, "labs": []
            }
        ]
    })
}

#[test]
fn teacher_overview_serializes_literal_generated_times_and_unchanged_nested_values() {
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
    ] {
        let overview = report(input);
        assert!(legacy_activity(&overview.students[0]).is_some());
        assert!(legacy_activity(&overview.students[1]).is_none());
        let times = legacy_progress_times(&overview.students[0].labs[0]);
        assert!(times.0.is_some() && times.1.is_some());
        let json = serde_json::to_value(overview).unwrap();
        assert_eq!(json, expected(canonical), "{input}");
        assert_eq!(json.as_object().unwrap().len(), 4);
    }
}

#[test]
fn teacher_overview_generated_time_autosi_keeps_zero_three_six_and_nine_digits() {
    for (input, canonical) in [
        ("1970-01-01T00:00:01.000000000Z", "1970-01-01T00:00:01Z"),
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
            serde_json::to_value(report(input)).unwrap(),
            expected(canonical)
        );
    }
}

#[test]
fn teacher_overview_serialization_preserves_supplied_student_and_lab_order() {
    let mut overview = report("2000-01-01T00:00:00Z");
    overview.students[0].labs.reverse();
    overview.students.reverse();
    let json = serde_json::to_value(overview).unwrap();
    assert_eq!(json["students"][0]["username"], "synthetic-a");
    assert_eq!(json["students"][1]["username"], "synthetic-z");
    assert_eq!(
        json["students"][1]["labs"][0]["lab"]["id"],
        "synthetic-first"
    );
    assert_eq!(
        json["students"][1]["labs"][1]["lab"]["id"],
        "synthetic-last"
    );
    assert_eq!(
        json["students"][1]["labs"][1]["last_attempt_at"],
        "2016-12-31T23:59:60.250Z"
    );
}

#[test]
fn teacher_overview_serializes_empty_students_without_omitting_the_four_fields() {
    let mut overview = report("1970-01-01T00:00:00Z");
    overview.active_students = 0;
    overview.students.clear();
    assert_eq!(
        serde_json::to_value(overview).unwrap(),
        json!({"generated_at": "1970-01-01T00:00:00Z", "total_labs": 2, "active_students": 0, "students": []})
    );
}

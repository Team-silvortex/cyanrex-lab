use super::*;
use crate::models::learning::{LabProgressStatus, LabTeacherFeedback};
use crate::timestamp::{TimestampSpan, UtcTimestamp};
use serde_json::{json, Value};
use std::{cell::Cell, time::SystemTime};

fn attempt(index: usize) -> LabAttempt {
    LabAttempt {
        id: format!("row-{index}"),
        username: format!("student-{}", index % 7),
        lab_id: lab_definitions()[index % 5].id.clone(),
        template_id: None,
        source: "not used by aggregates".repeat(100),
        source_sha256: "hash".into(),
        run_success: index % 4 == 0,
        stage: format!("stage-{index}"),
        attach_expected: false,
        attach_verified: false,
        completed: index % 3 == 0,
        feedback: vec![format!("feedback-{index}"), "检查边界".into()],
        teacher_feedback: Some(LabTeacherFeedback {
            reviewer: "teacher".into(),
            comment: "not automated feedback".into(),
            revision: 1,
            updated_at: UtcTimestamp::from_unix_parts(1_800_000_000, 0).unwrap(),
        }),
        created_at: UtcTimestamp::from_unix_parts(1_700_000_000 + (index % 11) as i64, 0).unwrap(),
    }
}

// Frozen previous reduction: stable timestamp sorting, first equal-time record wins.
fn legacy_progress(attempts: &[&LabAttempt]) -> Vec<LabProgress> {
    lab_definitions()
        .into_iter()
        .map(|lab| {
            let mut matching: Vec<_> = attempts
                .iter()
                .copied()
                .filter(|row| row.lab_id == lab.id)
                .collect();
            matching.sort_by_key(|row| std::cmp::Reverse(row.created_at));
            let latest = matching.first().copied();
            let completed_at = matching
                .iter()
                .filter(|row| row.completed)
                .map(|row| row.created_at)
                .min();
            LabProgress {
                lab,
                status: if completed_at.is_some() {
                    LabProgressStatus::Completed
                } else if matching.is_empty() {
                    LabProgressStatus::NotStarted
                } else {
                    LabProgressStatus::InProgress
                },
                attempts: matching.len() as u32,
                latest_stage: latest.map(|row| row.stage.clone()),
                latest_feedback: latest.map(|row| row.feedback.clone()).unwrap_or_default(),
                last_attempt_at: latest.map(|row| row.created_at),
                completed_at,
            }
        })
        .collect()
}

fn legacy_students(attempts: &[LabAttempt]) -> Value {
    let mut groups: std::collections::HashMap<&str, Vec<&LabAttempt>> =
        std::collections::HashMap::new();
    for row in attempts {
        groups.entry(&row.username).or_default().push(row);
    }
    let mut students: Vec<_> = groups
        .into_iter()
        .map(|(username, rows)| {
            let labs = legacy_progress(&rows);
            crate::models::learning::StudentLearningOverview {
                username: username.into(),
                total_labs: labs.len() as u32,
                completed_labs: labs
                    .iter()
                    .filter(|lab| lab.status == LabProgressStatus::Completed)
                    .count() as u32,
                total_attempts: rows.len() as u32,
                last_activity_at: rows.iter().map(|row| row.created_at).max(),
                labs,
            }
        })
        .collect();
    students.sort_by(|a, b| {
        b.last_activity_at
            .cmp(&a.last_activity_at)
            .then_with(|| a.username.cmp(&b.username))
    });
    json!(students)
}

#[test]
fn bounded_selection_matches_stable_sort_with_ties_and_arbitrary_input_order() {
    let mut rows: Vec<_> = (0..600).map(attempt).collect();
    for rotation in [0, 17, 421] {
        rows.rotate_left(rotation);
        for owner in ["student-0", "student-6", "missing"] {
            let matching = || rows.iter().filter(|row| row.username == owner);
            let mut sorted: Vec<_> = matching().collect();
            sorted.sort_by_key(|row| std::cmp::Reverse(row.created_at));
            for limit in [0, 1, 20, 50, 500] {
                let selected = select_recent(matching(), Some(limit));
                assert_eq!(selected.len(), sorted.len().min(limit));
                assert!(
                    selected.capacity() <= limit,
                    "bounded result storage must not grow with history"
                );
                for (actual, expected) in selected.iter().zip(&sorted) {
                    assert!(
                        std::ptr::eq(*actual, *expected),
                        "return borrowed originals in stable order"
                    );
                }
            }
            assert_eq!(json!(select_recent(matching(), None)), json!(sorted));
        }
    }
}

#[test]
fn zero_limit_does_not_scan_and_a_limited_query_visits_each_input_at_most_once() {
    let rows: Vec<_> = (0..1000).map(attempt).collect();
    let visits = std::cell::Cell::new(0);
    assert!(select_recent(
        rows.iter().inspect(|_| visits.set(visits.get() + 1)),
        Some(0)
    )
    .is_empty());
    assert_eq!(visits.get(), 0);
    let selected = select_recent(
        rows.iter().inspect(|_| visits.set(visits.get() + 1)),
        Some(20),
    );
    assert_eq!(visits.get(), rows.len());
    assert_eq!(selected.len(), 20);
    assert_eq!(selected.capacity(), 20);
}

#[test]
fn single_pass_aggregates_match_previous_progress_and_overview_semantics() {
    let mut rows: Vec<_> = (0..400).map(attempt).collect();
    let mut unknown = attempt(401);
    unknown.username = "only-unknown-lab".into();
    unknown.lab_id = "retired-lab".into();
    rows.push(unknown);
    for rotation in [0, 103, 311] {
        rows.rotate_left(rotation);
        for owner in ["student-0", "student-6", "only-unknown-lab", "missing"] {
            let matching: Vec<_> = rows.iter().filter(|row| row.username == owner).collect();
            assert_eq!(
                json!(progress_from_attempts(matching.iter().copied())),
                json!(legacy_progress(&matching))
            );
        }
        let overview = teacher_overview_from_attempts(rows.iter());
        assert_eq!(overview.active_students, 8);
        assert_eq!(overview.total_labs, 5);
        assert_eq!(json!(overview.students), legacy_students(&rows));
    }
    assert!(teacher_overview_from_attempts(std::iter::empty())
        .students
        .is_empty());
    let visits = std::cell::Cell::new(0);
    teacher_overview_from_attempts(rows.iter().inspect(|_| visits.set(visits.get() + 1)));
    assert_eq!(
        visits.get(),
        rows.len(),
        "overview must consume the input only once"
    );
}

fn assert_native_report_window(
    report: &TeacherLearningOverview,
    before: SystemTime,
    consumed: SystemTime,
    after: SystemTime,
) {
    // Parse actual serialized output so this regression also runs against the pre-cutover model.
    // Real wall-clock observations only: no hook, replacement, delay or monotonic-clock promise.
    let json = serde_json::to_value(report).unwrap();
    let generated: UtcTimestamp = json["generated_at"].as_str().unwrap().parse().unwrap();
    assert!(UtcTimestamp::try_from(before).unwrap() <= generated);
    assert!(UtcTimestamp::try_from(consumed).unwrap() <= generated);
    assert!(generated <= UtcTimestamp::try_from(after).unwrap());
    assert!(!generated.is_leap_second());
    assert_eq!(json.as_object().unwrap().len(), 4);
}

#[test]
fn teacher_overview_empty_samples_native_time_after_iterator_exhaustion() {
    let exhausted = Cell::new(0);
    let consumed = Cell::new(None);
    let input = std::iter::from_fn(|| {
        exhausted.set(exhausted.get() + 1);
        consumed.set(Some(SystemTime::now()));
        None::<&LabAttempt>
    });
    let before = SystemTime::now();
    let report = teacher_overview_from_attempts(input);
    let after = SystemTime::now();
    assert_eq!(
        exhausted.get(),
        1,
        "empty input is consumed in one traversal"
    );
    assert_native_report_window(&report, before, consumed.get().unwrap(), after);
    assert_eq!(report.total_labs, lab_definitions().len() as u32);
    assert_eq!(report.active_students, 0);
    assert!(report.students.is_empty());
    assert_eq!(json!(report.students), legacy_students(&[]));
}

#[test]
fn teacher_overview_single_pass_native_time_keeps_unknown_labs_and_username_ties() {
    let at = UtcTimestamp::from_unix_parts(1_700_000_000, 123_456_789).unwrap();
    let mut rows: Vec<_> = (0..5).map(attempt).collect();
    for (row, name) in rows
        .iter_mut()
        .zip(["zulu", "alpha", "alpha", "only-unknown", "older"])
    {
        row.username = name.into();
        row.created_at = at;
        row.completed = false;
        row.lab_id = lab_definitions()[0].id.clone();
    }
    rows[1].stage = "first-equal-time".into();
    rows[2].stage = "later-equal-time".into();
    rows[2].completed = true;
    rows[3].lab_id = "retired-lab".into();
    rows[3].completed = true;
    rows[4].created_at = at - TimestampSpan::seconds(1);
    let visits = Cell::new(0);
    let exhausted = Cell::new(0);
    let consumed = Cell::new(None);
    let mut iterator = rows.iter();
    let input = std::iter::from_fn(|| {
        let next = iterator.next();
        if next.is_some() {
            visits.set(visits.get() + 1);
        } else {
            exhausted.set(exhausted.get() + 1);
        }
        consumed.set(Some(SystemTime::now()));
        next
    });
    let before = SystemTime::now();
    let report = teacher_overview_from_attempts(input);
    let after = SystemTime::now();
    assert_eq!(
        visits.get(),
        rows.len(),
        "each borrowed original is consumed once"
    );
    assert_eq!(exhausted.get(), 1);
    assert_native_report_window(&report, before, consumed.get().unwrap(), after);
    assert_eq!(report.total_labs, 5);
    assert_eq!(report.active_students, 4);
    assert_eq!(json!(report.students), legacy_students(&rows));
    assert_eq!(
        report
            .students
            .iter()
            .map(|row| row.username.as_str())
            .collect::<Vec<_>>(),
        ["alpha", "only-unknown", "zulu", "older"]
    );
    let alpha = &report.students[0];
    assert_eq!(alpha.total_attempts, 2);
    assert_eq!(alpha.completed_labs, 1);
    assert_eq!(alpha.last_activity_at, Some(at));
    assert_eq!(
        alpha.labs[0].latest_stage.as_deref(),
        Some("first-equal-time")
    );
    assert_eq!(alpha.labs[0].latest_feedback, rows[1].feedback);
    assert_eq!(alpha.labs[0].completed_at, Some(at));
    let unknown = &report.students[1];
    assert_eq!(unknown.total_attempts, 1);
    assert_eq!(unknown.last_activity_at, Some(at));
    assert_eq!(unknown.completed_labs, 0);
    assert_eq!(unknown.labs.len(), 5);
    assert!(unknown
        .labs
        .iter()
        .all(|lab| lab.attempts == 0 && lab.status == LabProgressStatus::NotStarted));
}

#[test]
fn learning_raw_leap_bounds_and_equal_times_keep_original_ranking_and_derived_values() {
    // These literal inputs also run against the old public fields before the cutover.
    let times = [
        "-0001-01-01T00:00:00Z",
        "1969-12-31T23:59:59.999999999Z",
        "2016-12-31T23:59:59.999999999Z",
        "2016-12-31T23:59:60.250Z",
        "2017-01-01T00:00:00.250Z",
        "2017-01-01T00:00:00.250Z",
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:60.250Z",
        "-262143-01-01T00:00:00Z",
        "+262142-12-31T23:59:60.250Z",
    ];
    let mut rows: Vec<_> = (0..times.len()).map(attempt).collect();
    for (index, (row, time)) in rows.iter_mut().zip(times).enumerate() {
        row.username = "alpha".into();
        row.lab_id = lab_definitions()[0].id.clone();
        row.created_at = time.parse().unwrap();
        row.completed = matches!(index, 0 | 1 | 3 | 6 | 8);
    }
    rows[9].username = "beta".into();
    rows[9].lab_id = "unknown-lab".into();
    rows[9].completed = true;
    let matching = || rows.iter().filter(|row| row.username == "alpha");
    let order = [7, 6, 4, 5, 3, 2, 1, 0, 8];
    for limit in [Some(1), Some(3), Some(5), Some(20), None] {
        let selected = select_recent(matching(), limit);
        let expected = &order[..limit.unwrap_or(order.len()).min(order.len())];
        assert_eq!(selected.len(), expected.len());
        for (row, index) in selected.iter().zip(expected) {
            assert!(std::ptr::eq(*row, &rows[*index]));
        }
    }
    // The leap and next-minute values flatten to the same POSIX instant, but are not equal.
    assert!(rows[3].created_at < rows[4].created_at);
    let progress = progress_from_attempts(matching());
    assert_eq!(progress[0].attempts, 9);
    assert_eq!(progress[0].status, LabProgressStatus::Completed);
    assert_eq!(progress[0].latest_stage, rows[7].stage.clone().into());
    assert_eq!(progress[0].latest_feedback, rows[7].feedback);
    assert_eq!(json!(progress[0].last_attempt_at), times[7]);
    assert_eq!(json!(progress[0].completed_at), times[8]);
    let report = teacher_overview_from_attempts(rows.iter());
    assert_eq!(report.active_students, 2);
    assert_eq!(report.students[0].username, "alpha");
    assert_eq!(report.students[1].username, "beta");
    assert_eq!(report.students[0].total_attempts, 9);
    assert_eq!(report.students[0].completed_labs, 1);
    assert_eq!(json!(report.students[0].last_activity_at), times[7]);
    assert_eq!(json!(report.students[0].labs), json!(progress));
    let unknown = &report.students[1];
    assert_eq!(unknown.total_attempts, 1);
    assert_eq!(unknown.completed_labs, 0);
    assert_eq!(json!(unknown.last_activity_at), times[9]);
    assert!(unknown.labs.iter().all(|lab| lab.attempts == 0
        && lab.status == LabProgressStatus::NotStarted
        && lab.last_attempt_at.is_none()
        && lab.completed_at.is_none()));
}

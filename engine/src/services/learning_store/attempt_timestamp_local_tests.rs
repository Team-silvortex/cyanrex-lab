//! The actual local record path, frozen before replacing its public timestamp fields.
use super::{attempt, outcome, Fixture, LearningStore, SaveTeacherFeedbackRequest};
use crate::timestamp::UtcTimestamp;
use serde_json::{json, Value};
use std::time::SystemTime;

fn raw_rows() -> (Vec<Value>, Vec<Value>) {
    let inputs = [
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
        ("2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z"),
        ("2017-01-01T01:00:00.250+01:00", "2017-01-01T00:00:00.250Z"),
        ("2017-01-01T00:00:00.250000000Z", "2017-01-01T00:00:00.250Z"),
        (
            "1969-12-31T23:59:59.999999999Z",
            "1969-12-31T23:59:59.999999999Z",
        ),
        (
            "+262142-12-31T23:59:60.123456789Z",
            "+262142-12-31T23:59:60.123456789Z",
        ),
    ];
    let mut raw = Vec::new();
    let mut expected = Vec::new();
    for (index, (input, canonical)) in inputs.into_iter().enumerate() {
        let mut row = serde_json::to_value(attempt("alice", index)).unwrap();
        row["created_at"] = json!(input);
        row["completed"] = json!(index == 0);
        let mut normalized = row.clone();
        normalized["created_at"] = json!(canonical);
        if index % 2 == 0 {
            row.as_object_mut().unwrap().remove("teacher_feedback");
        }
        raw.push(row);
        expected.push(normalized);
    }
    (raw, expected)
}

#[tokio::test]
async fn legacy_attempt_times_cold_load_project_save_and_reopen_without_file_migration() {
    let fixture = Fixture::new();
    let path = fixture.0.join("attempts.json");
    let (raw, mut expected) = raw_rows();
    let bytes = serde_json::to_vec_pretty(&raw).unwrap();
    std::fs::write(&path, &bytes).unwrap();
    let store = LearningStore::with_local_data_path(path.clone());
    let recent = store.recent_attempts_for_user("alice", 20).await.unwrap();
    assert_eq!(recent.len(), 6);
    for (row, index) in recent.iter().zip([5, 2, 3, 1, 4, 0]) {
        assert_eq!(serde_json::to_value(row).unwrap(), expected[index]);
    }
    let progress = store.progress_for_user("alice").await.unwrap();
    assert_eq!(
        json!(progress[0].last_attempt_at),
        expected[5]["created_at"]
    );
    assert_eq!(json!(progress[0].completed_at), expected[0]["created_at"]);
    let overview = store.teacher_overview().await.unwrap();
    assert_eq!(overview.students.len(), 1);
    assert_eq!(overview.students[0].username, "alice");
    assert_eq!(
        json!(overview.students[0].last_activity_at),
        expected[5]["created_at"]
    );
    assert_eq!(json!(overview.students[0].labs), json!(progress));
    assert_eq!(
        std::fs::read(&path).unwrap(),
        bytes,
        "reads never normalize the stored file"
    );
    let saved = store
        .save_teacher_feedback(
            "teacher",
            &SaveTeacherFeedbackRequest {
                username: "alice".into(),
                attempt_id: expected[0]["id"].as_str().unwrap().into(),
                comment: "new feedback, not new execution evidence".into(),
                expected_revision: 0,
            },
        )
        .await
        .unwrap();
    expected[0]["teacher_feedback"] = serde_json::to_value(saved).unwrap();
    let actual: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(
        actual,
        json!(expected),
        "the existing pretty array format and every other field remain exact"
    );
    let reopened = LearningStore::with_local_data_path(path);
    for value in expected {
        let id = value["id"].as_str().unwrap();
        assert_eq!(
            json!(reopened
                .attempt_for_user("alice", id)
                .await
                .unwrap()
                .unwrap()),
            value
        );
        assert!(reopened
            .attempt_for_user("bob", id)
            .await
            .unwrap()
            .is_none());
    }
}

#[tokio::test]
async fn invalid_late_attempt_time_never_publishes_partial_snapshot_and_same_store_recovers() {
    let fixture = Fixture::new();
    let path = fixture.0.join("attempts.json");
    let (mut rows, _) = raw_rows();
    rows.last_mut().unwrap()["created_at"] = json!("+262143-01-01T00:00:00Z");
    let bytes = serde_json::to_vec_pretty(&rows).unwrap();
    std::fs::write(&path, &bytes).unwrap();
    let store = LearningStore::with_local_data_path(path.clone());
    assert!(store.attempts_for_user("alice").await.is_err());
    assert!(!store.memory_loaded.initialized());
    assert!(store.in_memory.read().await.is_empty());
    assert_eq!(std::fs::read(&path).unwrap(), bytes);
    let (repaired, _) = raw_rows();
    let repaired = serde_json::to_vec_pretty(&repaired).unwrap();
    std::fs::write(&path, &repaired).unwrap();
    assert_eq!(store.attempts_for_user("alice").await.unwrap().len(), 6);
    assert!(store.memory_loaded.initialized());
    assert_eq!(std::fs::read(&path).unwrap(), repaired);
}

#[tokio::test]
async fn learning_run_samples_native_time_and_persists_the_exact_returned_timestamp() {
    let fixture = Fixture::new();
    let path = fixture.0.join("attempts.json");
    let store = LearningStore::with_local_data_path(path.clone());
    assert!(store.record_run("bad/name", outcome()).await.is_err());
    assert!(!path.exists());
    let before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let recorded = store.record_run("alice", outcome()).await.unwrap();
    let after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
    let wire = json!(&recorded);
    let at: UtcTimestamp = wire["created_at"].as_str().unwrap().parse().unwrap();
    assert!(before <= at && at <= after);
    assert!(!at.is_leap_second());
    let bytes = std::fs::read(&path).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&bytes).unwrap(),
        json!([wire])
    );
    let loaded = LearningStore::with_local_data_path(path.clone())
        .attempt_for_user("alice", &recorded.id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(json!(loaded), json!(recorded));
    assert_eq!(std::fs::read(path).unwrap(), bytes);
}

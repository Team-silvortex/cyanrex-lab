//! Real local files and snapshot publication, not PostgreSQL or authorization evidence.
use super::*;
use std::time::Duration;

const LEAP: &str = "2016-12-31T23:59:60.250Z";

fn legacy_row(owner: &str, index: usize, timestamp: serde_json::Value) -> serde_json::Value {
    let mut row = json!(attempt(owner, index));
    row["teacher_feedback"] = json!({
        "reviewer": "legacy-teacher", "comment": "旧反馈 / unchanged", "revision": 7,
        "updated_at": timestamp, "future_feedback_field": ["ignored", null]
    });
    row["future_attempt_field"] = json!({"ignored": true});
    row
}

fn cold(fixture: &Fixture, name: &str, rows: serde_json::Value) -> (LearningStore, Vec<u8>) {
    let path = fixture.0.join(name);
    let bytes = format!(" \n{}\n\t", serde_json::to_string_pretty(&rows).unwrap()).into_bytes();
    std::fs::write(&path, &bytes).unwrap();
    (LearningStore::with_local_data_path(path), bytes)
}

fn request(owner: &str, index: usize, revision: u32) -> SaveTeacherFeedbackRequest {
    SaveTeacherFeedbackRequest {
        username: owner.into(),
        attempt_id: Uuid::from_u128(index as u128 + 1).to_string(),
        comment: "new feedback / 新反馈".into(),
        expected_revision: revision,
    }
}

async fn disk_matches_memory(store: &LearningStore) {
    let rows = store.in_memory.read().await.clone();
    let rows: Vec<_> = rows.iter().map(Arc::as_ref).collect();
    assert!(std::fs::read(&store.data_path).unwrap() == serde_json::to_vec_pretty(&rows).unwrap());
}

#[tokio::test]
async fn cold_legacy_feedback_keeps_exact_file_bytes_and_literal_time_precision() {
    let fixture = Fixture::new();
    for (index, (input, canonical)) in [
        (
            "1970-01-01T01:00:01.123400+01:00",
            "1970-01-01T00:00:01.123400Z",
        ),
        (
            "\u{2003}2026-12-03T01:02:03 uTc\u{a0}",
            "2026-12-03T01:02:03Z",
        ),
        ("2026-1-2T1:2:3Z", "2026-01-02T01:02:03Z"),
        (
            "1969-12-31T23:59:59.999999999Z",
            "1969-12-31T23:59:59.999999999Z",
        ),
        (LEAP, LEAP),
        ("-4712-01-01T00:00:00Z", "-4712-01-01T00:00:00Z"),
        ("-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"),
        (
            "+262142-12-31T23:59:60.999999999Z",
            "+262142-12-31T23:59:60.999999999Z",
        ),
    ]
    .into_iter()
    .enumerate()
    {
        let (store, bytes) = cold(
            &fixture,
            &format!("legacy-{index}.json"),
            json!([legacy_row("alice", 0, json!(input)), attempt("bob", 1)]),
        );
        assert!(!store.memory_loaded.initialized());
        let row = store
            .attempt_for_user("alice", &request("alice", 0, 7).attempt_id)
            .await
            .unwrap()
            .unwrap();
        let feedback = serde_json::to_value(&row.teacher_feedback).unwrap();
        assert_eq!(
            feedback,
            json!({
                "reviewer": "legacy-teacher", "comment": "旧反馈 / unchanged", "revision": 7,
                "updated_at": canonical
            })
        );
        assert_eq!(row.source, attempt("alice", 0).source);
        assert!(store
            .attempt_for_user("bob", &row.id)
            .await
            .unwrap()
            .is_none());
        assert_eq!(store.attempts_for_user("bob").await.unwrap().len(), 1);
        assert!(store.attempts_for_user("a/lice").await.unwrap().is_empty());
        assert!(
            std::fs::read(&store.data_path).unwrap() == bytes,
            "cold reads cannot rewrite legacy JSON"
        );
        assert_eq!(std::fs::read_dir(&fixture.0).unwrap().count(), index + 1);
    }
}

#[tokio::test]
async fn bad_feedback_time_blocks_whole_snapshot_and_save_until_same_store_input_is_repaired() {
    let fixture = Fixture::new();
    for (index, invalid) in [json!("not a timestamp"), serde_json::Value::Null, json!(17)]
        .into_iter()
        .enumerate()
    {
        let good = legacy_row("alice", 0, json!(LEAP));
        let (store, bytes) = cold(
            &fixture,
            &format!("invalid-{index}.json"),
            json!([good.clone(), legacy_row("bob", 1, invalid)]),
        );
        for _ in 0..2 {
            assert!(store.attempts_for_user("alice").await.is_err());
            assert!(matches!(
                store
                    .save_teacher_feedback("teacher", &request("alice", 0, 7))
                    .await,
                Err(LearningFeedbackError::Storage(_))
            ));
            assert!(!store.memory_loaded.initialized());
            assert!(
                store.in_memory.read().await.is_empty(),
                "no valid prefix may become a snapshot"
            );
            assert!(store.persist_lock.try_lock().is_ok());
            assert!(
                std::fs::read(&store.data_path).unwrap() == bytes,
                "failed load/save cannot repair or truncate input"
            );
        }
        let repaired = serde_json::to_vec(&json!([
            good,
            legacy_row("bob", 1, json!("2000-01-01T00:00:00.000000001Z"))
        ]))
        .unwrap();
        std::fs::write(&store.data_path, &repaired).unwrap();
        assert_eq!(store.attempts_for_user("alice").await.unwrap().len(), 1);
        assert!(std::fs::read(&store.data_path).unwrap() == repaired);
        assert_eq!(
            store
                .save_teacher_feedback("teacher", &request("alice", 0, 7))
                .await
                .unwrap()
                .revision,
            8
        );
        disk_matches_memory(&store).await;
        assert_eq!(std::fs::read_dir(&fixture.0).unwrap().count(), index + 1);
    }
}

#[tokio::test]
async fn local_feedback_cas_persists_exact_returned_time_and_preserves_old_snapshot_generation() {
    let fixture = Fixture::new();
    let (store, _) = cold(
        &fixture,
        "cas.json",
        json!([
            legacy_row("alice", 0, json!(LEAP)),
            legacy_row("bob", 1, json!("2000-01-01T01:00:00.000000001+01:00"))
        ]),
    );
    store.load_memory().await.unwrap();
    let before = store.in_memory.read().await.clone();
    let original = serde_json::to_value(before[0].as_ref()).unwrap();
    let update = request("alice", 0, 7);
    let (first, second) = tokio::join!(
        store.save_teacher_feedback("teacher", &update),
        store.save_teacher_feedback("another-teacher", &update),
    );
    assert_eq!(usize::from(first.is_ok()) + usize::from(second.is_ok()), 1);
    let saved = match (first, second) {
        (Ok(saved), Err(LearningFeedbackError::Conflict))
        | (Err(LearningFeedbackError::Conflict), Ok(saved)) => saved,
        _ => panic!("exactly one current revision may persist"),
    };
    assert_eq!(saved.revision, 8);
    let after = store.in_memory.read().await.clone();
    assert!(!Arc::ptr_eq(&before, &after));
    assert!(!Arc::ptr_eq(&before[0], &after[0]));
    assert!(
        Arc::ptr_eq(&before[1], &after[1]),
        "unrelated payload must retain its allocation"
    );
    assert_eq!(serde_json::to_value(before[0].as_ref()).unwrap(), original);
    assert_eq!(original["teacher_feedback"]["updated_at"], LEAP);
    let mut expected = original;
    expected["teacher_feedback"] = serde_json::to_value(&saved).unwrap();
    assert_eq!(serde_json::to_value(after[0].as_ref()).unwrap(), expected);
    disk_matches_memory(&store).await;
    let loaded = LearningStore::with_local_data_path(store.data_path.clone());
    assert_eq!(
        serde_json::to_value(loaded.attempts_for_user("alice").await.unwrap().remove(0)).unwrap(),
        expected
    );
    let bytes = std::fs::read(&store.data_path).unwrap();
    assert!(matches!(
        store.save_teacher_feedback("teacher", &update).await,
        Err(LearningFeedbackError::Conflict)
    ));
    assert!(matches!(
        store
            .save_teacher_feedback("teacher", &request("bob", 0, 8))
            .await,
        Err(LearningFeedbackError::NotFound)
    ));
    assert!(Arc::ptr_eq(&after, &*store.in_memory.read().await));
    assert!(std::fs::read(&store.data_path).unwrap() == bytes);
}

#[tokio::test]
async fn failed_feedback_persistence_keeps_the_old_timestamp_and_cas_generation_retryable() {
    let fixture = Fixture::new();
    let (store, original) = cold(
        &fixture,
        "failed.json",
        json!([legacy_row("alice", 0, json!(LEAP))]),
    );
    store.load_memory().await.unwrap();
    let before = store.in_memory.read().await.clone();
    let backup = fixture.0.join("backup.json");
    std::fs::rename(&store.data_path, &backup).unwrap();
    std::fs::create_dir(&store.data_path).unwrap();
    assert!(matches!(
        store
            .save_teacher_feedback("teacher", &request("alice", 0, 7))
            .await,
        Err(LearningFeedbackError::Storage(_))
    ));
    assert!(Arc::ptr_eq(&before, &*store.in_memory.read().await));
    assert_eq!(
        serde_json::to_value(&before[0].teacher_feedback).unwrap()["updated_at"],
        LEAP
    );
    assert!(std::fs::read(&backup).unwrap() == original);
    assert_eq!(
        std::fs::read_dir(&fixture.0).unwrap().count(),
        2,
        "failed rename must clean temporary file"
    );
    std::fs::remove_dir(&store.data_path).unwrap();
    std::fs::rename(backup, &store.data_path).unwrap();
    assert_eq!(
        store
            .save_teacher_feedback("teacher", &request("alice", 0, 7))
            .await
            .unwrap()
            .revision,
        8
    );
    disk_matches_memory(&store).await;
}

#[tokio::test]
async fn cancelled_feedback_commit_finishes_one_generation_and_keeps_the_legacy_snapshot() {
    let fixture = Fixture::new();
    let (store, bytes) = cold(
        &fixture,
        "cancelled.json",
        json!([legacy_row("alice", 0, json!(LEAP))]),
    );
    store.load_memory().await.unwrap();
    let before = store.in_memory.read().await.clone();
    let reader = store.in_memory.read().await;
    let writer = store.clone();
    let update = request("alice", 0, 7);
    let pending =
        tokio::spawn(async move { writer.save_teacher_feedback("teacher", &update).await });
    let renamed = tokio::time::timeout(Duration::from_secs(5), async {
        while std::fs::read(&store.data_path).unwrap() == bytes {
            tokio::time::sleep(Duration::from_millis(2)).await;
        }
    })
    .await;
    pending.abort();
    let cancelled = pending.await.unwrap_err().is_cancelled();
    let lock_retained = store.persist_lock.try_lock().is_err();
    drop(reader);
    drop(
        tokio::time::timeout(Duration::from_secs(5), store.persist_lock.lock())
            .await
            .unwrap(),
    );
    assert!(
        renamed.is_ok(),
        "commit must rename before final publication"
    );
    assert!(
        cancelled && lock_retained,
        "detached commit must retain writer admission"
    );
    assert_eq!(
        serde_json::to_value(&before[0].teacher_feedback).unwrap()["updated_at"],
        LEAP
    );
    assert_eq!(before[0].teacher_feedback.as_ref().unwrap().revision, 7);
    disk_matches_memory(&store).await;
    let loaded = LearningStore::with_local_data_path(store.data_path.clone());
    let saved = loaded
        .attempts_for_user("alice")
        .await
        .unwrap()
        .remove(0)
        .teacher_feedback
        .unwrap();
    assert_eq!(saved.revision, 8);
    assert!(matches!(
        store
            .save_teacher_feedback("teacher", &request("alice", 0, 7))
            .await,
        Err(LearningFeedbackError::Conflict)
    ));
    assert_eq!(
        store
            .save_teacher_feedback("teacher", &request("alice", 0, 8))
            .await
            .unwrap()
            .revision,
        9
    );
    disk_matches_memory(&store).await;
}

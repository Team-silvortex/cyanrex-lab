//! Selected-row failures and compatible attempt timestamps; no live-data or schema migration.
use crate::{
    models::learning::{LabAttempt, LabTeacherFeedback},
    services::learning_store::LearningStore,
    sqlx_compat::{self as sqlx, PgPool, PgPoolOptions, Row},
};
use chrono::{DateTime, Utc};
use std::{path::PathBuf, sync::atomic::Ordering};
use uuid::Uuid;

const BAD: &str = "00000000-0000-4000-8000-000000000001";
const GOOD: &str = "00000000-0000-4000-8000-000000000002";
const OTHER: &str = "00000000-0000-4000-8000-000000000003";
const ERROR: &str = "invalid learning record";

fn attempt(id: &str, owner: &str, time: &str) -> LabAttempt {
    LabAttempt {
        id: id.into(),
        username: owner.into(),
        lab_id: "01-first-program".into(),
        template_id: None,
        source: "synthetic SQL source must not be a diagnostic".into(),
        source_sha256: "hash".into(),
        run_success: false,
        stage: "compile".into(),
        attach_expected: false,
        attach_verified: false,
        completed: false,
        feedback: vec!["first".into(), "second".into()],
        teacher_feedback: None,
        created_at: time.parse().unwrap(),
    }
}

struct Fixture {
    admin: PgPool,
    pool: PgPool,
    schema: String,
    root: PathBuf,
    bytes: Vec<u8>,
    store: LearningStore,
}

impl Fixture {
    async fn new() -> Self {
        let url = std::env::var("CYANREX_TEST_DATABASE_URL")
            .expect("explicit disposable PostgreSQL URL required");
        let admin = PgPoolOptions::new().connect(&url).await.unwrap();
        let schema = format!("learning_decode_{}", Uuid::new_v4().simple());
        sqlx::query(&format!("CREATE SCHEMA {schema}"))
            .execute(&admin)
            .await
            .unwrap();
        let scoped = schema.clone();
        let pool = PgPoolOptions::new()
            .max_connections(4)
            .after_connect(move |connection, _| {
                let scoped = scoped.clone();
                Box::pin(async move {
                    sqlx::query("SELECT set_config('search_path', $1, false)")
                        .bind(scoped)
                        .execute(connection)
                        .await?;
                    Ok(())
                })
            })
            .connect(&url)
            .await
            .unwrap();
        let root = std::env::temp_dir().join(format!(
            "cyanrex-learning-decode-{}",
            Uuid::new_v4().simple()
        ));
        std::fs::create_dir(&root).unwrap();
        let path = root.join("attempts.json");
        let mut bait = attempt(BAD, "owner", "2000-01-01T00:00:00Z");
        bait.source = "synthetic stale local bait".into();
        let bytes = serde_json::to_vec_pretty(&[bait]).unwrap();
        std::fs::write(&path, &bytes).unwrap();
        let mut store = LearningStore::with_local_data_path(path);
        store.db_pool = Some(pool.clone());
        assert!(
            store.active_pool().is_some(),
            "explicit test requires CYANREX_DB_FALLBACK enabled"
        );
        store.ensure_schema().await.unwrap();
        for (id, owner, created) in [
            (BAD, "owner", "2026-01-01 00:00:00+00"),
            (GOOD, "owner", "2020-01-01 00:00:00+00"),
            (OTHER, "other", "2026-01-01 00:00:00+00"),
        ] {
            sqlx::query("INSERT INTO learning_attempts
                (id,username,lab_id,source,source_sha256,run_success,stage,attach_expected,attach_verified,completed,feedback,created_at)
                VALUES ($1,$2,'01-first-program','synthetic SQL source must not be a diagnostic','hash',false,'compile',false,false,false,E'first\\nsecond',$3::text::timestamptz)")
                .bind(id).bind(owner).bind(created).execute(&pool).await.unwrap();
        }
        Self {
            admin,
            pool,
            schema,
            root,
            bytes,
            store,
        }
    }

    async fn cleanup(self) {
        self.pool.close().await;
        sqlx::query(&format!("DROP SCHEMA {} CASCADE", self.schema))
            .execute(&self.admin)
            .await
            .unwrap();
        self.admin.close().await;
        std::fs::remove_dir_all(&self.root).unwrap();
    }
}

async fn state(pool: &PgPool) -> String {
    // Keep source, feedback and malformed time text inside PostgreSQL; only the digest leaves it.
    sqlx::query(
        "SELECT md5(COALESCE(string_agg(row::text,'' ORDER BY row::text),'')) AS digest
        FROM (SELECT to_jsonb(t) AS row FROM learning_attempts t) s",
    )
    .fetch_one(pool)
    .await
    .unwrap()
    .get("digest")
}

async fn reset(pool: &PgPool) {
    sqlx::query("UPDATE learning_attempts SET source='synthetic SQL source must not be a diagnostic',
        feedback=E'first\\nsecond', created_at='2026-01-01 00:00:00+00', teacher_feedback_revision=1,
        teacher_feedback_reviewer='teacher', teacher_feedback_comment='stored comment',
        teacher_feedback_updated_at='2026-01-02 00:00:00+00' WHERE id=$1")
        .bind(BAD).execute(pool).await.unwrap();
}

fn failed(result: Result<(), String>) {
    // Never print the unexpected row or underlying decode error, even when this regression is red.
    assert!(
        matches!(result, Err(error) if error == ERROR),
        "selected bad row must return the fixed decode error"
    );
}

async fn reject_all(store: &LearningStore) {
    let results = [
        store.attempt_for_user("owner", BAD).await.map(|_| ()),
        store.attempts_for_user("owner").await.map(|_| ()),
        store
            .recent_attempts_for_user("owner", 20)
            .await
            .map(|_| ()),
        store.progress_for_user("owner").await.map(|_| ()),
        store.teacher_overview().await.map(|_| ()),
    ];
    for result in results {
        failed(result);
    }
}

async fn unchanged_local(store: &LearningStore, bytes: &[u8]) {
    assert!(
        !store.db_disabled.load(Ordering::Relaxed),
        "decode error must not disable PostgreSQL"
    );
    assert!(store.active_pool().is_some());
    assert!(
        !store.memory_loaded.initialized(),
        "selected SQL reads must not load local bait"
    );
    assert!(store.in_memory.read().await.is_empty());
    assert!(
        std::fs::read(&store.data_path).unwrap() == bytes,
        "local bait bytes must remain unchanged"
    );
}

async fn readable(store: &LearningStore, expected: &LabAttempt) {
    let wanted = serde_json::to_value(expected).unwrap();
    let one = store.attempt_for_user("owner", BAD).await.unwrap().unwrap();
    assert_eq!(one.created_at, expected.created_at);
    assert_eq!(
        one.teacher_feedback
            .as_ref()
            .map(|value| super::feedback_micros(value.updated_at)),
        expected
            .teacher_feedback
            .as_ref()
            .map(|value| super::feedback_micros(value.updated_at))
    );
    assert!(
        serde_json::to_value(one).unwrap() == wanted,
        "single SQL record must remain exact"
    );
    for rows in [
        store.attempts_for_user("owner").await.unwrap(),
        store.recent_attempts_for_user("owner", 20).await.unwrap(),
    ] {
        assert_eq!(rows.len(), 2);
        let found = rows.iter().find(|row| row.id == BAD).unwrap();
        assert!(
            serde_json::to_value(found).unwrap() == wanted,
            "selected SQL list must remain exact"
        );
        assert_eq!(
            rows[0].id,
            if expected.created_at < attempt(BAD, "owner", "2020-01-01T00:00:00Z").created_at {
                GOOD
            } else {
                BAD
            }
        );
    }
    let progress = store.progress_for_user("owner").await.unwrap();
    assert_eq!(progress[0].attempts, 2);
    let overview = store.teacher_overview().await.unwrap();
    assert_eq!(overview.active_students, 2);
    assert_eq!(
        overview
            .students
            .iter()
            .find(|row| row.username == "owner")
            .unwrap()
            .total_attempts,
        2
    );
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_learning_selected_corrupt_rows_fail_all_five_reads_without_fallback_or_latched_disable(
) {
    let f = Fixture::new().await;
    let pool = f.pool.clone();
    let store = f.store.clone();
    let bytes = f.bytes.clone();
    let outcome = tokio::spawn(async move {
        for column in ["teacher_feedback_revision", "created_at", "feedback"] {
            sqlx::query(&format!(
                "ALTER TABLE learning_attempts ALTER COLUMN {column} DROP NOT NULL"
            ))
            .execute(&pool)
            .await
            .unwrap();
        }
        for fault in [
            "teacher_feedback_reviewer=NULL",
            "teacher_feedback_comment=NULL",
            "teacher_feedback_updated_at=NULL",
            "teacher_feedback_revision=-1",
            "teacher_feedback_revision=4294967296",
            "teacher_feedback_revision=NULL",
            "feedback=NULL",
            "created_at=NULL",
            "created_at='infinity'",
            "created_at='-infinity'",
            "created_at='262143-01-01 00:00:00+00'",
            "teacher_feedback_updated_at='infinity'",
            "teacher_feedback_updated_at='-infinity'",
            "teacher_feedback_updated_at='262143-01-01 00:00:00+00'",
        ] {
            reset(&pool).await;
            sqlx::query(&format!("UPDATE learning_attempts SET {fault} WHERE id=$1"))
                .bind(BAD)
                .execute(&pool)
                .await
                .unwrap();
            let before = state(&pool).await;
            reject_all(&store).await;
            assert!(
                state(&pool).await == before,
                "selected decode failure must not repair SQL rows"
            );
            unchanged_local(&store, &bytes).await;
            assert_eq!(store.attempts_for_user("other").await.unwrap().len(), 1);
            assert!(store
                .attempt_for_user("other", BAD)
                .await
                .unwrap()
                .is_none());
            reset(&pool).await;
            let mut expected = attempt(BAD, "owner", "2026-01-01T00:00:00Z");
            expected.teacher_feedback = Some(LabTeacherFeedback {
                reviewer: "teacher".into(),
                comment: "stored comment".into(),
                revision: 1,
                updated_at: "2026-01-02T00:00:00Z".parse().unwrap(),
            });
            readable(&store, &expected).await;
            unchanged_local(&store, &bytes).await;
        }
    })
    .await;
    f.cleanup().await;
    outcome
        .expect("learning selected-row acceptance failed; owned schema and file were cleaned up");
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_learning_revision_zero_and_valid_feedback_boundaries_remain_readable() {
    let f = Fixture::new().await;
    let pool = f.pool.clone();
    let store = f.store.clone();
    let bytes = f.bytes.clone();
    let outcome = tokio::spawn(async move {
        for garbage in ["NULL", "'infinity'", "'-infinity'", "'262143-01-01 00:00:00+00'"] {
            reset(&pool).await;
            sqlx::query(&format!("UPDATE learning_attempts SET teacher_feedback_revision=0,
                teacher_feedback_reviewer=NULL,teacher_feedback_comment=NULL,teacher_feedback_updated_at={garbage} WHERE id=$1"))
                .bind(BAD).execute(&pool).await.unwrap();
            let before = state(&pool).await;
            readable(&store, &attempt(BAD, "owner", "2026-01-01T00:00:00Z")).await;
            assert!(state(&pool).await == before, "zero revision does not decode or repair stale optional fields");
            unchanged_local(&store, &bytes).await;
        }
        for (created, updated, created_json, updated_json) in [
            ("4713-01-01 00:00:00+00 BC", "262142-12-31 23:59:59.999999+00", "-4712-01-01T00:00:00Z", "+262142-12-31T23:59:59.999999Z"),
            ("262142-12-31 23:59:59.999999+00", "4713-01-01 00:00:00+00 BC", "+262142-12-31T23:59:59.999999Z", "-4712-01-01T00:00:00Z"),
        ] {
            reset(&pool).await;
            sqlx::query("UPDATE learning_attempts SET created_at=$1::text::timestamptz,teacher_feedback_revision=4294967295,
                teacher_feedback_updated_at=$2::text::timestamptz WHERE id=$3")
                .bind(created).bind(updated).bind(BAD).execute(&pool).await.unwrap();
            let before = state(&pool).await;
            let mut expected = attempt(BAD, "owner", created_json);
            expected.teacher_feedback = Some(LabTeacherFeedback { reviewer: "teacher".into(), comment: "stored comment".into(),
                revision: u32::MAX, updated_at: updated_json.parse().unwrap() });
            assert_eq!(expected.created_at < attempt(BAD, "owner", "2020-01-01T00:00:00Z").created_at, created_json.starts_with('-'));
            readable(&store, &expected).await;
            assert!(state(&pool).await == before);
            unchanged_local(&store, &bytes).await;
        }
    }).await;
    f.cleanup().await;
    outcome.expect("learning feedback compatibility failed; owned schema and file were cleaned up");
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_learning_sql_limits_and_owner_selection_never_filter_or_decode_outside_rows() {
    let f = Fixture::new().await;
    let pool = f.pool.clone();
    let store = f.store.clone();
    let bytes = f.bytes.clone();
    let outcome = tokio::spawn(async move {
        reset(&pool).await;
        sqlx::query("UPDATE learning_attempts SET created_at='2000-01-01',teacher_feedback_comment=NULL WHERE id=$1")
            .bind(BAD).execute(&pool).await.unwrap();
        for invalid_time in ["2000-01-01 00:00:00+00", "-infinity"] {
            sqlx::query("UPDATE learning_attempts SET created_at=$1::text::timestamptz WHERE id=$2")
                .bind(invalid_time).bind(BAD).execute(&pool).await.unwrap();
            let before = state(&pool).await;
            for limit in [0, 1] {
                let rows = store.recent_attempts_for_user("owner", limit).await.unwrap();
                assert_eq!(rows.len(), 1);
                assert_eq!(rows[0].id, GOOD, "LIMIT uses original created_at order before decoding");
            }
            assert_eq!(store.attempt_for_user("owner", GOOD).await.unwrap().unwrap().id, GOOD);
            assert!(store.attempt_for_user("other", BAD).await.unwrap().is_none());
            assert_eq!(store.attempts_for_user("other").await.unwrap().len(), 1);
            reject_all(&store).await;
            failed(store.recent_attempts_for_user("owner", 2).await.map(|_| ()));
            assert!(state(&pool).await == before);
            unchanged_local(&store, &bytes).await;
        }
        for invalid_time in ["infinity", "262143-01-01 00:00:00+00"] {
            sqlx::query("UPDATE learning_attempts SET created_at=$1::text::timestamptz WHERE id=$2")
                .bind(invalid_time).bind(BAD).execute(&pool).await.unwrap();
            let before = state(&pool).await;
            failed(store.recent_attempts_for_user("owner", 1).await.map(|_| ()));
            assert!(state(&pool).await == before, "selected bad newest row cannot be WHERE-filtered for the next good row");
            unchanged_local(&store, &bytes).await;
        }
        reset(&pool).await;
        assert_eq!(store.recent_attempts_for_user("owner", 1).await.unwrap()[0].id, BAD);
        unchanged_local(&store, &bytes).await;
    }).await;
    f.cleanup().await;
    outcome
        .expect("learning SQL selection acceptance failed; owned schema and file were cleaned up");
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_learning_attempt_timestamps_keep_legacy_sql_precision_and_native_return() {
    use crate::{services::learning_store::LearningRunOutcome, timestamp::UtcTimestamp};
    use serde_json::json;
    use std::time::SystemTime;

    let f = Fixture::new().await;
    let (pool, store, root, bytes) = (
        f.pool.clone(),
        f.store.clone(),
        f.root.clone(),
        f.bytes.clone(),
    );
    let outcome = tokio::spawn(async move {
        for (input, expected_time) in [
            (
                "2026-12-03T12:34:56.123456789+05:45",
                "2026-12-03T06:49:56.123456Z",
            ),
            ("1999-12-31T23:59:59.999999999Z", "2000-01-01T00:00:00Z"),
            (
                "1999-12-31T23:59:59.999998999Z",
                "1999-12-31T23:59:59.999999Z",
            ),
            ("2000-01-01T00:00:00.000000999Z", "2000-01-01T00:00:00Z"),
            ("2016-12-31T23:59:60.500000999Z", "2017-01-01T00:00:00.500Z"),
            ("1999-12-31T23:59:60.000000001Z", "2000-01-01T00:00:00Z"),
            (
                "-4712-01-01T00:00:00.123456789Z",
                "-4712-01-01T00:00:00.123457Z",
            ),
            (
                "+262142-12-31T23:59:59.999999999Z",
                "+262142-12-31T23:59:59.999999Z",
            ),
        ] {
            // Seed through the actual old typed codec, not the candidate's encoder or a text cast.
            let legacy: DateTime<Utc> = input.parse().unwrap();
            sqlx::query("UPDATE learning_attempts SET created_at=$1,completed=true WHERE id=$2")
                .bind(legacy)
                .bind(BAD)
                .execute(&pool)
                .await
                .unwrap();
            let before = state(&pool).await;
            let mut cold = LearningStore::with_local_data_path(root.join("attempts.json"));
            cold.db_pool = Some(pool.clone());
            let mut expected = attempt(BAD, "owner", expected_time);
            expected.completed = true;
            readable(&cold, &expected).await;
            let time: UtcTimestamp = expected_time.parse().unwrap();
            let latest = time.max("2020-01-01T00:00:00Z".parse().unwrap());
            let progress = cold.progress_for_user("owner").await.unwrap();
            assert_eq!(json!(progress[0].last_attempt_at), json!(latest));
            assert_eq!(json!(progress[0].completed_at), json!(time));
            let overview = cold.teacher_overview().await.unwrap();
            let owner = overview
                .students
                .iter()
                .find(|student| student.username == "owner")
                .unwrap();
            assert_eq!(owner.completed_labs, 1);
            assert_eq!(json!(owner.last_activity_at), json!(latest));
            assert!(cold.attempt_for_user("other", BAD).await.unwrap().is_none());
            assert_eq!(cold.attempts_for_user("other").await.unwrap()[0].id, OTHER);
            assert!(
                state(&pool).await == before,
                "cold SQL projections cannot rewrite historical rows"
            );
            unchanged_local(&cold, &bytes).await;
        }

        let before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
        let saved = store
            .record_run(
                "native-owner",
                LearningRunOutcome {
                    lab_id: "01-first-program",
                    template_id: Some("xdp-pass"),
                    source: "synthetic native SQL attempt",
                    run_success: false,
                    stage: "compile",
                    attach_expected: false,
                    attach_verified: false,
                },
            )
            .await
            .unwrap();
        let after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
        // JSON keeps this baseline executable against both the old and new public field types.
        let returned = json!(&saved);
        let native: UtcTimestamp = returned["created_at"].as_str().unwrap().parse().unwrap();
        assert!(before <= native && native <= after);
        assert!(!native.is_leap_second());
        let nanos = (i128::from(native.unix_seconds()) - 946_684_800) * 1_000_000_000
            + i128::from(native.subsec_nanoseconds());
        let micros = nanos / 1_000;
        let quantized = UtcTimestamp::from_unix_parts(
            (micros.div_euclid(1_000_000) + 946_684_800)
                .try_into()
                .unwrap(),
            (micros.rem_euclid(1_000_000) * 1_000).try_into().unwrap(),
        )
        .unwrap();
        let stored: UtcTimestamp =
            sqlx::query("SELECT created_at FROM learning_attempts WHERE id=$1")
                .bind(&saved.id)
                .fetch_one(&pool)
                .await
                .unwrap()
                .try_get("created_at")
                .unwrap();
        assert_eq!(stored, quantized);
        assert_eq!(stored.subsec_nanoseconds() % 1_000, 0);
        let before_reads = state(&pool).await;
        let mut cold = LearningStore::with_local_data_path(root.join("attempts.json"));
        cold.db_pool = Some(pool.clone());
        let mut expected = returned.clone();
        expected["created_at"] = json!(quantized);
        let loaded = cold
            .attempt_for_user("native-owner", &saved.id)
            .await
            .unwrap()
            .unwrap();
        assert!(
            json!(loaded) == expected,
            "cold SQL keeps every original attempt field"
        );
        for rows in [
            cold.attempts_for_user("native-owner").await.unwrap(),
            cold.recent_attempts_for_user("native-owner", 1)
                .await
                .unwrap(),
        ] {
            assert_eq!(rows.len(), 1);
            assert!(json!(&rows[0]) == expected);
        }
        let progress = cold.progress_for_user("native-owner").await.unwrap();
        assert_eq!(progress[0].attempts, 1);
        assert_eq!(json!(progress[0].last_attempt_at), json!(quantized));
        assert!(progress[0].completed_at.is_none());
        let overview = cold.teacher_overview().await.unwrap();
        let owner = overview
            .students
            .iter()
            .find(|student| student.username == "native-owner")
            .unwrap();
        assert_eq!(owner.total_attempts, 1);
        assert_eq!(json!(owner.last_activity_at), json!(quantized));
        assert!(cold
            .attempt_for_user("other", &saved.id)
            .await
            .unwrap()
            .is_none());
        assert!(
            json!(&saved) == returned,
            "SQL encoding never quantizes the native return value"
        );
        assert!(state(&pool).await == before_reads);
        unchanged_local(&cold, &bytes).await;
        unchanged_local(&store, &bytes).await;
    })
    .await;
    f.cleanup().await;
    outcome
        .expect("attempt SQL timestamp acceptance failed; owned schema and file were cleaned up");
}

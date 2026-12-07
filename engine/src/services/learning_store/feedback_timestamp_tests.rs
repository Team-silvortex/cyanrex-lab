//! Real SQL feedback-time compatibility only; attempt clocks and selected-row guards stay separate.
use crate::{
    models::learning::{LabTeacherFeedback, SaveTeacherFeedbackRequest},
    services::learning_store::{LearningFeedbackError, LearningStore},
    sqlx_compat::{self as sqlx, PgPool, PgPoolOptions, Row},
    timestamp::UtcTimestamp,
};
use chrono::{DateTime, Utc};
use std::{path::PathBuf, sync::atomic::Ordering, time::SystemTime};
use uuid::Uuid;

const ID: &str = "00000000-0000-4000-8000-000000000011";
const OTHER: &str = "00000000-0000-4000-8000-000000000012";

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
        let schema = format!("feedback_timestamps_{}", Uuid::new_v4().simple());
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
        let root = std::env::temp_dir().join(format!("cyanrex-{schema}"));
        std::fs::create_dir(&root).unwrap();
        // A valid, stale snapshot is bait, not an alternate source after an SQL read/write error.
        let bytes = format!(r#"[{{"id":"{ID}","username":"owner","lab_id":"01-first-program","template_id":null,"source":"synthetic local bait","source_sha256":"bait","run_success":false,"stage":"compile","attach_expected":false,"attach_verified":false,"completed":false,"feedback":[],"teacher_feedback":null,"created_at":"2000-01-01T00:00:00Z"}}]"#).into_bytes();
        std::fs::write(root.join("attempts.json"), &bytes).unwrap();
        let mut store = Self::cold_at(&root, &pool);
        assert!(
            store.active_pool().is_some(),
            "CYANREX_DB_FALLBACK must be enabled"
        );
        store.ensure_schema().await.unwrap();
        for (id, owner) in [(ID, "owner"), (OTHER, "other")] {
            // Retain a genuine old-codec seed after the attempt's own compatible time cutover.
            let created: DateTime<Utc> = "2026-01-01T00:00:00.123456Z".parse().unwrap();
            sqlx::query("INSERT INTO learning_attempts
                (id,username,lab_id,source,source_sha256,run_success,stage,attach_expected,attach_verified,completed,feedback,created_at)
                VALUES ($1,$2,'01-first-program','synthetic SQL source','hash',false,'compile',false,false,false,'accepted',$3)")
                .bind(id).bind(owner).bind(created).execute(&pool).await.unwrap();
        }
        // Avoid an accidental environment-derived connection in every cold store.
        store.db_pool = Some(pool.clone());
        Self {
            admin,
            pool,
            schema,
            root,
            bytes,
            store,
        }
    }

    fn cold_at(root: &std::path::Path, pool: &PgPool) -> LearningStore {
        let mut store = LearningStore::with_local_data_path(root.join("attempts.json"));
        store.db_pool = Some(pool.clone());
        store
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

fn feedback_time(feedback: &LabTeacherFeedback) -> UtcTimestamp {
    // JSON keeps this old-implementation baseline executable before changing the public field type.
    serde_json::to_value(feedback).unwrap()["updated_at"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap()
}

fn quantized(value: UtcTimestamp) -> UtcTimestamp {
    let nanos = (i128::from(value.unix_seconds()) - 946_684_800) * 1_000_000_000
        + i128::from(value.subsec_nanoseconds());
    // This is signed PG-relative truncation toward zero, NOT floor Unix microseconds.
    let micros = nanos / 1_000;
    UtcTimestamp::from_unix_parts(
        (micros.div_euclid(1_000_000) + 946_684_800)
            .try_into()
            .unwrap(),
        (micros.rem_euclid(1_000_000) * 1_000).try_into().unwrap(),
    )
    .unwrap()
}

async fn digest(pool: &PgPool) -> String {
    // Stored source/comment/time values never leave PostgreSQL in diagnostic output.
    sqlx::query(
        "SELECT md5(COALESCE(string_agg(row::text,'' ORDER BY row::text),'')) AS digest
        FROM (SELECT to_jsonb(t) AS row FROM learning_attempts t) s",
    )
    .fetch_one(pool)
    .await
    .unwrap()
    .get("digest")
}

async fn untouched_local(store: &LearningStore, bytes: &[u8]) {
    assert!(!store.db_disabled.load(Ordering::Relaxed));
    assert!(store.active_pool().is_some());
    assert!(!store.memory_loaded.initialized());
    assert!(store.in_memory.read().await.is_empty());
    assert!(std::fs::read(&store.data_path).unwrap() == bytes);
}

async fn read_feedback(store: &LearningStore, expected: UtcTimestamp) {
    let one = store.attempt_for_user("owner", ID).await.unwrap().unwrap();
    assert_eq!(
        serde_json::to_value(one.created_at).unwrap(),
        serde_json::json!("2026-01-01T00:00:00.123456Z")
    );
    for attempt in std::iter::once(one)
        .chain(store.attempts_for_user("owner").await.unwrap())
        .chain(store.recent_attempts_for_user("owner", 1).await.unwrap())
    {
        assert_eq!(attempt.id, ID);
        assert_eq!(attempt.source, "synthetic SQL source");
        let feedback = attempt.teacher_feedback.unwrap();
        assert_eq!(feedback.reviewer, "teacher");
        assert_eq!(feedback.comment, "stored comment");
        assert_eq!(feedback.revision, u32::MAX);
        assert_eq!(feedback_time(&feedback), expected);
    }
    assert_eq!(
        store.progress_for_user("owner").await.unwrap()[0].attempts,
        1
    );
    let overview = store.teacher_overview().await.unwrap();
    assert_eq!(overview.active_students, 2);
    assert!(overview
        .students
        .iter()
        .all(|student| student.total_attempts == 1));
    assert!(store.attempt_for_user("other", ID).await.unwrap().is_none());
    assert_eq!(store.attempts_for_user("other").await.unwrap()[0].id, OTHER);
}

async fn update_legacy(pool: &PgPool, time: DateTime<Utc>) {
    sqlx::query(
        "UPDATE learning_attempts SET teacher_feedback_reviewer='teacher',
        teacher_feedback_comment='stored comment',teacher_feedback_revision=4294967295,
        teacher_feedback_updated_at=$1 WHERE id=$2",
    )
    .bind(time)
    .bind(ID)
    .execute(pool)
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_feedback_legacy_timestamps_keep_typed_sql_precision_and_owner_reads() {
    let f = Fixture::new().await;
    let (pool, root, bytes) = (f.pool.clone(), f.root.clone(), f.bytes.clone());
    let outcome = tokio::spawn(async move {
        for (legacy, expected) in [
            ("2026-12-03T12:34:56.123456+05:45", "2026-12-03T06:49:56.123456Z"),
            ("1999-12-31T23:59:59.999999Z", "1999-12-31T23:59:59.999999Z"),
            ("2000-01-01T00:00:00.000001Z", "2000-01-01T00:00:00.000001Z"),
            ("-4712-01-01T00:00:00.123456Z", "-4712-01-01T00:00:00.123456Z"),
            ("+262142-12-31T23:59:59.999999Z", "+262142-12-31T23:59:59.999999Z"),
            ("2016-12-31T23:59:60.500Z", "2017-01-01T00:00:00.500Z"),
        ] {
            // Historical rows are produced by the actual old typed SQL codec, not fake clock data.
            update_legacy(&pool, legacy.parse().unwrap()).await;
            let before = digest(&pool).await;
            let cold = Fixture::cold_at(&root, &pool);
            read_feedback(&cold, expected.parse().unwrap()).await;
            assert!(digest(&pool).await == before, "cold reads cannot rewrite old SQL values");
            untouched_local(&cold, &bytes).await;
        }
        let cold = Fixture::cold_at(&root, &pool);
        for garbage in ["NULL", "'infinity'", "'-infinity'", "'262143-01-01 00:00:00+00'"] {
            sqlx::query(&format!("UPDATE learning_attempts SET teacher_feedback_revision=0,
                teacher_feedback_reviewer=NULL,teacher_feedback_comment=NULL,teacher_feedback_updated_at={garbage} WHERE id=$1"))
                .bind(ID).execute(&pool).await.unwrap();
            let before = digest(&pool).await;
            assert!(cold.attempt_for_user("owner", ID).await.unwrap().unwrap().teacher_feedback.is_none());
            assert!(cold.attempts_for_user("owner").await.unwrap()[0].teacher_feedback.is_none());
            assert!(cold.recent_attempts_for_user("owner", 1).await.unwrap()[0].teacher_feedback.is_none());
            assert_eq!(cold.progress_for_user("owner").await.unwrap()[0].attempts, 1);
            assert_eq!(cold.teacher_overview().await.unwrap().active_students, 2);
            assert!(digest(&pool).await == before, "revision zero must not decode or repair stale feedback");
            untouched_local(&cold, &bytes).await;
        }
    }).await;
    f.cleanup().await;
    outcome
        .expect("feedback SQL timestamp acceptance failed; owned schema and file were cleaned up");
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_feedback_sql_save_keeps_cas_native_return_and_cold_microseconds() {
    let f = Fixture::new().await;
    let (pool, store, root, bytes) = (
        f.pool.clone(),
        f.store.clone(),
        f.root.clone(),
        f.bytes.clone(),
    );
    let outcome = tokio::spawn(async move {
        let mut request = SaveTeacherFeedbackRequest {
            username: "owner".into(),
            attempt_id: ID.into(),
            comment: "  stored comment  ".into(),
            expected_revision: 0,
        };
        let before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
        let (first, second) = tokio::join!(
            store.save_teacher_feedback("teacher", &request),
            store.save_teacher_feedback("teacher", &request)
        );
        let after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
        let saved = match (first, second) {
            (Ok(saved), Err(LearningFeedbackError::Conflict))
            | (Err(LearningFeedbackError::Conflict), Ok(saved)) => saved,
            _ => panic!("exactly one SQL CAS must succeed"),
        };
        let sampled = feedback_time(&saved);
        assert!(
            before <= sampled && sampled <= after,
            "save samples the actual native wall clock"
        );
        assert_eq!(saved.revision, 1);
        assert_eq!(saved.comment, "stored comment");
        let sql_time: UtcTimestamp = sqlx::query(
            "SELECT teacher_feedback_updated_at AS time FROM learning_attempts WHERE id=$1",
        )
        .bind(ID)
        .fetch_one(&pool)
        .await
        .unwrap()
        .get("time");
        assert_eq!(sql_time, quantized(sampled));
        let cold = Fixture::cold_at(&root, &pool);
        let loaded = cold
            .attempt_for_user("owner", ID)
            .await
            .unwrap()
            .unwrap()
            .teacher_feedback
            .unwrap();
        assert_eq!(feedback_time(&loaded), quantized(sampled));
        // No claim that a supported native clock must have nonzero sub-microsecond digits.
        assert_eq!(
            serde_json::to_value(&saved).unwrap()["updated_at"],
            sampled.to_utc_string()
        );
        let unchanged = digest(&pool).await;
        assert!(matches!(
            store.save_teacher_feedback("teacher", &request).await,
            Err(LearningFeedbackError::Conflict)
        ));
        request.username = "other".into();
        assert!(matches!(
            store.save_teacher_feedback("teacher", &request).await,
            Err(LearningFeedbackError::NotFound)
        ));
        assert!(
            digest(&pool).await == unchanged,
            "rejected CAS or owner mismatch cannot write"
        );
        request.username = "owner".into();
        request.expected_revision = 1;
        request.comment = "revised comment".into();
        let revised = store
            .save_teacher_feedback("teacher", &request)
            .await
            .unwrap();
        assert_eq!(revised.revision, 2);
        let loaded = Fixture::cold_at(&root, &pool)
            .attempt_for_user("owner", ID)
            .await
            .unwrap()
            .unwrap();
        let feedback = loaded.teacher_feedback.unwrap();
        assert_eq!(feedback.reviewer, "teacher");
        assert_eq!(feedback.comment, "revised comment");
        assert_eq!(feedback.revision, 2);
        assert_eq!(feedback_time(&feedback), quantized(feedback_time(&revised)));
        assert_eq!(
            serde_json::to_value(loaded.created_at).unwrap(),
            serde_json::json!("2026-01-01T00:00:00.123456Z")
        );
        untouched_local(&store, &bytes).await;
        untouched_local(&cold, &bytes).await;
        pool.close().await;
        assert!(store.attempt_for_user("owner", ID).await.is_err());
        assert!(store.attempts_for_user("owner").await.is_err());
        assert!(store.recent_attempts_for_user("owner", 1).await.is_err());
        assert!(store.progress_for_user("owner").await.is_err());
        assert!(store.teacher_overview().await.is_err());
        request.expected_revision = 2;
        assert!(matches!(
            store.save_teacher_feedback("teacher", &request).await,
            Err(LearningFeedbackError::Storage(_))
        ));
        untouched_local(&store, &bytes).await;
    })
    .await;
    f.cleanup().await;
    outcome.expect("feedback SQL save acceptance failed; owned schema and file were cleaned up");
}

#[tokio::test]
#[ignore = "requires explicit disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_feedback_owned_sql_codec_matches_old_negative_epoch_quantization() {
    let f = Fixture::new().await;
    let (pool, root, bytes) = (f.pool.clone(), f.root.clone(), f.bytes.clone());
    let outcome = tokio::spawn(async move {
        for (input, expected) in [
            ("1999-12-31T23:59:59.999999999Z", "2000-01-01T00:00:00Z"),
            (
                "1999-12-31T23:59:59.999998999Z",
                "1999-12-31T23:59:59.999999Z",
            ),
            ("2000-01-01T00:00:00.000000999Z", "2000-01-01T00:00:00Z"),
            (
                "2000-01-01T00:00:00.000001999Z",
                "2000-01-01T00:00:00.000001Z",
            ),
            (
                "-4712-01-01T00:00:00.123456789Z",
                "-4712-01-01T00:00:00.123457Z",
            ),
            (
                "+262142-12-31T23:59:59.999999999Z",
                "+262142-12-31T23:59:59.999999Z",
            ),
            (
                "2016-12-31T23:59:60.123456789Z",
                "2017-01-01T00:00:00.123456Z",
            ),
        ] {
            let old: DateTime<Utc> = input.parse().unwrap();
            let owned: UtcTimestamp = input.parse().unwrap();
            let expected: UtcTimestamp = expected.parse().unwrap();
            assert_eq!(quantized(owned), expected);
            update_legacy(&pool, old).await;
            let legacy_digest = digest(&pool).await;
            let cold = Fixture::cold_at(&root, &pool);
            read_feedback(&cold, expected).await;
            let comparison: bool = sqlx::query("SELECT $1::timestamptz = $2::timestamptz AS equal")
                .bind(old)
                .bind(owned)
                .fetch_one(&pool)
                .await
                .unwrap()
                .get("equal");
            assert!(
                comparison,
                "owned feedback bind must match the old typed SQL codec"
            );
            sqlx::query("UPDATE learning_attempts SET teacher_feedback_updated_at=$1 WHERE id=$2")
                .bind(owned)
                .bind(ID)
                .execute(&pool)
                .await
                .unwrap();
            assert!(
                digest(&pool).await == legacy_digest,
                "owned bind cannot change historical SQL quantization"
            );
            read_feedback(&Fixture::cold_at(&root, &pool), expected).await;
            untouched_local(&cold, &bytes).await;
        }
    })
    .await;
    f.cleanup().await;
    outcome.expect("feedback SQL codec acceptance failed; owned schema and file were cleaned up");
}

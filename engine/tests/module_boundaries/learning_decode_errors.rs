//! Opt-in real Learning SQL/HTTP decoding, with local Auth and a non-kernel runner.
//! Only a fresh schema in the explicitly disposable test database is modified.
use super::support::*;
use cyanrex_engine::{
    build_router,
    services::learning_store::{LearningRunOutcome, LearningStore},
};
use http_body_util::BodyExt;
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use tower::ServiceExt;

#[derive(Clone, Copy)]
enum Corruption {
    Attempt,
    Feedback,
}

impl Corruption {
    fn baseline(self) -> &'static str {
        match self {
            Self::Attempt => "created_at='2000-01-01 00:00:00+00', teacher_feedback_revision=0,
                teacher_feedback_reviewer=NULL, teacher_feedback_comment=NULL, teacher_feedback_updated_at=NULL",
            Self::Feedback => "created_at='2000-01-01 00:00:00+00', teacher_feedback_revision=1,
                teacher_feedback_reviewer='network-teacher', teacher_feedback_comment='synthetic private feedback',
                teacher_feedback_updated_at='2000-01-01 00:00:00+00'",
        }
    }

    fn updates(self) -> &'static [&'static str] {
        match self {
            Self::Attempt => &[
                "created_at='infinity'",
                "created_at='-infinity'",
                "created_at='262143-01-01 00:00:00+00'",
            ],
            Self::Feedback => &[
                "teacher_feedback_updated_at='infinity'",
                "teacher_feedback_updated_at='-infinity'",
                "teacher_feedback_updated_at='262143-01-01 00:00:00+00'",
                "teacher_feedback_updated_at=NULL",
                "teacher_feedback_reviewer=NULL",
                "teacher_feedback_comment=NULL",
                "teacher_feedback_revision=-1",
                "teacher_feedback_revision=4294967296",
            ],
        }
    }
}

fn outcome() -> LearningRunOutcome<'static> {
    LearningRunOutcome {
        lab_id: "01-first-program",
        template_id: Some("xdp-pass"),
        source: SOURCE,
        run_success: false,
        stage: "compile",
        attach_expected: false,
        attach_verified: false,
    }
}

async fn response(
    f: &Fixture,
    uri: &str,
    cookie: Option<&str>,
) -> (StatusCode, Option<String>, Value) {
    let mut request = Request::builder()
        .method("GET")
        .uri(uri)
        .header(header::ORIGIN, ORIGIN);
    if let Some(cookie) = cookie {
        request = request.header(header::COOKIE, cookie);
    }
    let response = f
        .app
        .clone()
        .oneshot(request.body(Body::empty()).unwrap())
        .await
        .unwrap();
    let status = response.status();
    let cache = response
        .headers()
        .get(header::CACHE_CONTROL)
        .map(|value| value.to_str().unwrap().to_string());
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        cache,
        serde_json::from_slice(&bytes).expect("learning response must remain JSON"),
    )
}

async fn digest(pool: &PgPool, schema: &str) -> String {
    query(&format!(
        "SELECT md5(COALESCE(string_agg(value, '' ORDER BY value), '')) AS digest
        FROM (SELECT to_jsonb(t)::text AS value FROM {schema}.learning_attempts t) rows"
    ))
    .fetch_one(pool)
    .await
    .unwrap()
    .get("digest")
}

async fn update(pool: &PgPool, schema: &str, id: &str, assignment: &str) {
    // Both the schema identifier and SET fragments are owned synthetic fixture constants.
    query(&format!(
        "UPDATE {schema}.learning_attempts SET {assignment} WHERE id=$1"
    ))
    .bind(id)
    .execute(pool)
    .await
    .unwrap();
}

fn routes(id: &str) -> Vec<(String, bool, &'static str)> {
    vec![
        (
            "/learning/attempts".into(),
            false,
            "failed to load learning records",
        ),
        (
            format!("/learning/attempt?attempt_id={id}"),
            false,
            "failed to load attempt",
        ),
        (
            "/learning/labs".into(),
            false,
            "failed to load learning records",
        ),
        (
            "/learning/teacher/overview".into(),
            true,
            "failed to load learning records",
        ),
        (
            "/learning/teacher/attempts?username=network-student".into(),
            true,
            "failed to load learning records",
        ),
    ]
}

async fn recovered(
    f: &Fixture,
    student: &str,
    teacher: &str,
    id: &str,
    good: &str,
    kind: Corruption,
) {
    for (uri, staff, _) in routes(id) {
        let (status, cache, body) =
            response(f, &uri, Some(if staff { teacher } else { student })).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(cache.as_deref(), Some("no-store"));
        if uri == "/learning/attempts" || uri.starts_with("/learning/teacher/attempts?") {
            let rows = if staff {
                body["attempts"].as_array().unwrap()
            } else {
                body.as_array().unwrap()
            };
            assert_eq!(
                rows.len(),
                2,
                "selected SQL rows cannot be partial, empty or local decoys"
            );
            assert!(rows.iter().any(|row| row["id"] == id));
            assert!(rows.iter().any(|row| row["id"] == good));
        } else if uri.starts_with("/learning/attempt?") {
            assert_eq!(body["id"], id);
            assert_eq!(body["created_at"], "2000-01-01T00:00:00Z");
            match kind {
                Corruption::Attempt => assert!(
                    body["teacher_feedback"].is_null(),
                    "valid revision zero remains no feedback"
                ),
                Corruption::Feedback => {
                    assert_eq!(body["teacher_feedback"]["revision"], 1);
                    assert_eq!(
                        body["teacher_feedback"]["comment"],
                        "synthetic private feedback"
                    );
                }
            }
        } else if uri == "/learning/labs" {
            assert_eq!(body[0]["attempts"], 2);
        } else {
            assert_eq!(body["active_students"], 2);
            let student = body["students"]
                .as_array()
                .unwrap()
                .iter()
                .find(|value| value["username"] == "network-student")
                .unwrap();
            assert_eq!(student["total_attempts"], 2);
        }
    }
}

async fn regression(kind: Corruption) {
    let _guard = ENV_LOCK.lock().await;
    // Keep the default fixture's hard rejection of DATABASE_URL: build local Auth first.
    let mut f = Fixture::new();
    let student = f.cookie("network-student").await;
    let other = f.cookie("network-other").await;
    let teacher = f.cookie("network-teacher").await;
    let url = std::env::var("CYANREX_TEST_DATABASE_URL")
        .expect("explicit disposable PostgreSQL required");
    let admin = PgPoolOptions::new().connect(&url).await.unwrap();
    let schema = format!("learning_decode_{}", uuid::Uuid::new_v4().simple());
    query(&format!("CREATE SCHEMA {schema}"))
        .execute(&admin)
        .await
        .unwrap();
    let mut isolated = reqwest::Url::parse(&url).unwrap();
    isolated
        .query_pairs_mut()
        .append_pair("options", &format!("-csearch_path={schema}"));
    f.set_env("DATABASE_URL", isolated.as_str());
    f.set_env("CYANREX_DB_FALLBACK", "true");
    let pool = admin.clone();
    let owned_schema = schema.clone();
    let result = tokio::spawn(async move {
        let schema = owned_schema;
        let store = LearningStore::default();
        let selected = store
            .record_run("network-student", outcome())
            .await
            .unwrap();
        let good = store
            .record_run("network-student", outcome())
            .await
            .unwrap();
        let unrelated = store.record_run("network-other", outcome()).await.unwrap();
        // A valid, distinguishable local decoy must never replace selected SQL failure/results.
        let local_path = f.root.join("learning/default/attempts.json");
        let local = LearningStore::with_local_data_path(local_path.clone());
        let decoy = local
            .record_run("network-student", outcome())
            .await
            .unwrap();
        assert!(decoy.id != selected.id && decoy.id != good.id);
        let local_bytes = std::fs::read(&local_path).unwrap();
        f.app = Router::new();
        Arc::get_mut(&mut f.state).unwrap().learning_store = store;
        f.app = build_router(f.state.clone());
        update(&pool, &schema, &selected.id, kind.baseline()).await;
        recovered(&f, &student, &teacher, &selected.id, &good.id, kind).await;
        for assignment in kind.updates() {
            update(&pool, &schema, &selected.id, assignment).await;
            let before = digest(&pool, &schema).await;
            for (uri, staff, message) in routes(&selected.id) {
                assert_eq!(response(&f, &uri, None).await.0, StatusCode::UNAUTHORIZED);
                if staff {
                    assert_eq!(
                        response(&f, &uri, Some(&student)).await.0,
                        StatusCode::FORBIDDEN
                    );
                }
                let (status, cache, body) =
                    response(&f, &uri, Some(if staff { &teacher } else { &student })).await;
                assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
                assert_eq!(cache.as_deref(), Some("no-store"));
                assert!(
                    body == json!({"ok":false,"message":message}),
                    "fixed learning error must not expose private SQL or row data"
                );
                let public = body.to_string();
                for private in [
                    SOURCE,
                    "synthetic private feedback",
                    "network-student",
                    schema.as_str(),
                    local_path.to_str().unwrap(),
                    assignment,
                    decoy.id.as_str(),
                ] {
                    assert!(
                        !public.contains(private),
                        "private storage information escaped a fixed error"
                    );
                }
            }
            let foreign = format!("/learning/attempt?attempt_id={}", unrelated.id);
            assert_eq!(
                response(&f, &foreign, Some(&student)).await.0,
                StatusCode::NOT_FOUND
            );
            let (status, _, other_rows) = response(&f, "/learning/attempts", Some(&other)).await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(other_rows.as_array().unwrap().len(), 1);
            assert_eq!(other_rows[0]["id"], unrelated.id);
            let (status, _, teacher_other) = response(
                &f,
                "/learning/teacher/attempts?username=network-other",
                Some(&teacher),
            )
            .await;
            assert_eq!(status, StatusCode::OK);
            assert_eq!(teacher_other["attempts"][0]["id"], unrelated.id);
            assert_eq!(
                before,
                digest(&pool, &schema).await,
                "failed and unrelated reads must not write SQL"
            );
            assert!(
                local_bytes == std::fs::read(&local_path).unwrap(),
                "SQL failure must not write a local snapshot"
            );
            assert!(
                f.calls.lock().unwrap().is_empty(),
                "read failures cannot execute a lab"
            );
            update(&pool, &schema, &selected.id, kind.baseline()).await;
            let repaired = digest(&pool, &schema).await;
            recovered(&f, &student, &teacher, &selected.id, &good.id, kind).await;
            assert_eq!(
                repaired,
                digest(&pool, &schema).await,
                "recovery reads must not write SQL"
            );
            assert!(local_bytes == std::fs::read(&local_path).unwrap());
        }
        assert!(f.calls.lock().unwrap().is_empty());
    })
    .await;
    // Join a possible decoder panic before dropping only this owned schema; Fixture Drop restores env.
    query(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&admin)
        .await
        .unwrap();
    admin.close().await;
    result.expect("learning HTTP SQL regression failed; owned schema was cleaned up");
}

#[tokio::test]
#[ignore = "requires CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL"]
async fn postgres_learning_http_bad_attempt_times_fail_closed_and_recover_same_store() {
    regression(Corruption::Attempt).await;
}

#[tokio::test]
#[ignore = "requires CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL"]
async fn postgres_learning_http_bad_feedback_fail_closed_and_recover_same_store() {
    regression(Corruption::Feedback).await;
}

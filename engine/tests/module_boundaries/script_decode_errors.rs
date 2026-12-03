//! SQL timestamp decode failures must not panic, expose rows, or select local decoys.
use super::support::*;
use cyanrex_engine::{
    build_router, models::script::UserScript, services::script_store::ScriptStore,
    timestamp::UtcTimestamp,
};
use http_body_util::BodyExt;
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::PgPoolOptions;
use tower::ServiceExt;

async fn list_response(fixture: &Fixture, cookie: &str) -> (StatusCode, Option<String>, Value) {
    let request = Request::builder()
        .method("GET")
        .uri("/scripts")
        .header(header::COOKIE, cookie)
        .header(header::ORIGIN, ORIGIN)
        .body(Body::empty())
        .unwrap();
    let response = fixture.app.clone().oneshot(request).await.unwrap();
    let status = response.status();
    let cache_control = response
        .headers()
        .get(header::CACHE_CONTROL)
        .map(|value| value.to_str().unwrap().to_string());
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        cache_control,
        serde_json::from_slice(&bytes).unwrap(),
    )
}

#[tokio::test]
#[ignore = "requires CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL"]
async fn postgres_script_invalid_sql_times_fail_closed_without_panic_fallback_or_latched_disable() {
    let _guard = ENV_LOCK.lock().await;
    let mut fixture = Fixture::new();
    // AuthService remains the fixture's original local service, created without DATABASE_URL.
    let alice = fixture.cookie("decode-alice").await;
    let bob = fixture.cookie("decode-bob").await;
    let url = std::env::var("CYANREX_TEST_DATABASE_URL")
        .expect("explicit disposable test database URL required");
    let admin = PgPoolOptions::new().connect(&url).await.unwrap();
    let schema = format!("script_decode_{}", uuid::Uuid::new_v4().simple());
    query(&format!("CREATE SCHEMA {schema}"))
        .execute(&admin)
        .await
        .unwrap();
    let mut isolated = reqwest::Url::parse(&url).unwrap();
    isolated
        .query_pairs_mut()
        .append_pair("options", &format!("-csearch_path={schema}"));
    fixture.set_env("DATABASE_URL", isolated.as_str());
    fixture.set_env("CYANREX_DB_FALLBACK", "true");
    let pool = admin.clone();
    let owned_schema = schema.clone();
    let outcome = tokio::spawn(async move {
        let schema = owned_schema;
        let local_dir = fixture.root.join("scripts");
        std::fs::create_dir(&local_dir).unwrap();
        let path = local_dir.join("decode-alice.json");
        let time = UtcTimestamp::parse_wire("2000-01-01T00:00:00Z").unwrap();
        let decoy = UserScript {
            id: "local-decoy-must-not-escape".into(),
            username: "decode-alice".into(),
            title: "synthetic local decoy".into(),
            script: "synthetic local decoy source".into(),
            created_at: time,
            updated_at: time,
        };
        let original_bytes = serde_json::to_vec(&vec![decoy]).unwrap();
        std::fs::write(&path, &original_bytes).unwrap();
        let store = ScriptStore::default();
        let good = store
            .save_for_user("decode-alice", "SQL good", SOURCE)
            .await
            .unwrap();
        let other = store
            .save_for_user("decode-bob", "SQL private", SOURCE)
            .await
            .unwrap();
        query(&format!(
            "INSERT INTO {schema}.user_scripts
             (id, username, title, script, created_at, updated_at)
             VALUES ('sql-bad-time', 'decode-alice', 'SQL bad time', $1,
                     '2000-01-01 00:00:00+00', '2000-01-01 00:00:00+00')"
        ))
        .bind(SOURCE)
        .execute(&pool)
        .await
        .unwrap();
        // Drop the old router's outer-state clones before mutating the unique AppState Arc.
        // Only ScriptStore is replaced; authenticated identities and CSRF policy are retained.
        fixture.app = Router::new();
        Arc::get_mut(&mut fixture.state).unwrap().script_store = store.clone();
        fixture.app = build_router(fixture.state.clone());
        assert_eq!(
            fixture
                .request("GET", "/scripts", None, ORIGIN, Value::Null)
                .await
                .0,
            StatusCode::UNAUTHORIZED
        );
        assert_eq!(
            fixture
                .request(
                    "POST",
                    "/scripts/delete",
                    Some(&alice),
                    "https://untrusted.example",
                    json!({"id":good.id})
                )
                .await
                .0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            fixture
                .get("/scripts", &alice)
                .await
                .as_array()
                .unwrap()
                .len(),
            2
        );
        for field in ["created_at", "updated_at"] {
            for invalid in ["infinity", "-infinity", "294276-12-31 23:59:59+00"] {
                query(&format!(
                    "UPDATE {schema}.user_scripts SET {field} = $1::text::timestamptz
                     WHERE id = 'sql-bad-time'"
                ))
                .bind(invalid)
                .execute(&pool)
                .await
                .unwrap();
                let error = match store.list_for_user("decode-alice").await {
                    Err(error) => error,
                    Ok(_) => panic!(
                        "invalid SQL time must not become an empty, partial or local success"
                    ),
                };
                assert_eq!(error.to_string(), "script storage unavailable");
                assert_eq!(format!("{error:?}"), "ScriptListError");
                assert!(std::error::Error::source(&error).is_none());
                let (status, cache_control, body) = list_response(&fixture, &alice).await;
                assert_eq!(status, StatusCode::SERVICE_UNAVAILABLE);
                assert_eq!(cache_control.as_deref(), Some("no-store"));
                assert_eq!(body, json!({"error":"script storage unavailable"}));
                let public = body.to_string();
                for private in [
                    invalid,
                    field,
                    schema.as_str(),
                    path.to_str().unwrap(),
                    "decode-alice",
                    "SQL good",
                    "SQL bad time",
                    SOURCE,
                    "local-decoy-must-not-escape",
                    "SELECT",
                    "user_scripts",
                ] {
                    assert!(
                        !public.contains(private),
                        "fixed failure cannot disclose private storage details"
                    );
                }
                let other_rows = fixture.get("/scripts", &bob).await;
                assert_eq!(other_rows.as_array().unwrap().len(), 1);
                assert_eq!(other_rows[0]["id"], other.id);
                let direct_other = store.list_for_user("decode-bob").await.unwrap();
                assert_eq!(direct_other.len(), 1);
                assert_eq!(direct_other[0].id, other.id);
                assert_eq!(std::fs::read(&path).unwrap(), original_bytes);
                query(&format!(
                    "UPDATE {schema}.user_scripts
                     SET created_at = '2000-01-01 00:00:00+00',
                         updated_at = '2000-01-01 00:00:00+00'
                     WHERE id = 'sql-bad-time'"
                ))
                .execute(&pool)
                .await
                .unwrap();
                let direct_recovered = store.list_for_user("decode-alice").await.unwrap();
                assert_eq!(direct_recovered.len(), 2);
                assert!(direct_recovered.iter().any(|row| row.id == good.id));
                let direct_repaired = direct_recovered
                    .iter()
                    .find(|row| row.id == "sql-bad-time")
                    .unwrap();
                assert_eq!(direct_repaired.created_at, time);
                assert_eq!(direct_repaired.updated_at, time);
                assert!(!direct_recovered
                    .iter()
                    .any(|row| row.id == "local-decoy-must-not-escape"));
                let recovered = fixture.get("/scripts", &alice).await;
                let rows = recovered.as_array().unwrap();
                assert_eq!(
                    rows.len(),
                    2,
                    "a decode error must not latch DB disable or publish partial results"
                );
                assert!(rows.iter().any(|row| row["id"] == good.id));
                let repaired = rows.iter().find(|row| row["id"] == "sql-bad-time").unwrap();
                assert_eq!(repaired["created_at"], "2000-01-01T00:00:00Z");
                assert_eq!(repaired["updated_at"], "2000-01-01T00:00:00Z");
                assert!(!rows
                    .iter()
                    .any(|row| row["id"] == "local-decoy-must-not-escape"));
                assert_eq!(std::fs::read(&path).unwrap(), original_bytes);
            }
        }
        let count: i64 = query(&format!(
            "SELECT count(*) AS count FROM {schema}.user_scripts"
        ))
        .fetch_one(&pool)
        .await
        .unwrap()
        .get("count");
        assert_eq!(count, 3);
    })
    .await;
    // The body is joined before owned-schema cleanup even if decoding/assertions panic.
    query(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&admin)
        .await
        .unwrap();
    admin.close().await;
    outcome.expect("script SQL decode regression failed; owned schema was cleaned up");
}

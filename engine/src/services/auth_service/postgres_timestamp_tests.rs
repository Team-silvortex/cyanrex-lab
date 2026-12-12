//! Live authentication time compatibility on private, disposable PostgreSQL schemas only.
use super::*;
use crate::timestamp_fixtures::{historical, native_json};
use crate::{
    models::auth::{LoginResponse, SessionResponse},
    timestamp::UtcTimestamp,
};
use axum::{
    body::Body,
    http::{header, Request, StatusCode},
    middleware,
    routing::get,
    Router,
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use std::{future::Future, time::Duration as StdDuration};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};
use tower::ServiceExt;

const ALICE: &str = "timestamp-alice";
const BOB: &str = "timestamp-bob";
const PASSWORD: &str = "synthetic-timestamp-password";
const FUTURE: &str = "2101-01-01T00:00:00.123456Z";
const TIMES: [(&str, &str, &str); 8] = [
    (
        "2100-12-03T12:34:56.123456789+05:45",
        "2100-12-03T06:49:56.123456789Z",
        "2100-12-03T06:49:56.123456Z",
    ),
    (
        "1999-12-31T23:59:59.999999999Z",
        "1999-12-31T23:59:59.999999999Z",
        "2000-01-01T00:00:00Z",
    ),
    (
        "1999-12-31T23:59:59.999998999Z",
        "1999-12-31T23:59:59.999998999Z",
        "1999-12-31T23:59:59.999999Z",
    ),
    (
        "2000-01-01T00:00:00.000000999Z",
        "2000-01-01T00:00:00.000000999Z",
        "2000-01-01T00:00:00Z",
    ),
    (
        "2099-12-31T23:59:60.500000999Z",
        "2099-12-31T23:59:60.500000999Z",
        "2100-01-01T00:00:00.500Z",
    ),
    (
        "1999-12-31T23:59:60.000000001Z",
        "1999-12-31T23:59:60.000000001Z",
        "2000-01-01T00:00:00Z",
    ),
    (
        "-4712-01-01T00:00:00.123456789Z",
        "-4712-01-01T00:00:00.123456789Z",
        "-4712-01-01T00:00:00.123457Z",
    ),
    (
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:59.999999999Z",
        "+262142-12-31T23:59:59.999999Z",
    ),
];

struct Fixture {
    auth: AuthService,
    pool: PgPool,
    alice: String,
    bob: String,
    otp: String,
}

impl Fixture {
    async fn seed(&self, token: &str, owner: &str, value: &str) {
        // Bind the original typed SQL bytes independently of the new codec.
        let legacy = historical(value);
        sqlx::query("INSERT INTO sessions(token,username,expires_at) VALUES($1,$2,$3)
            ON CONFLICT(token) DO UPDATE SET username=EXCLUDED.username, expires_at=EXCLUDED.expires_at")
            .bind(hash_session_token(token)).bind(owner).bind(legacy)
            .execute(&self.pool).await.unwrap();
    }

    fn cache(&self, token: &str, owner: &str) {
        self.auth.sessions.write().unwrap().insert(
            token.into(),
            SessionRecord {
                token: token.into(),
                username: owner.into(),
                expires_at: FUTURE.parse().unwrap(),
            },
        );
    }

    async fn bad_time(&self, value: &str) {
        sqlx::query("UPDATE sessions SET expires_at=$1::text::timestamptz WHERE token=$2")
            .bind(value)
            .bind(hash_session_token(&self.alice))
            .execute(&self.pool)
            .await
            .unwrap();
    }

    async fn digest(&self) -> String {
        // Neither stored credentials/tokens nor malformed values leave SQL as diagnostics.
        sqlx::query(
            "SELECT md5(COALESCE(string_agg(row::text,'' ORDER BY row::text),'')) AS digest
            FROM (SELECT to_jsonb(s) AS row FROM sessions s) t",
        )
        .fetch_one(&self.pool)
        .await
        .unwrap()
        .try_get("digest")
        .unwrap()
    }

    fn router(&self) -> Router {
        assert!(
            std::env::var_os("DATABASE_URL").is_none(),
            "never use application storage"
        );
        let mut state = (*crate::build_state()).clone();
        state.auth_service = self.auth.clone();
        let state = Arc::new(state);
        Router::new()
            .route("/auth/me", get(crate::routes::auth::me))
            .merge(
                Router::new()
                    .route("/events", get(crate::routes::events::list_events))
                    .layer(middleware::from_fn_with_state(
                        state.clone(),
                        crate::routes::auth::auth_guard,
                    )),
            )
            .with_state(state)
    }
}

async fn with_fixture<F, Fut>(check: F)
where
    F: FnOnce(Fixture) -> Fut + Send + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    assert!(
        std::env::var_os("DATABASE_URL").is_none(),
        "never use application storage"
    );
    let (admin, pool, schema) = super::postgres_tests::disposable_database().await;
    let mut auth = AuthService::new_with_default_teacher();
    auth.db_pool = Some(pool.clone());
    assert!(
        auth.active_pool().is_some(),
        "explicit disposable DB mode is required"
    );
    let registered = auth.register(ALICE, PASSWORD).await.unwrap();
    auth.register(BOB, PASSWORD).await.unwrap();
    let fixture = Fixture {
        otp: compute_current_totp_code(&registered.secret),
        auth,
        pool: pool.clone(),
        alice: Uuid::new_v4().to_string(),
        bob: Uuid::new_v4().to_string(),
    };
    fixture.seed(&fixture.alice, ALICE, FUTURE).await;
    fixture.seed(&fixture.bob, BOB, FUTURE).await;
    fixture.cache(&fixture.alice, ALICE);
    fixture.cache(&fixture.bob, BOB);
    // A failed assertion/panic still reaches private-schema cleanup before reporting RED.
    let outcome = tokio::spawn(async move {
        tokio::time::timeout(StdDuration::from_secs(30), check(fixture))
            .await
            .expect("fixture deadline");
    })
    .await;
    pool.close().await;
    sqlx::query(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&admin)
        .await
        .unwrap();
    admin.close().await;
    outcome.expect("live authentication timestamp assertion failed; private schema was cleaned");
}

fn session_json(owner: &str, expires_at: &str) -> Value {
    json!({"authenticated":true,"username":owner,"role":"student","expires_at":expires_at})
}

async fn http(app: &Router, path: &str, token: &str, expected_status: StatusCode) -> Value {
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri(path)
                .header(header::COOKIE, format!("cyanrex_session={token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), expected_status);
    assert!(
        !response.headers().contains_key(header::SET_COOKIE),
        "reads never mint a new cookie"
    );
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let body = serde_json::from_slice(&bytes);
    assert!(body.is_ok(), "only the fixed JSON contract is returned");
    body.unwrap()
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_live_auth_legacy_expiries_keep_wire_precision_owner_and_native_twelve_hours() {
    with_fixture(|f| async move {
        for (input, wire, stored) in TIMES {
            f.seed(&f.alice, ALICE, input).await;
            f.cache(&f.alice, "synthetic-cache-decoy");
            let value = SessionRecord { token: f.alice.clone(), username: ALICE.into(), expires_at: input.parse().unwrap() };
            assert!(json!(SessionResponse { authenticated:true, username:Some(ALICE.into()), role:Some(AuthRole::Student), expires_at:Some(value.expires_at) }) == session_json(ALICE, wire));
            assert!(json!(LoginResponse { ok:true, message:"login success".into(), username:Some(ALICE.into()), role:Some(AuthRole::Student), expires_at:Some(value.expires_at) })
                == json!({"ok":true,"message":"login success","username":ALICE,"role":"student","expires_at":wire}));
            let time: UtcTimestamp = sqlx::query("SELECT expires_at FROM sessions WHERE token=$1")
                .bind(hash_session_token(&f.alice)).fetch_one(&f.pool).await.unwrap().try_get("expires_at").unwrap();
            assert_eq!(time.to_utc_string(), stored);
            let before = f.digest().await;
            let selected = f.auth.validate_session(&f.alice).await;
            let stored_micros = i128::from(historical(input).0) + 946_684_800_000_000;
            let expired = stored_micros * 1_000 <= OffsetDateTime::now_utc().unix_timestamp_nanos();
            if expired {
                assert!(selected.is_none());
                assert!(!f.auth.sessions.read().unwrap().contains_key(&f.alice));
                let count: i64 = sqlx::query("SELECT count(*) AS n FROM sessions WHERE token=$1")
                    .bind(hash_session_token(&f.alice)).fetch_one(&f.pool).await.unwrap().try_get("n").unwrap();
                assert_eq!(count, 0, "only the selected expired token receives legacy cleanup");
            } else {
                let selected = selected.unwrap();
                assert!(selected.token == f.alice && selected.username == ALICE);
                assert!(json!(selected.expires_at) == json!(stored));
                assert!(f.digest().await == before, "valid reads do not rewrite old SQL time");
            }
            let bob = f.auth.validate_session(&f.bob).await.unwrap();
            assert!(bob.username == BOB && bob.token == f.bob);
            assert!(json!(bob.expires_at) == json!(FUTURE));
            assert!(f.auth.sessions.read().unwrap().contains_key(&f.bob));
            assert!(!f.auth.db_disabled.load(Ordering::Relaxed));
        }
        assert!(json!(SessionResponse { authenticated:false, username:None, role:None, expires_at:None })
            == json!({"authenticated":false,"username":null,"role":null,"expires_at":null}));
        // Bracket production issuance with independent native samples.
        let before = OffsetDateTime::now_utc() + time::Duration::hours(12);
        let login = f.auth.login(ALICE, PASSWORD, &f.otp).await.unwrap();
        let after = OffsetDateTime::now_utc() + time::Duration::hours(12);
        let issued = json!(login.expires_at);
        let native = OffsetDateTime::parse(issued.as_str().unwrap(), &Rfc3339).unwrap();
        assert_eq!(issued, native_json(native));
        assert!(before <= native && native <= after, "issuance remains exactly the native twelve-hour window");
        assert!(f.auth.sessions.read().unwrap().get(&login.token).is_some_and(|cached| json!(cached.expires_at) == issued));
        let row = sqlx::query("SELECT token,pg_catalog.timestamptz_send(expires_at) AS raw_expiry FROM sessions WHERE token=$1")
            .bind(hash_session_token(&login.token)).fetch_one(&f.pool).await.unwrap();
        assert!(row.try_get::<String,_>("token").unwrap() == hash_session_token(&login.token));
        let raw: Vec<u8> = row.try_get("raw_expiry").unwrap();
        let pg_micros = (native.unix_timestamp_nanos() - 946_684_800_000_000_000) / 1_000;
        assert_eq!(raw, i64::try_from(pg_micros).unwrap().to_be_bytes());
        let quantized = OffsetDateTime::from_unix_timestamp_nanos(
            (pg_micros + 946_684_800_000_000) * 1_000).unwrap();
        assert_eq!(quantized.nanosecond() % 1_000, 0);
        let mut cold = AuthService::new_with_default_teacher();
        cold.db_pool = Some(f.pool.clone());
        assert!(cold.sessions.read().unwrap().is_empty());
        let session = cold.validate_session(&login.token).await.unwrap();
        assert!(session.username == ALICE && session.token == login.token);
        assert!(json!(session.expires_at) == native_json(quantized));
    }).await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_live_auth_bad_expiries_fail_closed_without_cache_fallback_and_recover() {
    with_fixture(|f| async move {
        let app = f.router();
        for invalid in [
            "infinity",
            "-infinity",
            "262143-01-01 00:00:00+00",
            "294276-12-31 23:59:59+00",
        ] {
            f.cache(&f.alice, ALICE);
            f.bad_time(invalid).await;
            let before = f.digest().await;
            let (auth, token) = (f.auth.clone(), f.alice.clone());
            let observed = tokio::spawn(async move { auth.validate_session(&token).await }).await;
            assert!(
                observed.is_ok(),
                "invalid stored expiry must deny authentication, never panic"
            );
            assert!(observed.unwrap().is_none());
            assert!(
                !f.auth.sessions.read().unwrap().contains_key(&f.alice),
                "forget this cached token before returning denial"
            );
            assert!(f.auth.sessions.read().unwrap().contains_key(&f.bob));
            assert!(!f.auth.db_disabled.load(Ordering::Relaxed));
            assert!(f.auth.active_pool().is_some());
            assert!(
                http(&app, "/auth/me", &f.alice, StatusCode::OK).await
                    == json!({"authenticated":false,"username":null,"role":null,"expires_at":null})
            );
            assert!(
                http(&app, "/events", &f.alice, StatusCode::UNAUTHORIZED).await
                    == json!({"ok":false,"message":"invalid or expired auth session"})
            );
            assert!(
                http(&app, "/auth/me", &f.bob, StatusCode::OK).await == session_json(BOB, FUTURE)
            );
            assert!(http(&app, "/events", &f.bob, StatusCode::OK).await == json!([]));
            assert!(
                f.digest().await == before,
                "malformed expiry is not silently deleted or repaired"
            );
            f.seed(&f.alice, ALICE, FUTURE).await;
            let repaired = f.digest().await;
            let selected = f.auth.validate_session(&f.alice).await.unwrap();
            assert!(selected.username == ALICE && selected.token == f.alice);
            assert!(json!(selected.expires_at) == json!(FUTURE));
            assert!(
                http(&app, "/auth/me", &f.alice, StatusCode::OK).await
                    == session_json(ALICE, FUTURE)
            );
            assert!(http(&app, "/events", &f.alice, StatusCode::OK).await == json!([]));
            assert!(f.digest().await == repaired);
            assert!(!f.auth.db_disabled.load(Ordering::Relaxed));
        }
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_live_auth_bad_expiry_eviction_survives_later_query_failure() {
    with_fixture(|f| async move {
        f.bad_time("infinity").await;
        let (auth, token) = (f.auth.clone(), f.alice.clone());
        let observed = tokio::spawn(async move { auth.validate_session(&token).await }).await;
        assert!(
            observed.is_ok(),
            "bad decode cannot panic before token eviction"
        );
        assert!(observed.unwrap().is_none());
        assert!(!f.auth.sessions.read().unwrap().contains_key(&f.alice));
        assert!(!f.auth.db_disabled.load(Ordering::Relaxed));
        // This separate fixture deliberately enters the unchanged query-error fallback policy.
        f.pool.close().await;
        assert!(
            f.auth.validate_session(&f.alice).await.is_none(),
            "a later storage failure cannot resurrect the forgotten token"
        );
        assert!(f.auth.db_disabled.load(Ordering::Relaxed));
        let bob = f.auth.validate_session(&f.bob).await.unwrap();
        assert!(
            bob.username == BOB && bob.token == f.bob,
            "unrelated legacy cached fallback is unchanged"
        );
    })
    .await;
}

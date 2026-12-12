//! Frozen legacy Session rows and an independent database clock for issuance.
use super::*;
use ::time::{format_description::well_known::Rfc3339, OffsetDateTime};
use cyanrex_engine::{
    services::auth_service::durable_source::{DurableAccountRef, DurableSession},
    timestamp::UtcTimestamp,
};
use serde_json::json;
use std::{future::Future, time::Duration};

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

async fn checked<F, Fut>(check: F)
where
    F: FnOnce(Fixture) -> Fut + Send + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    assert!(
        std::env::var_os("DATABASE_URL").is_none(),
        "never use application storage"
    );
    let f = Fixture::ready().await;
    let (admin, pool, schema) = (f.admin.clone(), f.pool.clone(), f.schema.clone());
    // Report assertion failures only after cleaning this generated namespace, including panics.
    let outcome = tokio::spawn(async move {
        tokio::time::timeout(Duration::from_secs(30), check(f))
            .await
            .expect("fixture deadline");
    })
    .await;
    pool.close().await;
    query(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&admin)
        .await
        .unwrap();
    admin.close().await;
    outcome.expect("Session timestamp compatibility failed; private schema was cleaned");
}

async fn snapshot(f: &Fixture) -> Vec<String> {
    let mut hashes = Vec::new();
    for table in ["users", "sessions", "collaboration_auth_source_schema"] {
        // Credentials, digests and bad stored time text remain in SQL, not assertion output.
        hashes.push(
            query(&format!(
                "SELECT md5(COALESCE(string_agg(row::text,'' ORDER BY row::text),'')) AS state
            FROM (SELECT to_jsonb(t) AS row FROM {table} t) s"
            ))
            .fetch_one(&f.pool)
            .await
            .unwrap()
            .get("state"),
        );
    }
    hashes
}

async fn seed(f: &Fixture, token: &str, account: &DurableAccountRef, stored: &str) {
    // The last column in TIMES freezes SQLx 0.8.6's Chrono results, including signed
    // truncation around 2000 and leap folding. Let PostgreSQL seed them independently.
    let literal = match stored {
        "-4712-01-01T00:00:00.123457Z" => "4713-01-01 00:00:00.123457+00 BC",
        other => other.trim_start_matches('+'),
    };
    query(
        "INSERT INTO sessions(token,username,account_id,expires_at) VALUES($1,$2,$3,$4::text::timestamptz)
        ON CONFLICT(token) DO UPDATE SET expires_at=EXCLUDED.expires_at",
    )
    .bind(token_hash(token))
    .bind(account.username.as_str())
    .bind(account.account_id.as_uuid())
    .bind(literal)
    .execute(&f.pool)
    .await
    .unwrap();
}

async fn database_bound(pool: &PgPool) -> i64 {
    query("SELECT (extract(epoch FROM clock_timestamp() + INTERVAL '12 hours') * 1000000)::bigint AS bound")
        .fetch_one(pool)
        .await
        .unwrap()
        .get("bound")
}

async fn bob(f: &Fixture) -> (String, DurableSession) {
    let created = f
        .source
        .register(&"timestamp-bob".parse().unwrap(), PASSWORD)
        .await
        .unwrap();
    let token = Uuid::new_v4().to_string();
    seed(f, &token, &created.account, FUTURE).await;
    (
        token,
        DurableSession {
            account: created.account,
            expires_at: FUTURE.parse().unwrap(),
        },
    )
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_boundary_owned_times_keep_legacy_precision_and_database_issuance_clock() {
    checked(|f| async move {
        let (created, supplied) = f.seed_account_session().await;
        let (bob_token, bob_session) = bob(&f).await;
        let cold_pool = scoped_pool(&f.schema, "owned_session_time_cold").await;
        let cold = DurableAuthSource::new(cold_pool.clone(), authority());
        for (input, wire, stored) in TIMES {
            seed(&f, &supplied.token, &created.account, stored).await;
            let mut raw = supplied.session.clone();
            raw.expires_at = input.parse().unwrap();
            assert!(
                json!(raw.expires_at) == json!(wire),
                "the carrier retains raw leap/nanos and canonical UTC projection"
            );
            let row = query("SELECT expires_at, expires_at = $2::timestamptz AS same FROM sessions WHERE token=$1")
                .bind(token_hash(&supplied.token))
                .bind(raw.expires_at)
                .fetch_one(&f.pool)
                .await
                .unwrap();
            assert!(row.get::<bool,_>("same"), "binary write changed from the frozen SQL fixture");
            let sql_time: UtcTimestamp = row.get("expires_at");
            assert_eq!(sql_time.to_utc_string(), stored);
            assert_eq!(sql_time.subsec_nanoseconds() % 1_000, 0);
            let before = snapshot(&f).await;
            let expired: bool = query(
                "SELECT expires_at <= clock_timestamp() AS expired FROM sessions WHERE token=$1",
            )
            .bind(token_hash(&supplied.token))
            .fetch_one(&f.pool)
            .await
            .unwrap()
            .get("expired");
            let mut expected = supplied.session.clone();
            expected.expires_at = stored.parse().unwrap();
            let expected = if expired { None } else { Some(expected) };
            assert!(f.source.validate_session(&supplied.token).await.unwrap() == expected);
            assert!(cold.validate_session(&supplied.token).await.unwrap() == expected);
            assert!(
                f.source.validate_session(&bob_token).await.unwrap() == Some(bob_session.clone())
            );
            assert!(cold.validate_session(&bob_token).await.unwrap() == Some(bob_session.clone()));
            assert_eq!(
                f.source.validate_session(&Uuid::new_v4().to_string()).await,
                Ok(None)
            );
            assert!(
                snapshot(&f).await == before,
                "valid and expired reads never delete, repair or consume OTP"
            );
        }
        // The seed/read matrix above is not issuance. Exercise real login using its unchanged
        // native TOTP producer, while independently bracketing expiry with fresh DATABASE time.
        let before = database_bound(&f.pool).await;
        let login = f
            .source
            .login(&username(), PASSWORD, &otp(&created.bootstrap.secret))
            .await
            .unwrap();
        let after = database_bound(&f.pool).await;
        let encoded = json!(login.session.expires_at);
        let expiry = OffsetDateTime::parse(encoded.as_str().unwrap(), &Rfc3339).unwrap();
        assert_eq!(expiry.nanosecond() % 1_000, 0);
        let expiry = i64::try_from(expiry.unix_timestamp_nanos() / 1_000).unwrap();
        assert!(
            before <= expiry && expiry <= after,
            "issuance remains database time plus exactly twelve hours"
        );
        assert!(login.session.account == created.account);
        let row = query("SELECT token, (extract(epoch FROM expires_at) * 1000000)::bigint AS expires_at FROM sessions WHERE token=$1")
            .bind(token_hash(&login.token))
            .fetch_one(&f.pool)
            .await
            .unwrap();
        assert!(row.get::<String, _>("token") == token_hash(&login.token));
        assert!(row.get::<i64, _>("expires_at") == expiry);
        let before = snapshot(&f).await;
        assert!(
            f.source.validate_session(&login.token).await.unwrap() == Some(login.session.clone())
        );
        assert!(cold.validate_session(&login.token).await.unwrap() == Some(login.session));
        assert!(snapshot(&f).await == before);
        cold_pool.close().await;
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_session_boundary_owned_bad_times_are_readonly_and_repairable() {
    checked(|f| async move {
        let (created, login) = f.seed_account_session().await;
        let (bob_token, bob_session) = bob(&f).await;
        let cold_pool = scoped_pool(&f.schema, "owned_session_bad_time_cold").await;
        let cold = DurableAuthSource::new(cold_pool.clone(), authority());
        for invalid in [
            "infinity",
            "-infinity",
            "262143-01-01 00:00:00+00",
            "294276-12-31 23:59:59+00",
        ] {
            query("UPDATE sessions SET expires_at=$1::text::timestamptz WHERE token=$2")
                .bind(invalid)
                .bind(token_hash(&login.token))
                .execute(&f.pool)
                .await
                .unwrap();
            let before = snapshot(&f).await;
            for source in [f.source.clone(), cold.clone()] {
                let token = login.token.clone();
                let result =
                    tokio::spawn(async move { source.validate_session(&token).await }).await;
                assert!(
                    result.is_ok(),
                    "unrepresentable selected expiry must not panic"
                );
                assert_eq!(result.unwrap(), Err(DurableAuthError::InvalidRecord));
            }
            assert!(
                f.source.validate_session(&bob_token).await.unwrap() == Some(bob_session.clone())
            );
            assert!(cold.validate_session(&bob_token).await.unwrap() == Some(bob_session.clone()));
            assert_eq!(
                f.source.validate_session(&Uuid::new_v4().to_string()).await,
                Ok(None)
            );
            assert!(
                snapshot(&f).await == before,
                "bad expiry is corruption, not absent/expired state or cleanup permission"
            );
            seed(&f, &login.token, &created.account, FUTURE).await;
            let mut expected = login.session.clone();
            expected.expires_at = FUTURE.parse().unwrap();
            let repaired = snapshot(&f).await;
            assert!(
                f.source.validate_session(&login.token).await.unwrap() == Some(expected.clone())
            );
            assert!(cold.validate_session(&login.token).await.unwrap() == Some(expected));
            assert!(
                snapshot(&f).await == repaired,
                "the same sources and pools recover without reinitialization or fallback"
            );
        }
        cold_pool.close().await;
    })
    .await;
}

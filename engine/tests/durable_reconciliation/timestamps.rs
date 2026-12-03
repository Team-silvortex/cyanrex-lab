use super::*;
use cyanrex_engine::timestamp::UtcTimestamp;

#[tokio::test]
#[ignore = "requires explicit disposable PostgreSQL"]
async fn postgres_reconcile_invalid_session_times_return_an_error_without_panicking_or_writing() {
    for expiry in ["infinity", "-infinity", "262143-01-01 00:00:00+00"] {
        let f = CheckFixture::new().await;
        f.owner_login().await;
        query("UPDATE sessions SET expires_at=$1::text::timestamptz")
            .bind(expiry)
            .execute(&f.db.pool)
            .await
            .unwrap();
        let before = f.digest().await;
        let source = f.db.source.clone();
        let result = tokio::spawn(async move { source.reconcile_authority(scope()).await }).await;
        // Observe transaction release and clean even when the old decoder unwinds.
        f.db.drain().await;
        let after = f.digest().await;
        f.cleanup().await;
        assert_eq!(before, after, "read-only reconciliation changed {expiry}");
        let error = result
            .expect("invalid Session time must not panic")
            .unwrap_err();
        assert_eq!(error, ReconciliationError::InvalidSource, "{expiry}");
    }
}

#[tokio::test]
#[ignore = "requires explicit disposable PostgreSQL"]
async fn postgres_reconcile_finite_session_time_boundaries_preserve_expiry_counts() {
    let f = CheckFixture::new().await;
    f.owner_login().await;
    let mut outcomes = Vec::new();
    for (expiry, expired) in [
        ("4713-01-01 00:00:00+00 BC", 1),
        ("262142-12-31 23:59:59.999999+00", 0),
    ] {
        query("UPDATE sessions SET expires_at=$1::text::timestamptz")
            .bind(expiry)
            .execute(&f.db.pool)
            .await
            .unwrap();
        let before = f.digest().await;
        let source = f.db.source.clone();
        let pool = f.db.pool.clone();
        let secret = f.owner.registration.bootstrap.secret.clone();
        let outcome = tokio::spawn(async move {
            // Only actual DB clock queries; no clock replacement, short expiry or timed lock race.
            let lower: UtcTimestamp = query("SELECT clock_timestamp() AS at")
                .fetch_one(&pool)
                .await
                .unwrap()
                .get("at");
            let report = source.reconcile_authority(scope()).await.unwrap();
            let upper: UtcTimestamp = query("SELECT clock_timestamp() AS at")
                .fetch_one(&pool)
                .await
                .unwrap()
                .get("at");
            let observed_at: UtcTimestamp = report.observed_at;
            assert!(
                lower <= observed_at && observed_at <= upper,
                "report records the real database observation window"
            );
            assert_eq!(
                observed_at.subsec_nanoseconds() % 1000,
                0,
                "database clock retains SQL microseconds"
            );
            let fixed: i64 =
                query("SELECT count(*)::bigint AS n FROM sessions WHERE expires_at <= $1")
                    .bind(observed_at)
                    .fetch_one(&pool)
                    .await
                    .unwrap()
                    .get("n");
            assert_eq!(
                fixed, report.expired_sessions as i64,
                "returned observation value is bound directly as the SQL cutoff"
            );
            // SQL comparison/owned-bind positive control, not independent proof of the private
            // source::read implementation. Its actual <= query/bind chain has a source guard.
            let cutoff = query(
                "SELECT $1::timestamptz <= $1 AS equal,
                $1::timestamptz - interval '1 microsecond' <= $1 AS before,
                $1::timestamptz + interval '1 microsecond' <= $1 AS after",
            )
            .bind(observed_at)
            .fetch_one(&pool)
            .await
            .unwrap();
            assert!(cutoff.get::<bool, _>("equal") && cutoff.get::<bool, _>("before"));
            assert!(!cutoff.get::<bool, _>("after"));
            let json = serde_json::to_value(&report).unwrap();
            assert_eq!(json["observed_at"], observed_at.to_utc_string());
            assert_eq!(json.as_object().unwrap().len(), 15);
            let encoded = json.to_string();
            for forbidden in [
                PASSWORD,
                secret.as_str(),
                "username",
                "password_hash",
                "totp_secret",
                "token",
            ] {
                assert!(
                    !encoded.contains(forbidden),
                    "aggregate report must remain secret-free"
                );
            }
            report
        })
        .await;
        f.db.drain().await;
        let after = f.digest().await;
        outcomes.push((expiry, expired, before, after, outcome));
    }
    f.cleanup().await;
    for (expiry, expired, before, after, outcome) in outcomes {
        let report =
            outcome.expect("reconciliation cutoff acceptance failed; owned schema was cleaned up");
        assert_eq!(report.sessions, 1);
        assert_eq!(report.expired_sessions, expired, "{expiry}");
        assert_eq!(before, after);
    }
}

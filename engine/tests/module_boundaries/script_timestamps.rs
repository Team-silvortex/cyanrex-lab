//! Real ScriptStore SQL timestamp compatibility, not authentication or live-data migration.
use super::support::*;
use chrono::{DateTime, Utc};
use cyanrex_engine::{
    models::script::UserScript, services::script_store::ScriptStore, timestamp::UtcTimestamp,
};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use std::future::Future;

async fn with_postgres<F, Fut>(test: F)
where
    F: FnOnce(PgPool, String, PathBuf) -> Fut + Send + 'static,
    Fut: Future<Output = ()> + Send + 'static,
{
    let _guard = ENV_LOCK.lock().await;
    let mut fixture = Fixture::new();
    let url = std::env::var("CYANREX_TEST_DATABASE_URL")
        .expect("explicit disposable test database URL required");
    let admin = PgPoolOptions::new().connect(&url).await.unwrap();
    let schema = format!("script_timestamps_{}", uuid::Uuid::new_v4().simple());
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
    let outcome = tokio::spawn(test(admin.clone(), schema.clone(), fixture.root.clone())).await;
    // Join before cleanup, including assertion panics, and drop only this fresh schema.
    query(&format!("DROP SCHEMA {schema} CASCADE"))
        .execute(&admin)
        .await
        .unwrap();
    admin.close().await;
    outcome.expect("script timestamp acceptance failed; owned schema was cleaned up");
}

fn owned_times(script: &UserScript) -> (UtcTimestamp, UtcTimestamp) {
    // A structural source guard cannot prove that these public fields actually migrated.
    (script.created_at, script.updated_at)
}

fn quantized_for_postgres(value: UtcTimestamp) -> UtcTimestamp {
    let nanos = (i128::from(value.unix_seconds()) - 946_684_800) * 1_000_000_000
        + i128::from(value.subsec_nanoseconds());
    // Legacy SQL precision is signed, PG-epoch-relative truncation, not Unix floor micros.
    let micros = nanos / 1_000;
    UtcTimestamp::from_unix_parts(
        (micros.div_euclid(1_000_000) + 946_684_800)
            .try_into()
            .unwrap(),
        (micros.rem_euclid(1_000_000) * 1_000).try_into().unwrap(),
    )
    .unwrap()
}

#[tokio::test]
#[ignore = "requires CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL"]
async fn postgres_script_owned_timestamps_read_legacy_rows_and_keep_cold_owner_boundaries() {
    with_postgres(|pool, schema, root| async move {
        assert!(ScriptStore::default()
            .list_for_user("timestamp-alice")
            .await
            .unwrap()
            .is_empty());
        let vectors = [
            (
                "offset",
                "2026-12-03 12:34:56.123456+05:45",
                "2026-12-03T06:49:56.123456Z",
            ),
            (
                "before-pg-epoch",
                "1999-12-31 23:59:59.999999+00",
                "1999-12-31T23:59:59.999999Z",
            ),
            ("pg-epoch", "2000-01-01 00:00:00+00", "2000-01-01T00:00:00Z"),
            (
                "after-pg-epoch",
                "2000-01-01 00:00:00.000001+00",
                "2000-01-01T00:00:00.000001Z",
            ),
            (
                "earliest-sql-date",
                "4713-01-01 00:00:00+00 BC",
                "-4712-01-01T00:00:00Z",
            ),
            (
                "last-legacy-year",
                "262142-12-31 23:59:59.999999+00",
                "+262142-12-31T23:59:59.999999Z",
            ),
        ];
        for (id, input, _) in vectors {
            query(&format!(
                "INSERT INTO {schema}.user_scripts
                 (id, username, title, script, created_at, updated_at)
                 VALUES ($1, 'timestamp-alice', $1, $2, $3::text::timestamptz,
                         $3::text::timestamptz)"
            ))
            .bind(id)
            .bind(SOURCE)
            .bind(input)
            .execute(&pool)
            .await
            .unwrap();
        }
        // Produce a historical row using the old binary codec: independent leap claims have
        // always folded into the next SQL minute rather than round-tripping as raw leap values.
        let legacy_leap: DateTime<Utc> = "2016-12-31T23:59:60.500Z".parse().unwrap();
        query(&format!(
            "INSERT INTO {schema}.user_scripts
             (id, username, title, script, created_at, updated_at)
             VALUES ('legacy-leap', 'timestamp-alice', 'leap', $1, $2, $2)"
        ))
        .bind(SOURCE)
        .bind(legacy_leap)
        .execute(&pool)
        .await
        .unwrap();
        let bob = ScriptStore::default()
            .save_for_user("timestamp-bob", "private", "synthetic private source")
            .await
            .unwrap();
        let cold = ScriptStore::default();
        let records = cold.list_for_user("timestamp-alice").await.unwrap();
        assert_eq!(records.len(), vectors.len() + 1);
        for (id, _, expected) in vectors {
            let script = records.iter().find(|script| script.id == id).unwrap();
            let (created, updated) = owned_times(script);
            assert_eq!(created.to_utc_string(), expected, "{id}");
            assert_eq!(updated.to_utc_string(), expected, "{id}");
            assert_eq!(
                serde_json::to_value(script).unwrap()["created_at"],
                expected
            );
            assert_eq!(script.username, "timestamp-alice");
        }
        let leap = records
            .iter()
            .find(|script| script.id == "legacy-leap")
            .unwrap();
        let (created, updated) = owned_times(leap);
        assert_eq!(created.to_utc_string(), "2017-01-01T00:00:00.500Z");
        assert_eq!(updated, created);
        assert!(!created.is_leap_second());
        assert_eq!(cold.list_for_user("timestamp-bob").await.unwrap().len(), 1);
        assert_eq!(
            cold.list_for_user("timestamp-bob").await.unwrap()[0].id,
            bob.id
        );
        cold.delete_for_user("timestamp-bob", "offset")
            .await
            .unwrap();
        assert_eq!(
            ScriptStore::default()
                .list_for_user("timestamp-alice")
                .await
                .unwrap()
                .len(),
            7
        );
        let count: i64 = query(&format!(
            "SELECT count(*) AS count FROM {schema}.user_scripts"
        ))
        .fetch_one(&pool)
        .await
        .unwrap()
        .get("count");
        assert_eq!(count, 8);
        assert!(
            !root.join("scripts").exists(),
            "SQL reads cannot silently use local files"
        );
    })
    .await;
}

#[tokio::test]
#[ignore = "requires CYANREX_TEST_DATABASE_URL pointing to disposable PostgreSQL"]
async fn postgres_script_save_keeps_returned_nanos_and_cold_reload_sql_quantization() {
    with_postgres(|pool, schema, root| async move {
        let saved = ScriptStore::default()
            .save_for_user("timestamp-alice", " precision ", SOURCE)
            .await
            .unwrap();
        let (created, updated) = owned_times(&saved);
        assert_eq!(created, updated);
        assert_eq!(saved.title, "precision");
        assert_eq!(
            serde_json::to_value(&saved).unwrap()["created_at"],
            created.to_utc_string()
        );
        // Do not require a submicrosecond sample: a supported host clock may be coarse.
        // Conversely, never round the API return merely to make it equal the stored value.
        let reloaded = ScriptStore::default()
            .list_for_user("timestamp-alice")
            .await
            .unwrap();
        assert_eq!(reloaded.len(), 1);
        assert_eq!(reloaded[0].id, saved.id);
        assert_eq!(
            owned_times(&reloaded[0]),
            (
                quantized_for_postgres(created),
                quantized_for_postgres(updated)
            )
        );
        let row = query(&format!(
            "SELECT created_at, updated_at FROM {schema}.user_scripts WHERE id = $1"
        ))
        .bind(&saved.id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            row.get::<UtcTimestamp, _>("created_at"),
            quantized_for_postgres(created)
        );
        assert_eq!(
            row.get::<UtcTimestamp, _>("updated_at"),
            quantized_for_postgres(updated)
        );
        assert!(
            !root.join("scripts").exists(),
            "a SQL save must not create local fallback files"
        );
    })
    .await;
}

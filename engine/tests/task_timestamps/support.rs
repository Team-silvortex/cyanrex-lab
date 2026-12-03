//! Shared test-only literals and SQL observations for the three independent Task consumers.
use cyanrex_engine::{models::collaboration::TaskSnapshot, timestamp::UtcTimestamp};
use serde_json::{json, Value};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};

pub fn pairs() -> [([&'static str; 2], [&'static str; 2], [&'static str; 2]); 4] {
    [
        (
            ["1970-1-1T1:0:1.123400+01:00", "1970-01-01T00:00:01.123400Z"],
            [
                "2000-01-01T00:00:00.000000001Z",
                "2000-01-01T01:00:00.000000001+01:00",
            ],
            [
                "1970-01-01T00:00:01.123400Z",
                "2000-01-01T00:00:00.000000001Z",
            ],
        ),
        (
            ["2016-12-31T23:59:60.250000000Z", "2016-12-31t23:59:60.250z"],
            ["2017-01-01T00:00:00.250Z", "2017-01-01T01:00:00.250+01:00"],
            ["2016-12-31T23:59:60.250Z", "2017-01-01T00:00:00.250Z"],
        ),
        (
            [
                "+262142-12-31T23:59:59.999999999Z",
                "+262142-12-31T23:59:59.999999999Z",
            ],
            ["-262143-01-01T00:00:00Z", "-262143-01-01T00:00:00Z"],
            [
                "+262142-12-31T23:59:59.999999999Z",
                "-262143-01-01T00:00:00Z",
            ],
        ),
        (
            [
                " \u{2003}2026-1-2T3:4:5.123456789999 UTC ",
                "2026-01-02T03:04:05.123456789Z",
            ],
            ["2016-12-31T23:59:60.250Z", "2016-12-31t23:59:60.250000000z"],
            ["2026-01-02T03:04:05.123456789Z", "2016-12-31T23:59:60.250Z"],
        ),
    ]
}

pub fn assert_times(task: &TaskSnapshot, expected: [&str; 2]) {
    // Actual public fields, not a source-text assertion or a detached adapter value.
    let values: [UtcTimestamp; 2] = [task.created_at, task.updated_at];
    for (value, expected) in values.into_iter().zip(expected) {
        assert_eq!(value.to_utc_string(), expected);
        if expected.contains(":60.250") {
            assert_eq!(value.subsec_nanoseconds(), 1_250_000_000);
        }
        if expected.ends_with(".000000001Z") {
            assert_eq!(value.subsec_nanoseconds(), 1);
        }
    }
}

pub fn time_json(task: &TaskSnapshot, created: &str, updated: &str) -> String {
    let mut value = serde_json::to_value(task).unwrap();
    value["created_at"] = json!(created);
    value["updated_at"] = json!(updated);
    format!(" \n{}\n ", serde_json::to_string(&value).unwrap())
}

pub fn leap_json(task: &TaskSnapshot) -> String {
    time_json(task, "2016-12-31T23:59:60.250Z", "2016-12-31T23:59:60.250Z")
}

pub fn corrupt_json(task: &TaskSnapshot, field: &str, invalid: Value) -> String {
    assert!(["created_at", "updated_at"].contains(&field));
    let mut value: Value = serde_json::from_str(&leap_json(task)).unwrap();
    value[field] = invalid;
    serde_json::to_string(&value).unwrap()
}

pub fn bad_values() -> Vec<Value> {
    vec![
        Value::Null,
        json!(0),
        json!([]),
        json!("infinity"),
        json!("+262143-01-01T00:00:00Z"),
        json!("2026-02-30T00:00:00Z"),
        json!("2017-01-01T00:00:00.250Z"),
        json!("2016-12-31T23:59:60.251Z"),
    ]
}

pub async fn replace_snapshot(pool: &PgPool, table: &str, task: &TaskSnapshot, raw: &str) {
    assert!(["collaboration_tasks", "collaboration_task_outbox"].contains(&table));
    assert_eq!(
        query(&format!(
            "UPDATE {table} SET snapshot = $1 WHERE task_id = $2 AND revision = $3"
        ))
        .bind(raw)
        .bind(task.reference.task_id.as_uuid())
        .bind(u64::from(task.revision) as i64)
        .execute(pool)
        .await
        .unwrap()
        .rows_affected(),
        1
    );
}

pub async fn rows(pool: &PgPool) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    for table in [
        "collaboration_task_schema",
        "collaboration_tasks",
        "collaboration_task_outbox",
    ] {
        rows.push(
            query(&format!(
                "SELECT row_to_json(entry)::text AS raw FROM {table} AS entry ORDER BY raw"
            ))
            .fetch_all(pool)
            .await
            .unwrap()
            .into_iter()
            .map(|row| row.get("raw"))
            .collect(),
        );
    }
    rows
}

pub async fn cold_pool(schema: String) -> PgPool {
    PgPoolOptions::new()
        .max_connections(2)
        .after_connect(move |connection, _| {
            let schema = schema.clone();
            Box::pin(async move {
                query("SELECT set_config('search_path', $1, false)")
                    .bind(schema)
                    .execute(connection)
                    .await?;
                Ok(())
            })
        })
        .connect(
            &std::env::var("CYANREX_TEST_DATABASE_URL")
                .expect("explicit disposable database required"),
        )
        .await
        .unwrap()
}

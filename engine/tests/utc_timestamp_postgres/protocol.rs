use super::*;
use sqlx_core::{executor::Executor, query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions, PgValueFormat};

async fn pool() -> PgPool {
    let url = std::env::var("CYANREX_TEST_DATABASE_URL")
        .expect("explicit disposable PostgreSQL database required");
    PgPoolOptions::new()
        .max_connections(1)
        .connect(&url)
        .await
        .unwrap()
}

async fn check_builtin_type_pins() {
    // Fresh connection: do not let an earlier name-resolution cache conceal the regression.
    // The temporary domain and its array disappear when this test-owned pool closes.
    let pool = pool().await;
    query("CREATE DOMAIN pg_temp.timestamptz AS pg_catalog.int8")
        .execute(&pool)
        .await
        .unwrap();
    query("SET search_path = pg_temp, pg_catalog")
        .execute(&pool)
        .await
        .unwrap();
    let shadow = query("SELECT 'timestamptz'::pg_catalog.regtype::pg_catalog.oid AS oid")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_ne!(
        shadow.get::<Oid, _>("oid"),
        Oid(1184),
        "the shadow must actually be selected by name"
    );
    let value = UtcTimestamp::parse_wire("2026-12-03T01:02:03.123456Z").unwrap();
    let row = query(
        "SELECT pg_catalog.pg_typeof($1)::pg_catalog.oid AS scalar_type,
        pg_catalog.pg_typeof($2)::pg_catalog.oid AS array_type, $1 AS value, $2 AS values",
    )
    .bind(value)
    .bind(vec![Some(value), None])
    .fetch_one(&pool)
    .await
    .unwrap();
    assert_eq!(row.get::<Oid, _>("scalar_type"), Oid(1184));
    assert_eq!(row.get::<Oid, _>("array_type"), Oid(1185));
    assert_eq!(row.try_get::<UtcTimestamp, _>("value").unwrap(), value);
    assert_eq!(
        row.try_get::<Vec<Option<UtcTimestamp>>, _>("values")
            .unwrap(),
        vec![Some(value), None]
    );
    pool.close().await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_owned_timestamp_binary_roundtrips_finite_boundaries_and_nullable_arrays() {
    check_builtin_type_pins().await;
    let pool = pool().await;
    for (text, expected, server_literal) in [
        (
            "-4712-01-01T00:00:00Z",
            "-4712-01-01T00:00:00Z",
            "4713-01-01 00:00:00+00 BC",
        ),
        (
            "0000-01-01T00:00:00Z",
            "0000-01-01T00:00:00Z",
            "0001-01-01 00:00:00+00 BC",
        ),
        (
            "1999-12-31T23:59:59.999999999Z",
            "2000-01-01T00:00:00Z",
            "2000-01-01 00:00:00+00",
        ),
        (
            "2016-12-31T23:59:60.500Z",
            "2017-01-01T00:00:00.500Z",
            "2017-01-01 00:00:00.5+00",
        ),
        (
            "+10000-01-01T00:00:00Z",
            "+10000-01-01T00:00:00Z",
            "10000-01-01 00:00:00+00",
        ),
        (
            "+262142-12-31T23:59:59.999999999Z",
            "+262142-12-31T23:59:59.999999Z",
            "262142-12-31 23:59:59.999999+00",
        ),
    ] {
        let value = UtcTimestamp::parse_wire(text).unwrap();
        // A second parameter enters via PostgreSQL's own text parser and binary sender.
        // EXTRACT uses exact numeric microseconds even beyond f64's precision.
        let row = query(
            "SELECT $1::timestamptz AS owned,
                    pg_catalog.timestamptz_send($2::text::timestamptz) AS bytes,
                    (EXTRACT(EPOCH FROM $2::text::timestamptz)*1000000)::bigint AS epoch_us",
        )
        .bind(value)
        .bind(server_literal)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(
            row.try_get_raw("owned").unwrap().format(),
            PgValueFormat::Binary
        );
        let observed: UtcTimestamp = row.try_get("owned").unwrap();
        assert_eq!(encoded(value), row.get::<Vec<u8>, _>("bytes"), "{text}");
        let epoch_us = row.get::<i64, _>("epoch_us");
        assert_eq!(observed.to_string(), expected);
        assert_eq!(
            (observed.unix_seconds(), observed.subsec_nanoseconds()),
            (
                epoch_us.div_euclid(1_000_000),
                epoch_us.rem_euclid(1_000_000) as u32 * 1_000
            )
        );
    }
    let value = UtcTimestamp::parse_wire("2026-12-03T01:02:03.123456Z").unwrap();
    let row = query("SELECT $1::timestamptz[] AS values, $2::timestamptz AS absent")
        .bind(vec![Some(value), None])
        .bind(None::<UtcTimestamp>)
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        row.try_get::<Vec<Option<UtcTimestamp>>, _>("values")
            .unwrap(),
        vec![Some(value), None]
    );
    assert_eq!(
        row.try_get::<Option<UtcTimestamp>, _>("absent").unwrap(),
        None
    );
    assert!(row.try_get::<UtcTimestamp, _>("absent").is_err());
    let wrong = query("SELECT 'synthetic-not-a-time'::text AS value")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(wrong.try_get::<UtcTimestamp, _>("value").is_err());
    pool.close().await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_owned_timestamp_rejects_invalid_binary_values_without_panicking_or_mutation() {
    let pool = pool().await;
    for literal in [
        "infinity",
        "-infinity",
        "262143-01-01 00:00:00+00",
        "294276-12-31 23:59:59+00",
    ] {
        let row = query("SELECT $1::text::timestamptz AS value")
            .bind(literal)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            row.try_get_raw("value").unwrap().format(),
            PgValueFormat::Binary
        );
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            row.try_get::<UtcTimestamp, _>("value")
        }));
        let error = result
            .expect("invalid stored time must not panic")
            .unwrap_err();
        assert_eq!(
            error.to_string(),
            "error occurred while decoding column \"value\": invalid PostgreSQL UTC timestamp"
        );
        assert!(
            row.try_get::<Option<UtcTimestamp>, _>("value").is_err(),
            "corruption is not NULL"
        );
    }
    let row = query("SELECT '4713-01-01 00:00:00+00 BC'::timestamptz AS value")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(
        row.try_get::<UtcTimestamp, _>("value").unwrap().to_string(),
        "-4712-01-01T00:00:00Z"
    );
    // Only constant SELECTs are used; this fixture creates no schema or persistent rows.
    pool.close().await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_owned_timestamp_text_protocol_keeps_existing_normal_iso_output_contract() {
    let pool = pool().await;
    let row = (&pool)
        .fetch_one("SELECT '2026-12-03 01:02:03.123456+00'::timestamptz AS value")
        .await
        .unwrap();
    assert_eq!(
        row.try_get_raw("value").unwrap().format(),
        PgValueFormat::Text
    );
    let value: UtcTimestamp = row.try_get("value").unwrap();
    assert_eq!(value.to_string(), "2026-12-03T01:02:03.123456Z");
    assert_eq!(
        (value.unix_seconds(), value.subsec_nanoseconds()),
        (1_796_259_723, 123_456_000)
    );
    for statement in [
        "SELECT 'infinity'::timestamptz AS value",
        "SELECT '-infinity'::timestamptz AS value",
        "SELECT '262143-01-01 00:00:00+00'::timestamptz AS value",
        "SELECT '4713-01-01 00:00:00+00 BC'::timestamptz AS value",
        "SELECT '10000-01-01 00:00:00+00'::timestamptz AS value",
    ] {
        let row = (&pool).fetch_one(statement).await.unwrap();
        assert_eq!(
            row.try_get_raw("value").unwrap().format(),
            PgValueFormat::Text
        );
        assert!(row.try_get::<UtcTimestamp, _>("value").is_err());
        assert!(
            row.try_get::<Option<UtcTimestamp>, _>("value").is_err(),
            "old text limitation is retained"
        );
    }
    query("SET TIME ZONE 'Asia/Kathmandu'")
        .execute(&pool)
        .await
        .unwrap();
    let row = (&pool)
        .fetch_one("SELECT '2026-12-03 01:02:03.123456+00'::timestamptz AS value")
        .await
        .unwrap();
    assert_eq!(row.try_get::<UtcTimestamp, _>("value").unwrap(), value);
    let row = query("SELECT '2026-12-03 01:02:03.123456+00'::timestamptz AS value")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(row.try_get::<UtcTimestamp, _>("value").unwrap(), value);
    pool.close().await;
}

//! Real timestamp boundaries on this fixture's private PostgreSQL schema, never application data.
use super::*;
use crate::{models::event::EventColor, timestamp::UtcTimestamp};
use axum::{
    body::Body,
    http::{header, Request, StatusCode},
    response::Response,
    Router,
};
use chrono::{DateTime, Utc};
use http_body_util::BodyExt;
use serde_json::Value;
use tower::ServiceExt;

const TIMES: [(&str, &str); 8] = [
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
];

fn item(owner: &str, seq: usize, timestamp: &str) -> Event {
    Event {
        username: owner.into(),
        timestamp: timestamp.parse().unwrap(),
        source: "synthetic timestamp source".into(),
        event_type: "timestamp.literal".into(),
        category: EventCategory::Kernel,
        severity: EventSeverity::Success,
        color: EventColor::Green,
        payload: json!({"seq": seq, "nested": {"timestamp": "not a timestamp"}}),
    }
}

fn expected(owner: &str, seq: usize, timestamp: &str) -> Value {
    json!({
        "username": owner, "timestamp": timestamp, "source": "synthetic timestamp source",
        "event_type": "timestamp.literal", "category": "kernel", "severity": "success",
        "color": "green", "payload": {"seq": seq, "nested": {"timestamp": "not a timestamp"}}
    })
}

async fn insert_legacy(pool: &PgPool, owner: &str, seq: usize, timestamp: &str) -> i64 {
    // Keep the old SQL encoder as a genuinely independent historical-row producer.
    let timestamp: DateTime<Utc> = timestamp.parse().unwrap();
    sqlx::query(
        "INSERT INTO event_records
         (username,timestamp,source,event_type,category,severity,color,payload,is_read)
         VALUES ($1,$2,'synthetic timestamp source','timestamp.literal','kernel','success','green',$3,false)
         RETURNING id",
    )
    .bind(owner)
    .bind(timestamp)
    .bind(crate::sqlx_compat::types::Json(json!({
        "seq": seq, "nested": {"timestamp": "not a timestamp"}
    })))
    .fetch_one(pool)
    .await
    .unwrap()
    .try_get("id")
    .unwrap()
}

async fn digest(pool: &PgPool) -> String {
    // No stored payload, malformed time text or raw response leaves SQL for diagnostic output.
    sqlx::query(
        "SELECT md5(COALESCE(string_agg(row::text,'' ORDER BY row::text),'')) AS digest
         FROM (SELECT to_jsonb(t) AS row FROM event_records t) s",
    )
    .fetch_one(pool)
    .await
    .unwrap()
    .try_get("digest")
    .unwrap()
}

async fn rows(bus: &EventBus, owner: &str, filters: EventQueryFilters<'_>) -> Vec<Event> {
    bus.read_snapshot_for_user_filtered(owner, filters)
        .await
        .unwrap()
}

async fn get(app: &Router, path: &str, cookie: &str) -> Response {
    app.clone()
        .oneshot(
            Request::builder()
                .uri(path)
                .header(header::COOKIE, cookie)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap()
}

async fn unavailable(response: Response) {
    assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    assert!(!response.headers().contains_key(header::CONTENT_DISPOSITION));
    let body = response.into_body().collect().await;
    assert!(body.is_ok(), "the fixed unavailable response must complete");
    let body = body.unwrap().to_bytes();
    assert!(
        serde_json::from_slice::<Value>(&body).is_ok_and(
            |value| value == json!({"ok": false, "message": "event storage is unavailable"})
        ),
        "history and both export formats must return only the fixed private unavailable JSON"
    );
}

async fn successful(response: Response, download: bool) -> Vec<u8> {
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(
        response.headers().contains_key(header::CONTENT_DISPOSITION),
        download
    );
    let body = response.into_body().collect().await;
    assert!(body.is_ok(), "the selected owner's response must complete");
    body.unwrap().to_bytes().to_vec()
}

fn exact_bounds(timestamp: &str) -> EventQueryFilters<'static> {
    let timestamp = item("alice", 0, timestamp).timestamp;
    EventQueryFilters {
        category: Some("kernel"),
        severity: Some("success"),
        start: Some(timestamp),
        end: Some(timestamp),
        ..Default::default()
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_event_legacy_times_keep_owner_bounds_precision_and_public_json() {
    with_fixture_timeout(StdDuration::from_secs(30), |f| async move {
        for (input, stored) in TIMES {
            sqlx::query("DELETE FROM event_records")
                .execute(&f.pool)
                .await
                .unwrap();
            insert_legacy(&f.pool, "alice", 1, input).await;
            insert_legacy(&f.pool, "bob", 9, input).await;
            let before = digest(&f.pool).await;
            for filters in [
                EventQueryFilters::default(),
                EventQueryFilters {
                    limit: Some(1),
                    ..Default::default()
                },
                exact_bounds(stored),
                // A nanosecond bound uses the same old signed PG-relative truncation as the seed.
                exact_bounds(input),
            ] {
                assert!(
                    json!(rows(&f.bus, "alice", filters).await)
                        == json!([expected("alice", 1, stored)]),
                    "selected public records must match all eight literal fields"
                );
            }
            assert!(
                json!(rows(&f.bus, "bob", exact_bounds(stored)).await)
                    == json!([expected("bob", 9, stored)])
            );
            assert!(rows(&f.bus, "missing", EventQueryFilters::default())
                .await
                .is_empty());
            assert_eq!(f.bus.read_unread_count_for_user("alice").await, Ok(1));
            assert!(
                digest(&f.pool).await == before,
                "history reads cannot repair or rewrite old rows"
            );
            assert!(f.bus.active_pool().is_some());
            assert!(!f.bus.db_disabled.load(Ordering::Relaxed));
            assert!(f
                .bus
                .history
                .for_user("alice")
                .read()
                .await
                .get("alice")
                .is_none());
            let deleted = event_bus_db::delete_events_from_db_with_filters(
                &f.pool,
                exact_bounds(input).to_db_query("alice"),
            )
            .await
            .unwrap();
            assert_eq!(
                deleted, 1,
                "both SQL bounds remain inclusive after microsecond encoding"
            );
            assert_eq!(f.count("alice").await, 0);
            assert_eq!(f.count("bob").await, 1);
        }
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_event_public_time_writes_keep_legacy_precision_and_fifo() {
    with_fixture_timeout(StdDuration::from_secs(30), |mut f| async move {
        let mut subscribed = f.bus.subscribe();
        let cases: Vec<_> = TIMES.into_iter().chain([TIMES[0], TIMES[0]]).collect();
        for (seq, (input, _)) in cases.iter().enumerate() {
            let value = item("alice", seq, input);
            let supplied = json!(&value);
            f.bus.publish(value.clone()).await;
            let observed = subscribed.recv().await.unwrap();
            assert!(json!(observed) == supplied, "fanout cannot resample or SQL-quantize the supplied time");
            assert!(json!(value) == supplied);
        }
        f.bus.publish(item("bob", 9, TIMES[0].0)).await;
        f.drain().await;
        let before = digest(&f.pool).await;
        let selected = rows(&f.bus, "alice", EventQueryFilters::default()).await;
        // The writer stably sorts original raw times, then SQL uses timestamp/id for ties.
        // Three distinct source times quantize to the PG epoch after that original raw ordering.
        // Genuinely equal raw source times 0/8/9 preserve their separate publication order.
        assert_eq!(sequences(&selected), vec![6, 2, 1, 5, 3, 4, 0, 8, 9, 7]);
        for (seq, (_, stored)) in cases.iter().enumerate() {
            let actual = selected.iter().find(|value| value.payload["seq"] == seq).unwrap();
            assert!(json!(actual) == expected("alice", seq, stored));
            let sql_time: UtcTimestamp = sqlx::query(
                "SELECT timestamp FROM event_records WHERE username=$1 AND (payload->>'seq')::bigint=$2",
            ).bind("alice").bind(seq as i64).fetch_one(&f.pool).await.unwrap().try_get("timestamp").unwrap();
            assert_eq!(sql_time.to_utc_string(), *stored);
            assert_eq!(sql_time.subsec_nanoseconds() % 1_000, 0);
        }
        let latest = rows(&f.bus, "alice", EventQueryFilters { limit: Some(1), ..Default::default() }).await;
        assert_eq!(sequences(&latest), vec![7]);
        let epoch = rows(&f.bus, "alice", exact_bounds("2000-01-01T00:00:00Z")).await;
        assert_eq!(sequences(&epoch), vec![1, 5, 3]);
        let memory = f.bus.history.for_user("alice").read().await;
        let retained = &memory["alice"];
        assert_eq!(retained.len(), cases.len());
        for (seq, value) in retained.iter().enumerate() {
            assert!(json!(value) == json!(item("alice", seq, cases[seq].0)),
                "volatile history keeps original insertion order and raw nanoseconds");
        }
        drop(memory);
        assert!(json!(rows(&f.bus, "bob", EventQueryFilters::default()).await) == json!([expected("bob", 9, TIMES[0].1)]));
        assert!(digest(&f.pool).await == before);
        assert!(f.bus.active_pool().is_some());
        assert!(!f.bus.db_disabled.load(Ordering::Relaxed));
    }).await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL"]
async fn postgres_event_bad_stored_times_are_unavailable_and_same_store_recovers() {
    with_fixture_timeout(StdDuration::from_secs(30), |f| async move {
        insert_legacy(&f.pool, "alice", 0, "2026-01-01T00:00:00Z").await;
        let bad = insert_legacy(&f.pool, "alice", 1, "2026-01-02T00:00:00Z").await;
        insert_legacy(&f.pool, "bob", 9, "2026-01-01T00:00:00Z").await;
        let (app, alice, bob) = super::reads::router(&f.bus).await;
        let paths = [
            "/events",
            "/events/export?format=json",
            "/events/export?format=csv",
        ];
        f.bus.history.for_user("alice").write().await.insert(
            "alice".into(),
            VecDeque::from([item("alice", 99, "2000-01-01T00:00:00Z")]),
        );
        for invalid in [
            "infinity",
            "-infinity",
            "262143-01-01 00:00:00+00",
            "294276-12-31 23:59:59+00",
        ] {
            sqlx::query("UPDATE event_records SET timestamp=$1::text::timestamptz WHERE id=$2")
                .bind(invalid)
                .bind(bad)
                .execute(&f.pool)
                .await
                .unwrap();
            let before = digest(&f.pool).await;
            let bus = f.bus.clone();
            // Observe a panic as RED, never reinterpret it as the required Unavailable result.
            let read = tokio::spawn(async move {
                bus.read_snapshot_for_user_filtered("alice", EventQueryFilters::default())
                    .await
            })
            .await;
            assert!(
                read.is_ok(),
                "selected bad stored time must return Unavailable, never panic"
            );
            assert!(
                matches!(read.unwrap(), Err(EventReadError::Unavailable)),
                "a selected invalid row cannot be filtered away or replaced by volatile bait"
            );
            assert!(f.bus.active_pool().is_some());
            assert!(!f.bus.db_disabled.load(Ordering::Relaxed));
            for path in paths {
                unavailable(get(&app, path, &alice).await).await;
                let selected =
                    successful(get(&app, path, &bob).await, path.contains("/export")).await;
                if !path.ends_with("csv") {
                    assert!(
                        serde_json::from_slice::<Value>(&selected)
                            .is_ok_and(|value| value
                                == json!([expected("bob", 9, "2026-01-01T00:00:00Z")])),
                        "a different Session owner still reads only its own unchanged records"
                    );
                }
            }
            let selected = f
                .bus
                .read_snapshot_for_user_filtered(
                    "alice",
                    EventQueryFilters {
                        limit: Some(1),
                        ..Default::default()
                    },
                )
                .await;
            if invalid == "-infinity" {
                assert_eq!(
                    sequences(&selected.unwrap()),
                    vec![0],
                    "unselected old bad rows stay outside the original SQL LIMIT"
                );
            } else {
                assert!(
                    matches!(selected, Err(EventReadError::Unavailable)),
                    "the newest bad row cannot be skipped for an older good row"
                );
            }
            assert!(
                json!(rows(&f.bus, "bob", EventQueryFilters::default()).await)
                    == json!([expected("bob", 9, "2026-01-01T00:00:00Z")])
            );
            assert!(digest(&f.pool).await == before);
            assert_eq!(
                f.bus.history.for_user("alice").read().await["alice"][0].payload["seq"],
                99
            );
            sqlx::query("UPDATE event_records SET timestamp=$1 WHERE id=$2")
                .bind("2026-01-02T00:00:00Z".parse::<DateTime<Utc>>().unwrap())
                .bind(bad)
                .execute(&f.pool)
                .await
                .unwrap();
            let repaired = digest(&f.pool).await;
            let recovered = rows(&f.bus, "alice", EventQueryFilters::default()).await;
            assert!(
                json!(recovered)
                    == json!([
                        expected("alice", 0, "2026-01-01T00:00:00Z"),
                        expected("alice", 1, "2026-01-02T00:00:00Z"),
                    ]),
                "the same EventBus must recover after repair without reinitializing authority"
            );
            assert!(digest(&f.pool).await == repaired);
            for path in paths {
                let body =
                    successful(get(&app, path, &alice).await, path.contains("/export")).await;
                if !path.ends_with("csv") {
                    assert!(
                        serde_json::from_slice::<Value>(&body).is_ok_and(|value| value
                            == json!([
                                expected("alice", 0, "2026-01-01T00:00:00Z"),
                                expected("alice", 1, "2026-01-02T00:00:00Z"),
                            ])),
                        "the same router and Session recover without reading volatile bait"
                    );
                }
            }
            assert!(digest(&f.pool).await == repaired);
        }
    })
    .await;
}

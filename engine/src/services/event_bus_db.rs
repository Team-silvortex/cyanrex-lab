use crate::sqlx_compat as sqlx;
use crate::sqlx_compat::{types::Json, PgPool, Postgres, QueryBuilder, Row};
use crate::timestamp::{TimestampSpan, UtcTimestamp};
use tokio::sync::mpsc;
use tokio::time::{sleep, Duration as TokioDuration};

use super::event_bus::{EventBus, EventOverflowPolicy, DB_PERSIST_QUEUE_CAPACITY};
use super::event_bus_codec::{to_category_str, to_color_str, to_severity_str};
use super::event_bus_db_config::PersistQueuePressureConfig;
use super::event_bus_db_parser::{parse_category, parse_color, parse_severity};
use crate::models::event::Event;
use std::{collections::HashMap, time::Instant as StdInstant};
use tracing::warn;

const DB_PERSIST_QUERY_LIMIT: usize = 5000;
const DB_PERSIST_BATCH_SIZE: usize = 64;
const DB_PERSIST_BATCH_WAIT_MS: u64 = 5;
const DB_PERSIST_RETRY_ATTEMPTS: usize = 3;
const DB_PERSIST_RETRY_BASE_DELAY_MS: u64 = 25;
const DB_PERSIST_WRITE_CHUNK_SIZE: usize = 256;

#[derive(Debug, Clone)]
pub(crate) struct PersistRequest {
    pub(crate) event: Event,
    pub(crate) max_records: usize,
    pub(crate) overflow_policy: EventOverflowPolicy,
}

pub(crate) enum PersistMessage {
    Event(PersistRequest),
    Barrier(tokio::sync::oneshot::Sender<bool>),
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct EventQueryFilter<'a> {
    pub username: &'a str,
    pub category: Option<&'a str>,
    pub severity: Option<&'a str>,
    pub limit: Option<usize>,
    pub since_minutes: Option<i64>,
    pub start: Option<UtcTimestamp>,
    pub end: Option<UtcTimestamp>,
}

pub(crate) fn new_persist_request(
    event: Event,
    max_records: usize,
    overflow_policy: EventOverflowPolicy,
) -> PersistRequest {
    PersistRequest {
        event,
        max_records,
        overflow_policy,
    }
}

pub(crate) async fn execute_sql_with_retry<T, F, Fut>(
    bus: &EventBus,
    operation: &str,
    mut operation_fn: F,
) -> Result<T, sqlx::Error>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<T, sqlx::Error>>,
{
    let mut attempts = 0usize;
    loop {
        attempts += 1;

        match operation_fn().await {
            Ok(result) => return Ok(result),
            Err(error) if attempts >= DB_PERSIST_RETRY_ATTEMPTS => {
                bus.disable_db(&format!(
                    "{operation} failed after {attempts} attempts: {error}"
                ));
                return Err(error);
            }
            Err(error) => {
                let delay_ms =
                    DB_PERSIST_RETRY_BASE_DELAY_MS.saturating_mul(1u64 << (attempts - 1));
                warn!(
                    "temporary db failure in {operation}: {error} (attempt {attempts}/{}), retrying in {delay_ms}ms",
                    DB_PERSIST_RETRY_ATTEMPTS,
                );
                sleep(TokioDuration::from_millis(delay_ms)).await;
            }
        }
    }
}

pub(crate) async fn run_persist_loop(
    bus: EventBus,
    pool: PgPool,
    mut receiver: mpsc::Receiver<PersistMessage>,
) {
    let bus = bus.into_persistence_worker();
    let mut channel_closed = false;
    let mut max_pending_requests = 0usize;
    let mut queue_pressure = false;
    let mut last_warning_time: Option<StdInstant> = None;
    let pressure_cfg = PersistQueuePressureConfig::from_env();
    let warn_threshold = pressure_cfg.warning_threshold(DB_PERSIST_QUEUE_CAPACITY);
    let clear_threshold = pressure_cfg.recover_threshold(DB_PERSIST_QUEUE_CAPACITY);

    while let Some(message) = receiver.recv().await {
        let first_request = match message {
            PersistMessage::Event(request) => request,
            PersistMessage::Barrier(reply) => {
                let _ = reply.send(bus.active_pool().is_some());
                continue;
            }
        };
        if bus.active_pool().is_none() {
            continue;
        }
        if bus.ensure_schema().await.is_err() {
            bus.disable_db("schema initialization failed in persist loop");
            continue;
        }

        let pending_requests = receiver.len().saturating_add(1);
        max_pending_requests = max_pending_requests.max(pending_requests);
        if pressure_cfg.enabled && pending_requests >= warn_threshold {
            if !queue_pressure {
                if pressure_cfg.should_emit_warning(last_warning_time) {
                    warn!(
                        "persist queue pressure high: pending={} / warn_threshold={} / capacity={} (max_pending={})",
                        pending_requests,
                        warn_threshold,
                        DB_PERSIST_QUEUE_CAPACITY,
                        max_pending_requests,
                    );
                    last_warning_time = Some(StdInstant::now());
                }
                queue_pressure = true;
            }
        } else if queue_pressure && pending_requests <= clear_threshold {
            queue_pressure = false;
        }

        let mut batch = Vec::with_capacity(DB_PERSIST_BATCH_SIZE);
        batch.push(first_request);
        let mut barrier = None;

        let wait = sleep(TokioDuration::from_millis(DB_PERSIST_BATCH_WAIT_MS));
        tokio::pin!(wait);

        while batch.len() < DB_PERSIST_BATCH_SIZE && !channel_closed {
            tokio::select! {
                request = receiver.recv() => {
                    match request {
                        Some(PersistMessage::Event(request)) => batch.push(request),
                        Some(PersistMessage::Barrier(reply)) => { barrier = Some(reply); break; }
                        None => channel_closed = true,
                    }
                }
                _ = &mut wait => {
                    break;
                }
            }
        }

        let result = persist_event_batch(&bus, &pool, batch).await;
        if let Some(reply) = barrier {
            let _ = reply.send(result.is_ok() && bus.active_pool().is_some());
        }
        if result.is_err() {
            break;
        }

        if channel_closed {
            break;
        }
    }
}

async fn persist_event_batch(
    bus: &EventBus,
    pool: &PgPool,
    batch: Vec<PersistRequest>,
) -> Result<(), ()> {
    if batch.is_empty() {
        return Ok(());
    }

    let mut grouped: HashMap<(String, usize, EventOverflowPolicy), Vec<PersistRequest>> =
        HashMap::with_capacity(batch.len());

    for request in batch {
        let key = (
            request.event.username.clone(),
            request.max_records,
            request.overflow_policy,
        );
        grouped.entry(key).or_default().push(request);
    }

    for ((username, max_records, overflow_policy), mut requests) in grouped {
        if bus.active_pool().is_none() {
            return Ok(());
        }
        match overflow_policy {
            EventOverflowPolicy::DropNew => {
                if persist_drop_new_batch(bus, pool, &mut requests)
                    .await
                    .is_err()
                {
                    return Err(());
                }
            }
            EventOverflowPolicy::DropOldest => {
                if persist_oldest_batch(bus, pool, &username, max_records, &mut requests)
                    .await
                    .is_err()
                {
                    return Err(());
                }
            }
        }
    }

    Ok(())
}

async fn persist_event_insert_batch(
    bus: &EventBus,
    pool: &PgPool,
    username: &str,
    requests: &[PersistRequest],
    is_read: bool,
    operation: &str,
) -> Result<(), ()> {
    if requests.is_empty() {
        return Ok(());
    }

    let mut offset = 0usize;
    while offset < requests.len() {
        let end = (offset + DB_PERSIST_WRITE_CHUNK_SIZE).min(requests.len());
        let chunk = &requests[offset..end];
        if execute_sql_with_retry(
            bus,
            &format!("{operation} for user {username} (records {offset}-{end})"),
            || async move {
                let mut query = QueryBuilder::<Postgres>::new(
                    "INSERT INTO event_records (
                        username, timestamp, source, event_type, category, severity, color, payload, is_read
                    )",
                );
                query.push(" ");
                query.push_values(chunk.iter(), |mut b, request| {
                    let event = &request.event;
                    b.push_bind(&event.username)
                        .push_bind(event.timestamp)
                        .push_bind(&event.source)
                        .push_bind(&event.event_type)
                        .push_bind(to_category_str(event.category))
                        .push_bind(to_severity_str(event.severity))
                        .push_bind(to_color_str(event.color))
                        .push_bind(Json(&event.payload))
                        .push_bind(is_read);
                });
                query.build().execute(pool).await
            },
        )
        .await
        .is_err()
        {
            return Err(());
        }
        offset = end;
    }

    Ok(())
}

async fn persist_drop_new_batch(
    bus: &EventBus,
    pool: &PgPool,
    requests: &mut [PersistRequest],
) -> Result<(), ()> {
    if requests.is_empty() {
        return Ok(());
    }
    if requests.len() > 1 {
        // Equal timestamps retain queue/publication order, not event-type spelling.
        requests.sort_by_key(|request| request.event.timestamp);
    }

    let first_request = requests.first().expect("non-empty after empty check");
    let username = first_request.event.username.as_str();
    let max_records = first_request.max_records;

    let current_count = match bus.cached_drop_new_count(username).await {
        Some(cached_count) => cached_count,
        None => {
            let row =
                sqlx::query("SELECT COUNT(*) AS count FROM event_records WHERE username = $1")
                    .bind(username)
                    .fetch_one(pool)
                    .await;

            match row {
                Ok(row) => {
                    let value: i64 = row.get("count");
                    let count = value.max(0) as usize;
                    bus.update_drop_new_count(username, count).await;
                    count
                }
                Err(error) => {
                    bus.disable_db(&format!("count events for drop-new batch failed: {error}"));
                    return Err(());
                }
            }
        }
    };

    let remaining = max_records.saturating_sub(current_count);
    let inserted_count = requests.len().min(remaining);
    if inserted_count == 0 {
        return Ok(());
    }

    if persist_event_insert_batch(
        bus,
        pool,
        username,
        &requests[..inserted_count],
        false,
        "batch insert",
    )
    .await
    .is_err()
    {
        return Err(());
    }

    bus.update_drop_new_count(
        username,
        current_count
            .saturating_add(inserted_count)
            .min(max_records),
    )
    .await;

    Ok(())
}

async fn persist_oldest_batch(
    bus: &EventBus,
    pool: &PgPool,
    username: &str,
    max_records: usize,
    requests: &mut [PersistRequest],
) -> Result<(), ()> {
    if requests.len() > 1 {
        requests.sort_by_key(|request| request.event.timestamp);
    }

    if persist_event_insert_batch(bus, pool, username, requests, false, "batch insert")
        .await
        .is_err()
    {
        return Err(());
    }

    if execute_sql_with_retry(
        bus,
        &format!("trim events in batch for user {username}"),
        || async {
            sqlx::query(
                "DELETE FROM event_records
                 WHERE id IN (
                     SELECT id
                     FROM event_records
                     WHERE username = $1
                     ORDER BY timestamp DESC, id DESC
                     OFFSET $2
                 )",
            )
            .bind(username)
            .bind(max_records as i64)
            .execute(pool)
            .await
        },
    )
    .await
    .is_err()
    {
        return Err(());
    }

    Ok(())
}

pub(crate) async fn snapshot_from_db_with_filters(
    pool: &PgPool,
    query: EventQueryFilter<'_>,
) -> Result<Vec<Event>, sqlx::Error> {
    let EventQueryFilter {
        username,
        category,
        severity,
        limit,
        since_minutes,
        start,
        end,
    } = query;
    let mut query = String::from(
        "SELECT username, timestamp, source, event_type, category, severity, color, payload FROM event_records WHERE username = $1",
    );

    let category_filter = category
        .map(str::trim)
        .filter(|raw| !raw.is_empty())
        .map(|raw| raw.to_ascii_lowercase())
        .filter(|raw| matches!(raw.as_str(), "kernel" | "platform"));

    let severity_filter = severity
        .map(str::trim)
        .filter(|raw| !raw.is_empty())
        .map(|raw| raw.to_ascii_lowercase())
        .filter(|raw| matches!(raw.as_str(), "success" | "warning" | "error"));

    let since_cutoff = since_minutes
        .filter(|minutes| *minutes > 0)
        .map(|minutes| UtcTimestamp::now() - TimestampSpan::minutes(minutes));

    let checked_limit = limit
        .filter(|value| *value > 0)
        .map(|value| value.min(DB_PERSIST_QUERY_LIMIT))
        .map(|value| value as i64);

    let mut next_param = 2usize;

    if category_filter.is_some() {
        query.push_str(&format!(" AND category = ${next_param}"));
        next_param += 1;
    }
    if severity_filter.is_some() {
        query.push_str(&format!(" AND severity = ${next_param}"));
        next_param += 1;
    }
    if since_cutoff.is_some() {
        query.push_str(&format!(" AND timestamp >= ${next_param}"));
        next_param += 1;
    }
    if start.is_some() {
        query.push_str(&format!(" AND timestamp >= ${next_param}"));
        next_param += 1;
    }
    if end.is_some() {
        query.push_str(&format!(" AND timestamp <= ${next_param}"));
        next_param += 1;
    }

    query.push_str(" ORDER BY timestamp DESC, id DESC");
    if checked_limit.is_some() {
        query.push_str(&format!(" LIMIT ${next_param}"));
    }

    let mut db_query = sqlx::query(&query).bind(username);
    if let Some(value) = category_filter {
        db_query = db_query.bind(value);
    }
    if let Some(value) = severity_filter {
        db_query = db_query.bind(value);
    }
    if let Some(value) = since_cutoff {
        db_query = db_query.bind(value);
    }
    if let Some(value) = start {
        db_query = db_query.bind(value);
    }
    if let Some(value) = end {
        db_query = db_query.bind(value);
    }
    if let Some(value) = checked_limit {
        db_query = db_query.bind(value);
    }

    // A failed row decode may be repaired by a column-type migration. Do not retain a
    // result-type-specific prepared plan across history reads and trap repaired storage.
    // This affects history SELECTs only, not writer statement caching or SQL retry policy.
    let rows = db_query.persistent(false).fetch_all(pool).await?;
    let mut output = Vec::with_capacity(rows.len());
    for row in rows {
        let payload = row
            .try_get::<Json<serde_json::Value>, _>("payload")
            .map(|value| value.0)?;

        output.push(Event {
            username: row.try_get("username")?,
            timestamp: row.try_get("timestamp")?,
            source: row.try_get("source")?,
            event_type: row.try_get("event_type")?,
            category: parse_category(row.try_get::<String, _>("category")?.as_str()),
            severity: parse_severity(row.try_get::<String, _>("severity")?.as_str()),
            color: parse_color(row.try_get::<String, _>("color")?.as_str()),
            payload,
        });
    }

    output.reverse();
    Ok(output)
}

pub(crate) async fn delete_events_from_db_with_filters(
    pool: &PgPool,
    query: EventQueryFilter<'_>,
) -> Result<u64, sqlx::Error> {
    let EventQueryFilter {
        username,
        category,
        severity,
        limit: _,
        since_minutes,
        start,
        end,
    } = query;
    let mut query = String::from("DELETE FROM event_records WHERE username = $1");

    let category_filter = category
        .map(str::trim)
        .filter(|raw| !raw.is_empty())
        .map(|raw| raw.to_ascii_lowercase())
        .filter(|raw| matches!(raw.as_str(), "kernel" | "platform"));

    let severity_filter = severity
        .map(str::trim)
        .filter(|raw| !raw.is_empty())
        .map(|raw| raw.to_ascii_lowercase())
        .filter(|raw| matches!(raw.as_str(), "success" | "warning" | "error"));

    let since_cutoff = since_minutes
        .filter(|minutes| *minutes > 0)
        .map(|minutes| UtcTimestamp::now() - TimestampSpan::minutes(minutes));

    let mut next_param = 2usize;

    if category_filter.is_some() {
        query.push_str(&format!(" AND category = ${next_param}"));
        next_param += 1;
    }
    if severity_filter.is_some() {
        query.push_str(&format!(" AND severity = ${next_param}"));
        next_param += 1;
    }
    if since_cutoff.is_some() {
        query.push_str(&format!(" AND timestamp >= ${next_param}"));
        next_param += 1;
    }
    if start.is_some() {
        query.push_str(&format!(" AND timestamp >= ${next_param}"));
        next_param += 1;
    }
    if end.is_some() {
        query.push_str(&format!(" AND timestamp <= ${next_param}"));
    }

    let mut db_query = sqlx::query(&query).bind(username);
    if let Some(value) = category_filter {
        db_query = db_query.bind(value);
    }
    if let Some(value) = severity_filter {
        db_query = db_query.bind(value);
    }
    if let Some(value) = since_cutoff {
        db_query = db_query.bind(value);
    }
    if let Some(value) = start {
        db_query = db_query.bind(value);
    }
    if let Some(value) = end {
        db_query = db_query.bind(value);
    }

    let result = db_query.execute(pool).await?;
    Ok(result.rows_affected())
}

pub(crate) async fn delete_all_events_for_user(
    pool: &PgPool,
    username: &str,
) -> Result<u64, sqlx::Error> {
    let result = sqlx::query("DELETE FROM event_records WHERE username = $1")
        .bind(username)
        .execute(pool)
        .await?;
    Ok(result.rows_affected())
}

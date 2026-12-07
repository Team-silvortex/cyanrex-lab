//! Lightweight event-bus benchmark used for local hotspot triage.

#[path = "event_bus_bench/cli.rs"]
mod cli;
#[path = "event_bus_bench/stats.rs"]
mod stats;

use cli::BenchConfig;
use cyanrex_engine::models::event::{Event, EventCategory, EventColor, EventSeverity};
use cyanrex_engine::services::event_bus::{EventBus, EventOverflowPolicy};
use cyanrex_engine::timestamp::UtcTimestamp;
use serde_json::json;
use stats::{percentile_ms, WorkerResult};
use std::env;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::task::JoinHandle;
use tokio::time::sleep;

fn print_help() {
    println!(
        "Usage: cargo run --bin event_bus_bench -- [options]\n\
         \n\
         --events <number>          measured publish count (default: 200000)\n\
         --users <number>           number of users (default: 8)\n\
         --concurrency <number>     publishing task count (default: 32)\n\
         --payload-size <number>    payload length in bytes (default: 128)\n\
         --max-records <number>     per-user history cap (default: 20000)\n\
         --policy <drop_oldest|drop_new> overflow strategy (default: drop_oldest)\n\
         --broadcast-buffer <number> event channel size (default: 1024)\n\
         --database-url <url>       override DATABASE_URL (never printed)\n\
         --require-memory          refuse any configured DATABASE_URL\n\
         --prefill <number>         records per user before warmup (default: 0)\n\
         --warmup-events <number>   global unmeasured publish count (default: 0)\n\
         --label <text>             label for benchmark output\n\
         --json                     emit JSON payload after text report\n\
         --verify                   wait for retained rows after publish\n\
         --verify-timeout <secs>    verification timeout (default: 30)\n\
         --help"
    );
}

#[tokio::main]
async fn main() {
    let args = env::args().skip(1).collect::<Vec<_>>();
    if args.iter().any(|value| value == "--help" || value == "-h") {
        print_help();
        return;
    }
    let database_env = env::var_os("DATABASE_URL");
    let result = match BenchConfig::parse_args(args, database_env.as_deref()) {
        Ok(config) => run(config).await,
        Err(error) => Err(error),
    };
    if let Err(error) = result {
        eprintln!("benchmark failed: {error}");
        std::process::exit(1);
    }
}

async fn run(config: BenchConfig) -> Result<(), String> {
    if let Some(database_url) = &config.database_url {
        // The --require-memory boundary has already rejected all DB configuration.
        std::env::set_var("DATABASE_URL", database_url);
    }
    println!(
        "benchmark backend: {} (database credentials never printed)",
        config.backend
    );
    let runtime_workers = tokio::runtime::Handle::current().metrics().num_workers();
    let bus = Arc::new(EventBus::new(config.broadcast_buffer));
    let overflow_policy = match config.policy.as_str() {
        "drop_new" => EventOverflowPolicy::DropNew,
        _ => EventOverflowPolicy::DropOldest,
    };
    let mut usernames = Vec::with_capacity(config.users);
    for index in 0..config.users {
        let username = format!("bench-user-{index}");
        let settings = bus
            .update_settings_for_user(&username, config.max_records, overflow_policy)
            .await
            .map_err(|_| "benchmark user settings initialization failed")?;
        if settings.max_records != config.max_records || settings.overflow_policy != overflow_policy
        {
            return Err(
                "benchmark requested history settings were not applied exactly".to_string(),
            );
        }
        usernames.push(username);
    }
    let payload = "x".repeat(config.payload_size);
    for (owner, username) in usernames.iter().enumerate() {
        for seq in 0..config.prefill_per_user {
            bus.publish(make_event(
                username,
                owner * config.prefill_per_user + seq,
                0,
                &payload,
            ))
            .await;
        }
    }
    if config.warmup_events > 0 {
        publish_phase(
            &bus,
            &usernames,
            &payload,
            config.warmup_events,
            config.concurrency,
            false,
        )
        .await?;
    }

    // Keep the legacy wall-clock and operation boundaries: spawn/join contributes to
    // throughput; event construction is outside each timed publish(). Prefill and
    // warmup have completed before either measurement starts.
    let start = Instant::now();
    let result = publish_phase(
        &bus,
        &usernames,
        &payload,
        config.total_events,
        config.concurrency,
        true,
    )
    .await?;
    let elapsed = start.elapsed();
    let total_published = result.published;
    let throughput = if elapsed.is_zero() {
        0.0
    } else {
        total_published as f64 / elapsed.as_secs_f64()
    };
    let avg_latency_ms = result.total_latency_nanos as f64 / total_published as f64 / 1_000_000.0;
    let max_latency_ms = result.max_latency_nanos as f64 / 1_000_000.0;
    let mut all_latencies = result.latencies;
    let p50_latency_ms = percentile_ms(&mut all_latencies, 0.50);
    let p95_latency_ms = percentile_ms(&mut all_latencies, 0.95);
    let p99_latency_ms = percentile_ms(&mut all_latencies, 0.99);

    if config.verify {
        let expected_by_user = expected_counts(&config);
        verify_persistence(
            &bus,
            &usernames,
            &expected_by_user,
            config.max_records,
            Duration::from_secs(config.verify_timeout_secs),
        )
        .await?;
    }
    println!("bench result");
    println!("  total events: {total_published}");
    println!("  elapsed: {:.3}s", elapsed.as_secs_f64());
    println!("  throughput: {throughput:.2} events/s");
    println!("  avg publish latency: {avg_latency_ms:.3} ms");
    println!("  max publish latency: {max_latency_ms:.3} ms");
    println!("  p50 publish latency: {p50_latency_ms:.3} ms");
    println!("  p95 publish latency: {p95_latency_ms:.3} ms");
    println!("  p99 publish latency: {p99_latency_ms:.3} ms");
    if config.output_json {
        println!(
            "{}",
            json!({
                "measurement_version": 2,
                "prefill_per_user": config.prefill_per_user,
                "warmup_events": config.warmup_events,
                "runtime_workers": runtime_workers,
                "build_profile": if cfg!(debug_assertions) { "dev" } else { "release" },
                "backend": config.backend,
                "label": config.label.unwrap_or_else(|| "default".to_string()),
                "total_events": total_published,
                "elapsed_ms": elapsed.as_millis(),
                "elapsed_seconds": elapsed.as_secs_f64(),
                "throughput": throughput,
                "avg_publish_latency_ms": avg_latency_ms,
                "max_publish_latency_ms": max_latency_ms,
                "p50_publish_latency_ms": p50_latency_ms,
                "p95_publish_latency_ms": p95_latency_ms,
                "p99_publish_latency_ms": p99_latency_ms,
                "users": config.users,
                "concurrency": config.concurrency,
                "payload_size": config.payload_size,
                "max_records": config.max_records,
                "verify": config.verify,
                "policy": config.policy,
                "broadcast_buffer": config.broadcast_buffer,
            })
        );
    }
    Ok(())
}

fn make_event(username: &str, seq: usize, worker: usize, payload: &str) -> Event {
    Event {
        username: username.to_string(),
        timestamp: UtcTimestamp::now(),
        source: "bench".to_string(),
        event_type: "publish_bench".to_string(),
        category: EventCategory::Platform,
        severity: EventSeverity::Success,
        color: EventColor::Green,
        payload: json!({ "seq": seq as u64, "worker": worker as u64, "payload": payload }),
    }
}

async fn publish_phase(
    bus: &Arc<EventBus>,
    usernames: &[String],
    payload: &str,
    count: usize,
    concurrency: usize,
    measured: bool,
) -> Result<WorkerResult, String> {
    let mut handles = Vec::with_capacity(concurrency);
    for worker in 0..concurrency {
        let bus = bus.clone();
        let usernames = usernames.to_vec();
        let payload = payload.to_string();
        handles.push(tokio::spawn(async move {
            let mut result = WorkerResult {
                latencies: Vec::with_capacity(if measured { count / concurrency + 1 } else { 0 }),
                ..WorkerResult::default()
            };
            let mut seq = worker;
            while seq < count {
                // Preserve the original global sequence-to-owner and worker mapping.
                let event = make_event(&usernames[seq % usernames.len()], seq, worker, &payload);
                let op_start = Instant::now();
                bus.publish(event).await;
                let duration = op_start.elapsed();
                result.published += 1;
                if measured {
                    let current = u64::try_from(duration.as_nanos())
                        .map_err(|_| "benchmark latency overflow")?;
                    result.total_latency_nanos = result
                        .total_latency_nanos
                        .checked_add(current)
                        .ok_or("benchmark latency sum overflow")?;
                    result.max_latency_nanos = result.max_latency_nanos.max(current);
                    result.latencies.push(current);
                }
                let Some(next) = seq.checked_add(concurrency) else {
                    break;
                };
                seq = next;
            }
            Ok(result)
        }));
    }
    collect_workers(handles, count, measured).await
}

async fn collect_workers(
    handles: Vec<JoinHandle<Result<WorkerResult, &'static str>>>,
    expected: usize,
    measured: bool,
) -> Result<WorkerResult, String> {
    let mut results = Vec::with_capacity(handles.len());
    let mut handles = handles.into_iter();
    while let Some(handle) = handles.next() {
        match handle.await {
            Ok(Ok(result)) => results.push(result),
            _ => {
                let remaining = handles.collect::<Vec<_>>();
                for handle in &remaining {
                    handle.abort();
                }
                for handle in remaining {
                    let _ = handle.await;
                }
                return Err("benchmark worker failed".to_string());
            }
        }
    }
    WorkerResult::combine(results, expected, measured)
}

fn expected_counts(config: &BenchConfig) -> Vec<usize> {
    (0..config.users)
        .map(|owner| {
            config.prefill_per_user
                + config.warmup_events / config.users
                + usize::from(owner < config.warmup_events % config.users)
                + config.total_events / config.users
                + usize::from(owner < config.total_events % config.users)
        })
        .collect()
}

async fn verify_persistence(
    bus: &Arc<EventBus>,
    usernames: &[String],
    expected_by_user: &[usize],
    max_records: usize,
    timeout: Duration,
) -> Result<(), String> {
    for (index, username) in usernames.iter().enumerate() {
        let target = expected_by_user[index].min(max_records);
        let start = Instant::now();
        loop {
            let events = bus.snapshot_for_user(username).await;
            if events.len() >= target {
                println!(
                    "verify user {username}: observed {}, target {target}",
                    events.len()
                );
                break;
            }
            if start.elapsed() >= timeout {
                return Err("benchmark retained event verification timed out".to_string());
            }
            sleep(Duration::from_millis(100)).await;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn panicking_or_cancelled_workers_cannot_produce_successful_measurements() {
        let panic_worker = tokio::spawn(async {
            panic!("synthetic worker failure");
            #[allow(unreachable_code)]
            Ok(WorkerResult::default())
        });
        assert!(collect_workers(vec![panic_worker], 1, true).await.is_err());
        let cancelled = tokio::spawn(async {
            std::future::pending::<()>().await;
            Ok(WorkerResult::default())
        });
        cancelled.abort();
        assert!(collect_workers(vec![cancelled], 1, true).await.is_err());
        let failure = tokio::spawn(async { Err("synthetic worker result failure") });
        assert!(collect_workers(vec![failure], 1, true).await.is_err());
    }

    #[test]
    fn verification_counts_prefill_and_each_phase_remainder_separately() {
        let config = BenchConfig::parse_args(
            [
                "--users",
                "3",
                "--events",
                "11",
                "--prefill",
                "50",
                "--warmup-events",
                "7",
            ]
            .map(String::from),
            None,
        )
        .unwrap();
        assert_eq!(expected_counts(&config), vec![57, 56, 55]);
    }
}

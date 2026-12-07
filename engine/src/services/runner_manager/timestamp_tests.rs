//! Display wall time is deliberately separate from the execution lease's monotonic deadline.
use super::*;
use crate::services::runner_driver::{
    RunnerDriverDescriptor, RunnerExecutionFuture, RunnerOperationFuture,
};
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    sync::atomic::{AtomicUsize, Ordering},
    time::SystemTime,
};

struct TestDriver {
    calls: AtomicUsize,
    pending: bool,
}

impl RunnerDriver for TestDriver {
    fn descriptor(&self) -> RunnerDriverDescriptor {
        RunnerDriverDescriptor {
            mode: "synthetic",
            isolation: "no_kernel",
        }
    }

    fn execute<'a>(&'a self, _: RunnerExecutionRequest<'a>) -> RunnerExecutionFuture<'a> {
        self.calls.fetch_add(1, Ordering::Relaxed);
        Box::pin(async move {
            if self.pending {
                std::future::pending::<()>().await;
            }
            EbpfRunResponse::validation_error("synthetic-no-execution")
        })
    }

    fn check<'a>(
        &'a self,
        _: RunnerCheckRequest<'a>,
    ) -> RunnerOperationFuture<'a, RunnerCompilerOutcome<EbpfCheckResponse>> {
        Box::pin(async { Err(RunnerOperationError::Unsupported) })
    }

    fn complete<'a>(
        &'a self,
        _: RunnerCompletionRequest<'a>,
    ) -> RunnerOperationFuture<'a, RunnerCompilerOutcome<EbpfCompletionResponse>> {
        Box::pin(async { Err(RunnerOperationError::Unsupported) })
    }

    fn list_attachments<'a>(
        &'a self,
        _: &'a str,
    ) -> RunnerOperationFuture<'a, Vec<EbpfAttachmentDetail>> {
        Box::pin(async { Err(RunnerOperationError::Unsupported) })
    }

    fn detach<'a>(
        &'a self,
        _: RunnerDetachRequest<'a>,
    ) -> RunnerOperationFuture<'a, RunnerDetachOutcome> {
        Box::pin(async { Err(RunnerOperationError::Unsupported) })
    }
}

fn fixture(timeout: Duration, pending: bool) -> (RunnerManager, Arc<TestDriver>) {
    let driver = Arc::new(TestDriver {
        calls: AtomicUsize::new(0),
        pending,
    });
    let manager = RunnerManager::new(
        RunnerConfig {
            max_concurrent: 2,
            max_per_user: 1,
            execution_timeout: timeout,
            instance_id: "timestamp-tests".into(),
        },
        driver.clone(),
    );
    (manager, driver)
}

fn request(owner_username: &str) -> RunnerExecutionRequest<'_> {
    RunnerExecutionRequest {
        owner_username,
        code: "synthetic-not-executed",
        program_name: None,
        runtime_backend: EbpfRuntimeBackend::Aya,
        selected_headers: &[],
        debug_breakpoints: None,
    }
}

fn active(owner: &str, started_at: UtcTimestamp) -> ActiveLease {
    ActiveLease {
        username: owner.into(),
        runtime_backend: "bpftool".into(),
        started_at,
        deadline: started_at,
    }
}

#[test]
fn acquire_keeps_native_sample_bracket_exact_span_and_separate_instant() {
    for timeout in [
        Duration::ZERO,
        Duration::new(45, 123_456_789),
        Duration::from_secs(300),
    ] {
        let (manager, _) = fixture(timeout, false);
        let wall_before = UtcTimestamp::try_from(SystemTime::now()).unwrap();
        let instant_before = Instant::now();
        let lease = manager
            .try_acquire("alice", EbpfRuntimeBackend::Bpftool)
            .unwrap();
        let instant_after = Instant::now();
        let wall_after = UtcTimestamp::try_from(SystemTime::now()).unwrap();
        let view = manager.overview().active_leases.pop().unwrap();
        assert!(wall_before <= view.started_at && view.started_at <= wall_after);
        assert_eq!(
            view.deadline - view.started_at,
            TimestampSpan::from_std(timeout).unwrap()
        );
        assert_eq!(
            view.deadline,
            view.started_at + TimestampSpan::from_std(timeout).unwrap()
        );
        assert!(instant_before + timeout <= lease.deadline);
        assert!(lease.deadline <= instant_after + timeout);
        assert!(lease.remaining() <= timeout);
        assert_eq!(manager.execution_timeout(), timeout);
        assert_eq!(view.runner_id, lease.runner_id());
        assert_eq!(view.username, "alice");
        assert_eq!(view.runtime_backend, "bpftool");
    }
}

#[test]
fn overview_sorts_raw_values_but_retains_hash_iteration_order_for_equal_starts() {
    let (manager, _) = fixture(Duration::from_secs(45), false);
    let leap: UtcTimestamp = "2016-12-31T23:59:60.250Z".parse().unwrap();
    let next: UtcTimestamp = "2017-01-01T00:00:00.250Z".parse().unwrap();
    // Their flattened integer instants collide, but the original raw ordering does not.
    assert_eq!(
        leap.unix_seconds() + i64::from(leap.subsec_nanoseconds() / 1_000_000_000),
        next.unix_seconds()
    );
    let tied = "1970-01-01T00:00:00Z".parse().unwrap();
    let expected_ties = {
        let mut entries = manager.active();
        for (id, time) in [
            ("future", UtcTimestamp::MAX),
            ("next", next),
            ("leap", leap),
            ("z-tied", tied),
            ("a-tied", tied),
            ("past", UtcTimestamp::MIN),
        ] {
            entries.insert(id.into(), active("alice", time));
        }
        entries
            .iter()
            .filter(|(_, value)| value.started_at == tied)
            .map(|(id, _)| id.clone())
            .collect::<Vec<_>>()
    };
    let ids = manager
        .overview()
        .active_leases
        .into_iter()
        .map(|view| view.runner_id)
        .collect::<Vec<_>>();
    let expected = [
        vec!["past".into()],
        expected_ties,
        vec!["leap".into(), "next".into(), "future".into()],
    ]
    .concat();
    assert_eq!(ids, expected);
}

#[test]
fn manager_clone_shares_capacity_and_drop_releases_only_its_own_lease() {
    let (manager, _) = fixture(Duration::from_secs(45), false);
    let cloned = manager.clone();
    let alice = manager
        .try_acquire("alice", EbpfRuntimeBackend::Bpftool)
        .unwrap();
    let alice_id = alice.runner_id().to_owned();
    assert_eq!(
        cloned.try_acquire("alice", EbpfRuntimeBackend::Aya).err(),
        Some(RunnerAcquireError::UserCapacity)
    );
    let bob = cloned.try_acquire("bob", EbpfRuntimeBackend::Aya).unwrap();
    // Global capacity is checked before per-user capacity.
    assert_eq!(
        manager.try_acquire("alice", EbpfRuntimeBackend::Aya).err(),
        Some(RunnerAcquireError::GlobalCapacity)
    );
    assert_eq!(manager.status_for("bob").active_total, 2);
    drop(alice);
    assert!(!manager.active().contains_key(&alice_id));
    assert!(manager.active().contains_key(bob.runner_id()));
    assert_eq!(cloned.status_for("alice").active_for_current_user, 0);
    drop(bob);
    assert_eq!(manager.status_for("bob").active_total, 0);
    assert_eq!(manager.status_for("bob").available_slots, 2);
}

#[test]
fn capacity_failures_short_circuit_before_even_an_invalid_timeout_conversion() {
    let (manager, driver) = fixture(Duration::MAX, false);
    manager
        .active()
        .insert("one".into(), active("alice", UtcTimestamp::MIN));
    assert_eq!(
        manager.try_acquire("alice", EbpfRuntimeBackend::Aya).err(),
        Some(RunnerAcquireError::UserCapacity)
    );
    manager
        .active()
        .insert("two".into(), active("bob", UtcTimestamp::MAX));
    let before = serde_json::to_value(manager.overview()).unwrap();
    assert_eq!(
        manager.try_acquire("alice", EbpfRuntimeBackend::Aya).err(),
        Some(RunnerAcquireError::GlobalCapacity)
    );
    assert_eq!(serde_json::to_value(manager.overview()).unwrap(), before);
    assert_eq!(driver.calls.load(Ordering::Relaxed), 0);
}

#[test]
fn out_of_range_span_keeps_its_existing_expect_failure_without_inserting_a_lease() {
    let (manager, driver) = fixture(Duration::MAX, false);
    let failure = catch_unwind(AssertUnwindSafe(|| {
        manager.try_acquire("alice", EbpfRuntimeBackend::Aya)
    }))
    .err()
    .expect("out-of-range timeout must fail");
    let message = failure
        .downcast_ref::<String>()
        .map(String::as_str)
        .or_else(|| failure.downcast_ref::<&str>().copied())
        .unwrap();
    assert!(message.contains("runner timeout is within chrono range"));
    assert!(manager.active().is_empty());
    assert_eq!(driver.calls.load(Ordering::Relaxed), 0);
}

#[tokio::test]
async fn extreme_wall_metadata_cannot_shorten_remaining_or_block_dispatch() {
    for (started_at, deadline) in [
        (UtcTimestamp::MIN, UtcTimestamp::MIN),
        (UtcTimestamp::MAX, UtcTimestamp::MAX),
    ] {
        let (manager, driver) = fixture(Duration::from_secs(45), false);
        let lease = manager
            .try_acquire("alice", EbpfRuntimeBackend::Bpftool)
            .unwrap();
        let execution_deadline = lease.deadline;
        let before = Instant::now();
        {
            let mut active = manager.active();
            let display = active.get_mut(lease.runner_id()).unwrap();
            display.started_at = started_at;
            display.deadline = deadline;
        }
        assert_eq!(lease.deadline, execution_deadline);
        assert!(lease.remaining() > Duration::ZERO);
        assert!(lease.remaining() <= execution_deadline.saturating_duration_since(before));
        let response = manager.execute(&lease, request("alice")).await.unwrap();
        assert_eq!(response.message, "synthetic-no-execution");
        assert_eq!(driver.calls.load(Ordering::Relaxed), 1);
        let view = manager.overview().active_leases.pop().unwrap();
        assert_eq!(view.started_at, started_at);
        assert_eq!(view.deadline, deadline);
        assert_eq!(view.runtime_backend, "aya");
    }
}

#[tokio::test]
async fn expired_instant_is_timeout_even_with_future_wall_metadata_without_dispatch() {
    let (manager, driver) = fixture(Duration::from_secs(45), false);
    let mut lease = manager
        .try_acquire("alice", EbpfRuntimeBackend::Bpftool)
        .unwrap();
    manager
        .active()
        .get_mut(lease.runner_id())
        .unwrap()
        .deadline = UtcTimestamp::MAX;
    lease.deadline = Instant::now().checked_sub(Duration::from_secs(1)).unwrap();
    assert_eq!(lease.remaining(), Duration::ZERO);
    assert_eq!(
        manager.execute(&lease, request("alice")).await.err(),
        Some(RunnerExecutionError::Timeout)
    );
    assert_eq!(driver.calls.load(Ordering::Relaxed), 0);
    // The original metadata update precedes the monotonic-expiry check.
    assert_eq!(manager.overview().active_leases[0].runtime_backend, "aya");
    assert_eq!(manager.status_for("alice").active_total, 1);
    drop(lease);
    assert_eq!(manager.status_for("alice").active_total, 0);
}

#[tokio::test]
async fn foreign_owner_foreign_manager_and_missing_lease_reject_before_dispatch() {
    let (manager, driver) = fixture(Duration::from_secs(45), false);
    let (other, other_driver) = fixture(Duration::from_secs(45), false);
    let lease = manager
        .try_acquire("alice", EbpfRuntimeBackend::Bpftool)
        .unwrap();
    assert_eq!(
        manager.execute(&lease, request("bob")).await.err(),
        Some(RunnerExecutionError::InvalidLease)
    );
    assert_eq!(
        other.execute(&lease, request("alice")).await.err(),
        Some(RunnerExecutionError::InvalidLease)
    );
    assert_eq!(
        manager.overview().active_leases[0].runtime_backend,
        "bpftool"
    );
    manager.active().remove(lease.runner_id());
    assert_eq!(
        manager.execute(&lease, request("alice")).await.err(),
        Some(RunnerExecutionError::InvalidLease)
    );
    assert_eq!(driver.calls.load(Ordering::Relaxed), 0);
    assert_eq!(other_driver.calls.load(Ordering::Relaxed), 0);
    drop(lease);
    assert_eq!(manager.status_for("alice").active_total, 0);
}

#[tokio::test]
async fn pending_driver_obeys_actual_tokio_timeout_not_future_display_deadline() {
    let (manager, driver) = fixture(Duration::from_secs(1), true);
    let lease = manager
        .try_acquire("alice", EbpfRuntimeBackend::Bpftool)
        .unwrap();
    manager
        .active()
        .get_mut(lease.runner_id())
        .unwrap()
        .deadline = UtcTimestamp::MAX;
    assert_eq!(
        manager.execute(&lease, request("alice")).await.err(),
        Some(RunnerExecutionError::Timeout)
    );
    assert_eq!(driver.calls.load(Ordering::Relaxed), 1);
    assert_eq!(lease.remaining(), Duration::ZERO);
    assert_eq!(manager.status_for("alice").active_total, 1);
    drop(lease);
    assert_eq!(manager.status_for("alice").active_total, 0);
}

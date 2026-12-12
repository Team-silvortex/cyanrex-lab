//! One owned worker and one replaceable snapshot. No subscriber runs on the network thread.
use super::{
    publish, validate, wall_time, MdnsAnnouncement, MdnsConfig, MdnsError, Mode, PresenceOutcome,
    Result, SECOND,
};
use crate::services::federation_discovery::lan::LanDiscoveredCandidate;
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Condvar, Mutex, MutexGuard,
    },
    thread::{Builder, JoinHandle},
    time::{Duration, Instant},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PresencePhase {
    Probing,
    Active,
    Stopping,
    Withdrawn,
    Conflict,
    Cancelled,
    Failed,
}

impl PresencePhase {
    pub fn is_terminal(self) -> bool {
        matches!(
            self,
            Self::Withdrawn | Self::Conflict | Self::Cancelled | Self::Failed
        )
    }
}

/// The latest local observation, never proof of identity or permission to connect.
/// Revisions start at one per watch. Consumers can miss intermediate revisions.
#[derive(Debug, Clone)]
pub struct PresenceSnapshot {
    pub revision: u64,
    pub phase: PresencePhase,
    pub candidates: Vec<LanDiscoveredCandidate>,
}

struct State {
    current: Arc<PresenceSnapshot>,
    stop_at: Option<Instant>,
}

pub(super) struct Shared {
    cancelled: AtomicBool,
    state: Mutex<State>,
    changed: Condvar,
}

impl Shared {
    fn new() -> Self {
        Self {
            cancelled: AtomicBool::new(false),
            state: Mutex::new(State {
                current: Arc::new(PresenceSnapshot {
                    revision: 1,
                    phase: PresencePhase::Probing,
                    candidates: Vec::new(),
                }),
                stop_at: None,
            }),
            changed: Condvar::new(),
        }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn update(
        &self,
        state: &mut State,
        phase: PresencePhase,
        candidates: Vec<LanDiscoveredCandidate>,
    ) {
        let previous = &state.current;
        if previous.phase.is_terminal()
            || (previous.phase == phase && previous.candidates == candidates)
        {
            return;
        }
        state.current = Arc::new(PresenceSnapshot {
            revision: previous.revision + 1,
            phase,
            candidates,
        });
        self.changed.notify_all();
    }

    pub(super) fn active(&self, candidates: Vec<LanDiscoveredCandidate>) {
        let mut state = self.lock();
        if state.stop_at.is_none() {
            self.update(&mut state, PresencePhase::Active, candidates);
        }
    }

    pub(super) fn stop_at(&self) -> Option<Instant> {
        self.lock().stop_at
    }

    fn stop(&self, abort: bool) {
        let mut state = self.lock();
        if state.current.phase.is_terminal() {
            return;
        }
        if abort {
            self.cancelled.store(true, Ordering::Release);
        }
        state.stop_at.get_or_insert_with(Instant::now);
        self.update(&mut state, PresencePhase::Stopping, Vec::new());
    }

    fn finish(&self, result: &Result<PresenceOutcome>) {
        let phase = match result {
            Ok(PresenceOutcome::Withdrawn { .. }) => PresencePhase::Withdrawn,
            Ok(_) => PresencePhase::Conflict,
            Err(MdnsError::Cancelled) => PresencePhase::Cancelled,
            Err(_) => PresencePhase::Failed,
        };
        self.update(&mut self.lock(), phase, Vec::new());
    }
}

/// Explicit, finite LAN presence. The owner must keep this handle for the whole run.
/// Dropping it cancels and joins the worker. There is no renewal or automatic restart.
#[must_use = "dropping the watch immediately cancels it"]
pub struct PresenceWatch {
    shared: Arc<Shared>,
    worker: Option<JoinHandle<Result<PresenceOutcome>>>,
}

impl PresenceWatch {
    pub fn start(
        config: MdnsConfig,
        announcement: MdnsAnnouncement,
        duration: Duration,
    ) -> Result<Self> {
        Self::start_checked(config, announcement, duration, || true)
    }

    /// Validate synchronously, then check the worker's execution context before any
    /// interface lookup. The caller's one-time check must return promptly without
    /// waiting for this watch. Its runtime is also part of join/drop latency.
    pub fn start_checked(
        config: MdnsConfig,
        announcement: MdnsAnnouncement,
        duration: Duration,
        approve: impl FnOnce() -> bool + Send + 'static,
    ) -> Result<Self> {
        validate(
            &config,
            &announcement,
            duration,
            Mode::Presence,
            wall_time()?,
        )?;
        let shared = Arc::new(Shared::new());
        let task = shared.clone();
        let worker = Builder::new()
            .name("cyanrex-presence".into())
            .spawn(move || {
                let result = catch_unwind(AssertUnwindSafe(|| {
                    if !approve() {
                        return Err(MdnsError::WorkerRejected);
                    }
                    publish(
                        &config,
                        &announcement,
                        duration,
                        &task.cancelled,
                        Mode::Watch(&task),
                    )
                }))
                .unwrap_or(Err(MdnsError::WorkerUnavailable));
                // publish has released both channels, including on unwind.
                task.finish(&result);
                result
            })
            .map_err(|_| MdnsError::WorkerUnavailable)?;
        Ok(Self {
            shared,
            worker: Some(worker),
        })
    }

    pub fn snapshot(&self) -> PresenceSnapshot {
        let current = self.shared.lock().current.clone();
        (*current).clone()
    }

    /// Return immediately for a different revision or a terminal state. Otherwise
    /// wait at most one second. An unchanged revision indicates no change.
    pub fn wait_for_change(&self, after: u64, timeout: Duration) -> PresenceSnapshot {
        let (state, _) = self
            .shared
            .changed
            .wait_timeout_while(self.shared.lock(), timeout.min(SECOND), |state| {
                state.current.revision == after && !state.current.phase.is_terminal()
            })
            .unwrap_or_else(|e| e.into_inner());
        let current = state.current.clone();
        drop(state);
        (*current).clone()
    }

    /// Stop new publication and browsing. After a completed positive send,
    /// allow one paced goodbye if all original checks still pass.
    pub fn request_stop(&self) {
        self.shared.stop(false);
    }

    /// Cancel without scheduling a goodbye. Cannot recall an in-flight send.
    pub fn cancel(&self) {
        self.shared.stop(true);
    }

    /// Wait for completion. Only Withdrawn carries a historical final snapshot.
    pub fn join(mut self) -> Result<PresenceOutcome> {
        self.worker
            .take()
            .ok_or(MdnsError::Closed)?
            .join()
            .map_err(|_| MdnsError::WorkerUnavailable)?
    }
}

impl Drop for PresenceWatch {
    fn drop(&mut self) {
        if let Some(worker) = self.worker.take() {
            self.cancel();
            let _ = worker.join();
        }
    }
}

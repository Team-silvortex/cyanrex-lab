//! Only the caller writes stdout. A blocked pipe cannot hold the worker's snapshot lock.
use super::{probe_arguments, watch_output};
use cyanrex_engine::{
    platform_host::prepare_platform_process,
    services::federation_mdns::{
        MdnsError, PresenceOutcome, PresencePhase, PresenceSnapshot, PresenceWatch,
    },
};
use std::{
    io::Write,
    sync::Arc,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

type Failure = (i32, &'static str);
const UNSAFE_PROCESS: Failure = (77, "watch process check failed; stream not confirmed");
const INVALID: Failure = (64, "watch input rejected; stream not confirmed");
const OWNER_LOST: Failure = (74, "watch owner unavailable; stream not confirmed");

fn watch_error(error: MdnsError) -> Failure {
    match error {
        MdnsError::InvalidConfig => INVALID,
        MdnsError::WorkerRejected => UNSAFE_PROCESS,
        _ => (74, "LAN watch failed; stream not confirmed"),
    }
}

pub fn run(options: probe_arguments::Options, duration: Duration) -> Result<(), Failure> {
    let mut stdout = std::io::stdout().lock();
    run_controlled(
        options,
        duration,
        Duration::from_secs(1),
        || Ok(false),
        |bytes| {
            stdout.write_all(bytes)?;
            stdout.flush()
        },
    )
}

/// The standalone CLI has no control input. The desktop worker additionally checks
/// its private owner pipe before opening the network and at every bounded wait.
pub(super) fn run_controlled(
    options: probe_arguments::Options,
    duration: Duration,
    wait: Duration,
    stop_requested: fn() -> Result<bool, ()>,
    mut write_line: impl FnMut(&[u8]) -> std::io::Result<()>,
) -> Result<(), Failure> {
    let checked =
        Arc::new(prepare_platform_process(&options.identity).map_err(|_| UNSAFE_PROCESS)?);
    checked
        .verify_before_runtime()
        .map_err(|_| UNSAFE_PROCESS)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| (74, "watch clock unavailable; stream not confirmed"))?
        .as_secs();
    let announcement = options.prepare_at(now).map_err(|_| INVALID)?;
    if stop_requested() != Ok(false) {
        return Err(OWNER_LOST);
    }
    let worker = Arc::clone(&checked);
    let watch = PresenceWatch::start_checked(options.config, announcement, duration, move || {
        worker.verify_current_thread().is_ok() && stop_requested() == Ok(false)
    })
    .map_err(watch_error)?;

    let mut emit = |snapshot: &PresenceSnapshot, outcome: Option<&PresenceOutcome>| {
        checked
            .verify_current_thread()
            .map_err(|_| UNSAFE_PROCESS)?;
        let bytes = watch_output::encode(snapshot, outcome)
            .map_err(|_| (74, "watch output rejected; stream not confirmed"))?;
        checked
            .verify_current_thread()
            .map_err(|_| UNSAFE_PROCESS)?;
        if stop_requested().map_err(|_| OWNER_LOST)?
            && matches!(
                snapshot.phase,
                PresencePhase::Probing | PresencePhase::Active
            )
        {
            return Ok(());
        }
        write_line(&bytes).map_err(|_| (74, "watch output failed; stream not confirmed"))
    };
    // An early return drops the watch, cancelling and joining the worker before main exits.
    let terminal = watch_output::updates(
        watch.snapshot(),
        |after| {
            match stop_requested() {
                Ok(false) => {}
                Ok(true) => watch.request_stop(),
                Err(()) => watch.cancel(),
            }
            watch.wait_for_change(after, wait)
        },
        |snapshot| emit(snapshot, None),
    )?;
    let outcome = watch.join().map_err(|error| {
        if error == MdnsError::WorkerRejected && stop_requested() != Ok(false) {
            OWNER_LOST
        } else {
            watch_error(error)
        }
    })?;
    emit(&terminal, Some(&outcome))
}

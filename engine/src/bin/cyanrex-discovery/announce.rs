//! Finite publication modes share the same bounded declaration and duration checks.
#[path = "duration.rs"]
mod duration;

use super::{announce_output, presence_output, probe_arguments};
use cyanrex_engine::{
    platform_host::prepare_platform_process,
    services::federation_mdns::{
        announce_once, presence_once, AnnouncementOutcome, MdnsError, PresenceOutcome,
    },
};
use std::{
    ffi::{OsStr, OsString},
    sync::atomic::AtomicBool,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Copy)]
pub enum Mode {
    Announce,
    Presence,
}

impl Mode {
    pub fn from_arg(name: &OsStr) -> Option<Self> {
        match name.to_str()? {
            "announce-lan" => Some(Self::Announce),
            "presence-lan" => Some(Self::Presence),
            _ => None,
        }
    }
}

enum Observation {
    Announcement(AnnouncementOutcome),
    Presence(PresenceOutcome),
}

pub fn parse(
    mode: Mode,
    args: impl IntoIterator<Item = OsString>,
) -> Result<(probe_arguments::Options, Duration), ()> {
    let (command, durations) = match mode {
        Mode::Announce => ("announce-lan", 3..=30),
        Mode::Presence => ("presence-lan", duration::PRESENCE_SECONDS),
    };
    duration::parse_duration(args, command, durations)
}

pub use duration::parse_watch;

pub fn run(
    mode: Mode,
    options: probe_arguments::Options,
    duration: Duration,
) -> Result<Vec<u8>, (i32, &'static str)> {
    let unsafe_process = (77, "announcement process check failed; no result emitted");
    let invalid = (64, "announcement input rejected; no result emitted");
    let checked = prepare_platform_process(&options.identity).map_err(|_| unsafe_process)?;
    checked
        .verify_before_runtime()
        .map_err(|_| unsafe_process)?;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| (74, "announcement clock unavailable; no result emitted"))?
        .as_secs();
    let announcement = options.prepare_at(now).map_err(|_| invalid)?;
    // As for probe-lan, normal signal termination closes descriptors without a success report.
    let cancelled = AtomicBool::new(false);
    let outcome = match mode {
        Mode::Announce => announce_once(&options.config, &announcement, duration, &cancelled)
            .map(Observation::Announcement),
        Mode::Presence => presence_once(&options.config, &announcement, duration, &cancelled)
            .map(Observation::Presence),
    }
    .map_err(|error| match error {
        MdnsError::InvalidConfig => invalid,
        _ => (74, "LAN announcement failed; no result emitted"),
    })?;
    checked
        .verify_current_thread()
        .map_err(|_| unsafe_process)?;
    let bytes = match outcome {
        Observation::Announcement(local) => announce_output::encode(local),
        Observation::Presence(snapshot) => presence_output::encode(snapshot),
    }
    .map_err(|_| (74, "announcement output rejected; no result emitted"))?;
    checked
        .verify_current_thread()
        .map_err(|_| unsafe_process)?;
    Ok(bytes)
}

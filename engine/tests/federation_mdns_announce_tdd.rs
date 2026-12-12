//! Offline failures must precede interface lookup or any attempt to announce.
#![cfg(target_os = "linux")]
use cyanrex_engine::services::{
    federation_discovery::PeerAdvertisement,
    federation_mdns::{
        announce_once, presence_once, AnnouncementOutcome, MdnsAnnouncement, MdnsConfig, MdnsError,
        PresencePhase, PresenceSnapshot, PresenceWatch,
    },
};
use std::{
    sync::atomic::AtomicBool,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

fn declaration(ttl: u32, lease: u64) -> MdnsAnnouncement {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs();
    let raw = serde_json::json!({
        "schema_version": 1, "node_fingerprint": "a".repeat(64),
        "authority_id": "8b075b0b-8118-4c37-9224-337ba22f40c6",
        "protocol": {"min": 1, "max": 2},
        "offered_capabilities": [], "required_capabilities": [],
        "issued_at": now - 1, "expires_at": now + lease,
        "hints": [{"kind": "direct", "address": "10.23.0.1:4433"}]
    });
    let ad = PeerAdvertisement::parse(&serde_json::to_vec(&raw).unwrap()).unwrap();
    MdnsAnnouncement::new(
        "demo",
        "demo-host",
        "10.23.0.1:4433".parse().unwrap(),
        &ad,
        now,
        ttl,
    )
    .unwrap()
}

fn run(
    timeout: Duration,
    duration: Duration,
    ttl: u32,
    lease: u64,
    source: &str,
    cancelled: bool,
) -> Result<AnnouncementOutcome, MdnsError> {
    let declaration = declaration(ttl, lease);
    let config = MdnsConfig::new("no-such-lan", source.parse().unwrap(), timeout).unwrap();
    announce_once(&config, &declaration, duration, &AtomicBool::new(cancelled))
}

const LOCAL: &str = "10.23.0.1";
const PROBE: Duration = Duration::from_secs(2);
const ACTIVE: Duration = Duration::from_secs(3);

fn first_change(watch: &PresenceWatch, after: u64) -> PresenceSnapshot {
    let deadline = Instant::now() + PROBE;
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        assert!(!remaining.is_zero(), "no change from revision {after}");
        let snapshot = watch.wait_for_change(after, remaining);
        if snapshot.revision != after || snapshot.phase.is_terminal() {
            return snapshot;
        }
    }
}

#[test]
fn a_watch_requires_approval_on_its_own_worker_before_interface_lookup() {
    let caller = std::thread::current().id();
    let config = MdnsConfig::new("no-such-lan", LOCAL.parse().unwrap(), PROBE).unwrap();
    let watch = PresenceWatch::start_checked(config, declaration(30, 60), 2 * PROBE, move || {
        assert_ne!(std::thread::current().id(), caller);
        false
    })
    .unwrap();
    let failed = first_change(&watch, 1);
    assert_eq!(failed.phase, PresencePhase::Failed);
    assert!(failed.phase.is_terminal() && failed.candidates.is_empty());
    watch.request_stop();
    watch.cancel();
    assert_eq!(watch.snapshot().revision, failed.revision);
    assert!(matches!(watch.join(), Err(MdnsError::WorkerRejected)));
}

#[test]
fn a_worker_unwind_publishes_a_terminal_failure_and_a_fixed_error() {
    let config = MdnsConfig::new("no-such-lan", LOCAL.parse().unwrap(), PROBE).unwrap();
    let watch = PresenceWatch::start_checked(config, declaration(30, 60), 2 * PROBE, || {
        panic!("synthetic worker failure")
    })
    .unwrap();
    let failed = first_change(&watch, 1);
    assert_eq!(failed.phase, PresencePhase::Failed);
    assert!(failed.candidates.is_empty());
    let same = watch.wait_for_change(failed.revision, Duration::ZERO);
    assert_eq!(same.phase, PresencePhase::Failed);
    assert_eq!(same.revision, failed.revision);
    assert!(matches!(watch.join(), Err(MdnsError::WorkerUnavailable)));
}

#[test]
fn a_stop_before_probing_is_silent_and_cannot_restart_the_worker() {
    let (release, wait) = std::sync::mpsc::channel();
    let config = MdnsConfig::new("no-such-lan", LOCAL.parse().unwrap(), PROBE).unwrap();
    let watch = PresenceWatch::start_checked(config, declaration(30, 60), 2 * PROBE, move || {
        wait.recv_timeout(PROBE).is_ok()
    })
    .unwrap();
    let initial = watch.snapshot();
    assert_eq!(initial.phase, PresencePhase::Probing);
    assert_eq!(
        watch
            .wait_for_change(initial.revision, Duration::ZERO)
            .revision,
        initial.revision
    );
    watch.request_stop();
    watch.request_stop();
    let stopping = watch.snapshot();
    assert_eq!(stopping.phase, PresencePhase::Stopping);
    assert_eq!(stopping.revision, initial.revision + 1);
    release.send(()).unwrap();
    let final_view = first_change(&watch, stopping.revision);
    assert_eq!(final_view.phase, PresencePhase::Cancelled);
    assert!(matches!(watch.join(), Err(MdnsError::Cancelled)));
}

#[test]
fn combined_presence_has_its_own_duration_and_lease_requirements_before_opening() {
    let config = MdnsConfig::new("no-such-lan", LOCAL.parse().unwrap(), PROBE).unwrap();
    let second = Duration::from_secs(1);
    let tick = Duration::from_nanos(1);
    for (duration, ttl, lease) in [
        (4 * second - tick, 30, 60),
        (120 * second + tick, 120, 180),
        (Duration::MAX, 120, 180),
        (4 * second, 3, 60),
        (30 * second + tick, 30, 60),
        (4 * second, 30, 6),
        (120 * second, 120, 122),
    ] {
        let ad = declaration(ttl, lease);
        let result = presence_once(&config, &ad, duration, &AtomicBool::new(false));
        assert!(matches!(
            PresenceWatch::start(config.clone(), ad, duration),
            Err(MdnsError::InvalidConfig)
        ));
        assert!(
            matches!(result, Err(MdnsError::InvalidConfig)),
            "{duration:?}"
        );
    }
    for duration in [Duration::ZERO, 4 * second, 120 * second, Duration::MAX] {
        let result = presence_once(
            &config,
            &declaration(120, 180),
            duration,
            &AtomicBool::new(true),
        );
        assert!(matches!(result, Err(MdnsError::Cancelled)));
    }
}

#[test]
fn cancelled_before_start_does_not_touch_an_interface_even_for_invalid_durations() {
    for duration in [Duration::ZERO, ACTIVE, Duration::MAX] {
        assert_eq!(
            run(PROBE, duration, 30, 60, LOCAL, true),
            Err(MdnsError::Cancelled)
        );
    }
}

#[test]
fn active_duration_is_bounded_independently_of_the_probe_timeout() {
    for duration in [
        Duration::ZERO,
        ACTIVE - Duration::from_nanos(1),
        Duration::from_secs(30) + Duration::from_nanos(1),
        Duration::MAX,
    ] {
        assert_eq!(
            run(PROBE, duration, 60, 90, LOCAL, false),
            Err(MdnsError::InvalidConfig)
        );
    }
    for timeout in [Duration::from_millis(999), Duration::from_millis(2001)] {
        assert_eq!(
            run(timeout, ACTIVE, 30, 60, LOCAL, false),
            Err(MdnsError::InvalidConfig)
        );
    }
}

#[test]
fn declaration_must_match_the_interface_address_and_cover_the_whole_attempt() {
    assert_eq!(
        run(PROBE, ACTIVE, 30, 60, "10.23.0.2", false),
        Err(MdnsError::InvalidConfig)
    );
    assert_eq!(
        run(PROBE, ACTIVE, 2, 60, LOCAL, false),
        Err(MdnsError::InvalidConfig)
    );
    assert_eq!(
        run(PROBE, ACTIVE + Duration::from_nanos(1), 3, 60, LOCAL, false),
        Err(MdnsError::InvalidConfig)
    );
    assert_eq!(
        run(PROBE, ACTIVE, 30, 5, LOCAL, false),
        Err(MdnsError::InvalidConfig)
    );
}

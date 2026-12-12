//! Managed presence is only exercised inside the same disconnected publication fixture.
use super::{
    presence::{assert_live, peer, withdrawn},
    *,
};
use cyanrex_engine::services::federation_mdns::{
    PresenceOutcome, PresencePhase, PresenceSnapshot, PresenceWatch,
};

fn start(now: u64) -> PresenceWatch {
    PresenceWatch::start(config(), stable_declaration(now), LIVE).unwrap()
}

fn next(watch: &PresenceWatch, revision: u64, phase: PresencePhase) -> PresenceSnapshot {
    let deadline = Instant::now() + Duration::from_secs(2);
    let update = loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        assert!(!remaining.is_zero(), "no change from revision {revision}");
        let snapshot = watch.wait_for_change(revision, remaining);
        if snapshot.revision != revision || snapshot.phase.is_terminal() {
            break snapshot;
        }
    };
    assert!(update.revision > revision);
    assert_eq!(update.phase, phase);
    update
}

fn active(watch: &PresenceWatch) -> PresenceSnapshot {
    let snapshot = watch.snapshot();
    let active = match snapshot.phase {
        PresencePhase::Probing => next(watch, snapshot.revision, PresencePhase::Active),
        PresencePhase::Active => snapshot,
        phase => panic!("unexpected phase after first announcement: {phase:?}"),
    };
    assert!(active.candidates.is_empty());
    active
}

fn discover(watch: &PresenceWatch, now: u64) -> PresenceSnapshot {
    let empty = active(watch);
    send_multicast(&peer("live-peer", "c", 30, now).encode_at(now).unwrap());
    let live = next(watch, empty.revision, PresencePhase::Active);
    assert_live(&live.candidates);
    live
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn stop_during_probing_cancels_without_a_second_probe_or_goodbye() {
    publication_case(1, || {
        let now = wall();
        let capture = Capture::arm();
        let watch = start(now);
        capture.expect(&stable_declaration(now).encode_probe_at(now).unwrap());
        assert_eq!(watch.snapshot().phase, PresencePhase::Probing);
        watch.request_stop();
        assert!(matches!(watch.join(), Err(MdnsError::Cancelled)));
        assert_channels_closed();
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn a_conflict_during_the_stop_cooldown_suppresses_the_goodbye() {
    publication_case(4, || {
        let now = wall();
        let capture = Capture::arm();
        let watch = start(now);
        capture.expect_start(&stable_declaration(now), now);
        let first = active(&watch);
        watch.request_stop();
        let stopping = next(&watch, first.revision, PresencePhase::Stopping);
        let conflict = announcement("node-one", "host-one", "10.23.0.2", now);
        send_multicast(&conflict.encode_at(now).unwrap());
        let terminal = next(&watch, stopping.revision, PresencePhase::Conflict);
        assert!(terminal.candidates.is_empty());
        assert!(matches!(watch.join(), Ok(PresenceOutcome::Conflict)));
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn duplicate_keeps_revision_and_matching_withdrawal_clears_the_live_list() {
    publication_case(5, || {
        let now = wall();
        let local = stable_declaration(now);
        let capture = Capture::arm();
        let watch = start(now);
        let first = capture.expect_start(&local, now);
        let channels = channel_identities();
        let live = discover(&watch, now);
        let remote = peer("live-peer", "c", 30, now);
        send_multicast(&remote.encode_at(now).unwrap());
        let unchanged = watch.wait_for_change(live.revision, Duration::from_millis(150));
        assert_eq!(unchanged.revision, live.revision);
        assert_eq!(unchanged.phase, PresencePhase::Active);
        assert_live(&unchanged.candidates);
        send_multicast(&remote.encode_goodbye().unwrap());
        let gone = next(&watch, live.revision, PresencePhase::Active);
        assert_eq!(gone.revision, live.revision + 1);
        assert!(gone.candidates.is_empty());
        assert_live(&live.candidates);
        assert_eq!(channel_identities(), channels);

        // Stop during the first cooldown. No second positive, browse or query reply.
        watch.request_stop();
        let stopping = next(&watch, gone.revision, PresencePhase::Stopping);
        watch.request_stop();
        send_multicast(&browse_query());
        let end = capture.expect(&local.encode_goodbye().unwrap());
        assert!(end - first >= 1_000_000_000);
        let terminal = next(&watch, stopping.revision, PresencePhase::Withdrawn);
        assert!(terminal.candidates.is_empty());
        assert!(withdrawn(watch.join(), 0, 0).is_empty());
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn a_short_candidate_expires_without_new_packets_even_after_a_longer_repeat() {
    publication_case(6, || {
        let now = wall();
        let local = stable_declaration(now);
        let capture = Capture::arm();
        let watch = start(now);
        capture.expect_start(&local, now);
        let live = discover(&watch, now);
        send_multicast(&peer("short-peer", "d", 2, now).encode_at(now).unwrap());
        let both = next(&watch, live.revision, PresencePhase::Active);
        assert_eq!(both.candidates.len(), 2);
        assert!(both
            .candidates
            .iter()
            .any(|p| p.source().instance() == "short-peer"));
        send_multicast(&peer("short-peer", "d", 30, now).encode_at(now).unwrap());
        let second = capture.expect(&local.encode_at(now).unwrap());
        let expired = next(&watch, both.revision, PresencePhase::Active);
        assert_eq!(expired.revision, both.revision + 1);
        assert_live(&expired.candidates);
        watch.request_stop();
        let end = capture.expect(&local.encode_goodbye().unwrap());
        assert!(end - second >= 1_000_000_000);
        assert_live(&withdrawn(watch.join(), 0, 0));
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn early_stop_after_a_reply_measures_the_cooldown_from_that_reply() {
    publication_case(7, || {
        let now = wall();
        let local = stable_declaration(now);
        let capture = Capture::arm();
        let watch = start(now);
        let first = capture.expect_start(&local, now);
        let live = discover(&watch, now);
        capture.expect(&local.encode_at(now).unwrap());
        // Keep the cache populated so only the peer's question triggers a send.
        thread::sleep(Duration::from_millis(1100));
        let query = browse_query();
        let MdnsQueryResponse::Packet(packet) = local
            .prepare_query_response(&query, MDNS_PORT, true, wall())
            .unwrap()
        else {
            panic!("expected a local PTR response")
        };
        send_multicast(&query);
        let reply = capture.expect(&packet);
        watch.request_stop();
        let stopping = next(&watch, live.revision, PresencePhase::Stopping);
        let end = capture.expect(&local.encode_goodbye().unwrap());
        assert!(end - reply >= 1_000_000_000);
        assert!(end - first < 4_000_000_000, "ignored early stop");
        let terminal = next(&watch, stopping.revision, PresencePhase::Withdrawn);
        assert!(terminal.candidates.is_empty());
        assert_live(&withdrawn(watch.join(), 0, 1));
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn a_conflict_clears_the_active_watch_and_closes_both_channels_without_goodbye() {
    publication_case(4, || {
        let now = wall();
        let capture = Capture::arm();
        let watch = start(now);
        capture.expect_start(&stable_declaration(now), now);
        let channels = channel_identities();
        let live = discover(&watch, now);
        assert_eq!(channel_identities(), channels);
        let conflict = announcement("node-one", "host-one", "10.23.0.2", now);
        send_multicast(&conflict.encode_at(now).unwrap());
        let terminal = next(&watch, live.revision, PresencePhase::Conflict);
        assert!(terminal.candidates.is_empty());
        assert!(matches!(watch.join(), Ok(PresenceOutcome::Conflict)));
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn cancellation_overrides_pending_goodbye_and_clears_the_list() {
    publication_case(4, || {
        let now = wall();
        let capture = Capture::arm();
        let watch = start(now);
        capture.expect_start(&stable_declaration(now), now);
        let live = discover(&watch, now);
        watch.request_stop();
        let stopping = next(&watch, live.revision, PresencePhase::Stopping);
        let started = Instant::now();
        watch.cancel();
        let cancelled = next(&watch, stopping.revision, PresencePhase::Cancelled);
        assert!(cancelled.candidates.is_empty());
        assert!(matches!(watch.join(), Err(MdnsError::Cancelled)));
        assert!(started.elapsed() < Duration::from_secs(1));
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn dropping_an_active_watch_synchronously_closes_both_sockets_without_another_send() {
    publication_case(4, || {
        let now = wall();
        let capture = Capture::arm();
        let watch = start(now);
        capture.expect_start(&stable_declaration(now), now);
        let channels = channel_identities();
        discover(&watch, now);
        assert_eq!(channel_identities(), channels);
        let started = Instant::now();
        drop(watch);
        assert!(started.elapsed() < Duration::from_secs(1));
        // Check before even closing the peer-side capture, without waiting for a worker.
        assert_channels_closed();
    });
}

#[test]
#[ignore = "requires explicit --with-publication anonymous netns runner, never host LAN"]
fn a_slow_reader_does_not_block_browse_or_expiry_and_sees_only_the_latest_state() {
    publication_case(7, || {
        let now = wall();
        let local = stable_declaration(now);
        let capture = Capture::arm();
        let watch = start(now);
        let first = capture.expect_start(&local, now);
        let initial = active(&watch);
        let channels = channel_identities();
        let second = capture.expect(&local.encode_at(now).unwrap());
        assert!(second - first >= 1_000_000_000);
        let query = capture.expect(&browse_query());
        assert!(query - second >= 1_020_000_000);
        // No snapshot reads or acknowledgements while three candidate changes arrive.
        send_multicast(&peer("live-peer", "c", 30, now).encode_at(now).unwrap());
        let gone = peer("gone-peer", "d", 30, now);
        send_multicast(&gone.encode_at(now).unwrap());
        send_multicast(&gone.encode_goodbye().unwrap());
        assert_eq!(channel_identities(), channels);
        let end = capture.expect(&local.encode_goodbye().unwrap());
        assert!(end - first >= 4_000_000_000);

        // The peer may observe the packet just before the worker records completion.
        let mut terminal = watch.snapshot();
        let deadline = Instant::now() + Duration::from_secs(1);
        while matches!(
            terminal.phase,
            PresencePhase::Active | PresencePhase::Stopping
        ) {
            let remaining = deadline.saturating_duration_since(Instant::now());
            assert!(!remaining.is_zero(), "worker did not exit after withdrawal");
            terminal = watch.wait_for_change(terminal.revision, remaining);
        }
        assert_eq!(terminal.phase, PresencePhase::Withdrawn);
        assert!(terminal.candidates.is_empty());
        let latest = watch.wait_for_change(initial.revision, Duration::ZERO);
        assert_eq!(latest.revision, terminal.revision);
        assert_eq!(latest.phase, PresencePhase::Withdrawn);
        assert!(latest.candidates.is_empty());
        assert_live(&withdrawn(watch.join(), 1, 0));
    });
}

//! Frozen packets and caller-sampled clocks only.
use super::*;
use cyanrex_engine::services::federation_mdns::{
    MdnsPublicationPlan, PublicationStep, ResponseConflictObservation,
};
use std::time::Duration;

const START: Duration = Duration::from_secs(1000);
const SECOND: Duration = Duration::from_secs(1);
const TIMEOUT: Duration = Duration::from_secs(2);
const ZERO: Duration = Duration::ZERO;
const NS: Duration = Duration::from_nanos(1);

fn plan(ad: &MdnsAnnouncement) -> MdnsPublicationPlan<'_> {
    ad.publication_plan(START, TIMEOUT).unwrap()
}

fn first(ad: &MdnsAnnouncement) -> MdnsPublicationPlan<'_> {
    let mut p = plan(ad);
    assert_eq!(
        p.poll(ZERO, START, false),
        Ok(PublicationStep::Announcement {
            ordinal: 1,
            bytes: ad.encode_at(1000).unwrap()
        })
    );
    p.record_completion(ZERO, START, false).unwrap();
    p
}

fn ready(ad: &MdnsAnnouncement) -> MdnsPublicationPlan<'_> {
    let mut p = first(ad);
    assert_eq!(
        p.poll(SECOND, START, false),
        Ok(PublicationStep::Announcement {
            ordinal: 2,
            bytes: ad.encode_at(1001).unwrap()
        })
    );
    p.record_completion(SECOND, START, false).unwrap();
    p
}

fn closed(p: &mut MdnsPublicationPlan<'_>) {
    assert_eq!(p.poll(ZERO, START, false), Err(MdnsError::Closed));
    assert_eq!(
        p.record_completion(ZERO, START, false),
        Err(MdnsError::Closed)
    );
    assert_eq!(
        p.prepare_query(&browse_query(), 5353, true, ZERO, START, false),
        Err(MdnsError::Closed)
    );
    assert_eq!(
        p.observe_response(&[], ZERO, START, false),
        Err(MdnsError::Closed)
    );
    assert_eq!(p.withdraw(ZERO, START, false), Err(MdnsError::Closed));
}

#[test]
fn startup_remains_bounded_and_declared_time_cannot_be_renewed() {
    let ad = announcement(100);
    for timeout in [TIMEOUT - NS, SECOND * 5 + NS] {
        assert!(matches!(
            ad.publication_plan(START, timeout),
            Err(MdnsError::InvalidConfig)
        ));
    }
    assert!(matches!(
        ad.publication_plan(START - NS, TIMEOUT),
        Err(MdnsError::ClockInvalid)
    ));
    assert!(ad.publication_plan(START + SECOND * 100, TIMEOUT).is_err());
}

#[test]
fn first_completion_enables_queries_and_sets_the_second_deadline() {
    let ad = announcement(100);
    let mut p = plan(&ad);
    let query = browse_query();
    assert_eq!(
        p.prepare_query(&query, 5353, true, ZERO, START, false),
        Ok(None)
    );
    p.poll(ZERO, START, false).unwrap();
    assert_eq!(
        p.prepare_query(&query, 5353, true, ZERO, START, false),
        Ok(None)
    );
    p.record_completion(SECOND / 2, START, false).unwrap();
    assert_eq!(
        p.poll(SECOND, START, false),
        Ok(PublicationStep::Wait(SECOND / 2))
    );
    assert_eq!(
        p.prepare_query(&query, 5353, true, SECOND, START, false),
        Ok(Some(MdnsQueryResponse::Packet(packet(&query, 1001))))
    );
    assert_eq!(
        p.poll(SECOND * 3 / 2 - NS, START, false),
        Ok(PublicationStep::Wait(NS))
    );
    assert!(matches!(
        p.poll(SECOND * 3 / 2, START, false),
        Ok(PublicationStep::Announcement { ordinal: 2, .. })
    ));
    p.record_completion(SECOND * 3 / 2, START, false).unwrap();
    for elapsed in [TIMEOUT, SECOND * 60] {
        assert_eq!(p.poll(elapsed, START, false), Ok(PublicationStep::Ready));
    }
    assert_eq!(
        p.withdraw(SECOND * 60, START, false),
        Ok(Some(ad.encode_goodbye().unwrap()))
    );
    closed(&mut p);
}

#[test]
fn withdrawal_requires_a_reported_completion_and_is_consumed_exactly_once() {
    let ad = announcement(100);
    for started in [false, true] {
        let mut p = plan(&ad);
        if started {
            p.poll(ZERO, START, false).unwrap();
        }
        assert_eq!(p.withdraw(ZERO, START, false), Ok(None));
        closed(&mut p);
    }
    let mut p = first(&ad);
    assert_eq!(
        p.withdraw(ZERO, START, false),
        Ok(Some(ad.encode_goodbye().unwrap()))
    );
    closed(&mut p);
}

#[test]
fn valid_conflict_stops_replies_and_announcements_without_a_goodbye() {
    let ad = announcement(100);
    let mut different = ad.encode_goodbye().unwrap();
    *different.last_mut().unwrap() ^= 1;
    let mut pending_first = plan(&ad);
    pending_first.poll(ZERO, START, false).unwrap();
    let mut pending_second = first(&ad);
    pending_second.poll(SECOND, START, false).unwrap();
    for mut p in [
        plan(&ad),
        pending_first,
        first(&ad),
        pending_second,
        ready(&ad),
    ] {
        assert_eq!(
            p.observe_response(&different, SECOND, START, false),
            Ok(ResponseConflictObservation::ConflictingRecord)
        );
        closed(&mut p);
    }
}

#[test]
fn echo_shared_records_and_a_malformed_tail_do_not_trigger_conflict() {
    let ad = announcement(100);
    let mut p = ready(&ad);
    let mut shared = local(12, 30);
    shared.data = name("other._cyanrex._udp.local.");
    let mut unrelated = query(&[], &[shared]);
    unrelated[2] = 0x84;
    for bytes in [
        ad.encode_at(1000).unwrap(),
        ad.encode_goodbye().unwrap(),
        unrelated,
    ] {
        assert_eq!(
            p.observe_response(&bytes, SECOND, START, false),
            Ok(ResponseConflictObservation::NoConflictingRecord)
        );
    }
    let mut malformed = ad.encode_at(1001).unwrap();
    *malformed.last_mut().unwrap() ^= 1;
    malformed.push(0);
    assert_eq!(
        p.observe_response(&malformed, SECOND, START, false),
        Err(MdnsError::InvalidPacket)
    );
    assert_eq!(p.poll(SECOND, START, false), Ok(PublicationStep::Ready));
}

#[test]
fn a_wall_jump_then_stall_also_bounds_wait_and_second_announcement() {
    let ad = announcement(100);
    let mut p = first(&ad);
    let wall = START + SECOND * 100 - SECOND / 2;
    assert_eq!(
        p.observe_response(&[], ZERO, wall, false),
        Err(MdnsError::InvalidPacket)
    );
    assert_eq!(
        p.poll(SECOND / 2 - NS, wall, false),
        Ok(PublicationStep::Wait(NS))
    );
    assert_eq!(
        p.poll(SECOND / 2, wall, false),
        Err(MdnsError::ClockInvalid)
    );
    closed(&mut p);

    let mut p = first(&ad);
    let wall = START + SECOND * 98;
    assert_eq!(
        p.prepare_query(&[], 5353, true, ZERO, wall, false),
        Err(MdnsError::InvalidPacket)
    );
    assert_eq!(
        p.poll(SECOND, wall, false),
        Ok(PublicationStep::Announcement {
            ordinal: 2,
            bytes: ad.encode_at(1099).unwrap()
        })
    );
    assert_eq!(
        p.record_completion(SECOND + NS, wall - NS, false),
        Err(MdnsError::ClockInvalid)
    );
    closed(&mut p);
}

#[test]
fn every_operation_observes_the_same_startup_timeout() {
    let ad = announcement(100);
    for op in 0..5 {
        let mut p = first(&ad);
        let err = match op {
            0 => p.poll(TIMEOUT, START, false).unwrap_err(),
            1 => p.record_completion(TIMEOUT, START, false).unwrap_err(),
            2 => p
                .prepare_query(&[], 5353, true, TIMEOUT, START, false)
                .unwrap_err(),
            3 => p.observe_response(&[], TIMEOUT, START, false).unwrap_err(),
            _ => p.withdraw(TIMEOUT, START, false).unwrap_err(),
        };
        assert_eq!(err, MdnsError::DeadlineExceeded);
        closed(&mut p);
    }
}

#[test]
fn cancellation_precedes_bad_clocks_and_never_prepares_withdrawal() {
    let ad = announcement(100);
    for op in 0..5 {
        let mut p = ready(&ad);
        let err = match op {
            0 => p.poll(ZERO, START, true).unwrap_err(),
            1 => p.record_completion(ZERO, START, true).unwrap_err(),
            2 => p
                .prepare_query(&[], 5353, true, ZERO, START, true)
                .unwrap_err(),
            3 => p.observe_response(&[], ZERO, START, true).unwrap_err(),
            _ => p.withdraw(ZERO, START, true).unwrap_err(),
        };
        assert_eq!(err, MdnsError::Cancelled);
        closed(&mut p);
    }
    let mut p = first(&ad);
    p.close();
    p.close();
    closed(&mut p);
}

#[test]
fn invalid_completion_or_reentry_is_terminal_even_if_a_reply_was_possible() {
    let ad = announcement(100);
    for mut p in [plan(&ad), first(&ad), ready(&ad)] {
        assert_eq!(
            p.record_completion(SECOND, START, false),
            Err(MdnsError::Closed)
        );
        closed(&mut p);
    }
    let mut p = first(&ad);
    p.poll(SECOND, START, false).unwrap();
    assert_eq!(p.poll(SECOND, START, false), Err(MdnsError::Closed));
    closed(&mut p);
}

#[test]
fn queries_keep_known_answer_suppression_and_context_after_startup() {
    let ad = announcement(100);
    let mut p = ready(&ad);
    let t = SECOND * 80;
    let known = query(&[(SERVICE, 12, 1)], &[local(12, 10)]);
    assert_eq!(
        p.prepare_query(&known, 5353, true, t, START, false),
        Ok(Some(MdnsQueryResponse::AllDirectAnswersSuppressed))
    );
    assert!(matches!(
        p.prepare_query(&browse_query(), 5354, true, t, START, false),
        Ok(Some(MdnsQueryResponse::RequiresContext(MdnsQueryContext {
            legacy_port: true,
            ..
        })))
    ));
    assert_eq!(
        p.prepare_query(&browse_query(), 5353, true, t, START, false),
        Ok(Some(MdnsQueryResponse::Packet(packet(
            &browse_query(),
            1080
        ))))
    );
    assert_eq!(
        p.observe_response(&[], t - NS, START, false),
        Err(MdnsError::ClockInvalid)
    );
    closed(&mut p);
}

#[test]
fn expiring_after_startup_never_reissues_or_prepares_a_stale_goodbye() {
    let ad = announcement(100);
    let mut p = ready(&ad);
    assert_eq!(
        p.withdraw(SECOND * 100, START, false),
        Err(MdnsError::ClockInvalid)
    );
    closed(&mut p);
}

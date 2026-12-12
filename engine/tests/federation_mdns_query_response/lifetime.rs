//! Local preparation only. All input and clock samples are synthetic.
use super::*;
use cyanrex_engine::services::{
    federation_discovery::DiscoveryError, federation_mdns::MdnsResponseLifetime,
};
use std::time::Duration;

const START: Duration = Duration::from_secs(1000);
const END: Duration = Duration::from_secs(1100);
const NS: Duration = Duration::from_nanos(1);

fn secs(n: u64) -> Duration {
    Duration::from_secs(n)
}

fn browse(
    lifetime: &mut MdnsResponseLifetime<'_>,
    elapsed: Duration,
    wall: Duration,
) -> Result<MdnsQueryResponse, MdnsError> {
    lifetime.prepare(&browse_query(), 5353, true, elapsed, wall, false)
}

fn assert_ttl(result: Result<MdnsQueryResponse, MdnsError>, ttl: u32) {
    let MdnsQueryResponse::Packet(bytes) = result.unwrap() else {
        panic!("expected a complete prepared response")
    };
    assert_eq!(
        inspect(&bytes),
        (expected(&[12], ttl), expected(&[33, 16, 1], ttl))
    );
}

#[test]
fn construction_checks_the_frozen_origin_and_original_expiry() {
    let ad = announcement(100);
    assert!(matches!(
        ad.response_lifetime(START - NS),
        Err(MdnsError::ClockInvalid)
    ));
    for wall in [END, END + NS, END + secs(1)] {
        assert!(matches!(
            ad.response_lifetime(wall),
            Err(MdnsError::RejectedAdvertisement(DiscoveryError::Expired))
        ));
    }
}

#[test]
fn close_is_local_idempotent_and_precedes_cancellation_and_bad_input() {
    let ad = announcement(100);
    let mut other = ad.response_lifetime(START).unwrap();
    for started in [false, true] {
        let mut lifetime = ad.response_lifetime(START).unwrap();
        if started {
            assert_ttl(browse(&mut lifetime, secs(1), START), 99);
        }
        lifetime.close();
        lifetime.close();
        assert_eq!(
            lifetime.prepare(&[], 0, false, secs(0), START - NS, true),
            Err(MdnsError::Closed)
        );
        assert_eq!(
            browse(&mut lifetime, secs(2), START),
            Err(MdnsError::Closed)
        );
    }
    assert_ttl(browse(&mut other, secs(0), START), 100);
    assert_eq!(
        ad.prepare_query_response(&browse_query(), 5353, true, 1000),
        prepare(&browse_query(), 1000)
    );
}

#[test]
fn cancellation_wins_over_expiry_and_invalid_input_and_cannot_be_cleared() {
    let ad = announcement(100);
    for started in [false, true] {
        let mut lifetime = ad.response_lifetime(START).unwrap();
        if started {
            assert_ttl(browse(&mut lifetime, secs(0), START), 100);
        }
        assert_eq!(
            lifetime.prepare(&[], 0, false, secs(100), END, true),
            Err(MdnsError::Cancelled)
        );
        assert_eq!(
            browse(&mut lifetime, secs(1), START),
            Err(MdnsError::Closed)
        );
    }
}

#[test]
fn either_clock_rolling_back_one_nanosecond_is_terminal() {
    let ad = announcement(100);
    for (elapsed, wall) in [
        (secs(1) - NS, START + secs(2)),
        (secs(2), START + secs(1) - NS),
    ] {
        let mut lifetime = ad.response_lifetime(START).unwrap();
        assert_ttl(browse(&mut lifetime, secs(1), START + secs(1)), 99);
        assert_eq!(
            browse(&mut lifetime, elapsed, wall),
            Err(MdnsError::ClockInvalid)
        );
        assert_eq!(
            browse(&mut lifetime, secs(3), START + secs(3)),
            Err(MdnsError::Closed)
        );
    }
}

#[test]
fn one_nanosecond_of_remaining_lifetime_is_neither_lost_nor_rounded_up() {
    let ad = announcement(100);
    for (elapsed, wall) in [(NS, END - NS), (secs(0), END)] {
        let mut lifetime = ad.response_lifetime(END - NS).unwrap();
        assert_ttl(browse(&mut lifetime, secs(0), END - NS), 1);
        assert_eq!(
            browse(&mut lifetime, elapsed, wall),
            Err(MdnsError::ClockInvalid)
        );
        assert_eq!(browse(&mut lifetime, elapsed, wall), Err(MdnsError::Closed));
    }
}

#[test]
fn wall_jump_advances_the_origin_for_subsequent_elapsed_deltas() {
    let ad = announcement(100);
    let mut lifetime = ad.response_lifetime(START).unwrap();
    let wall = END - secs(3) - NS;
    assert_ttl(browse(&mut lifetime, secs(5), wall), 4);
    assert_ttl(browse(&mut lifetime, secs(5), wall), 4);
    assert_ttl(browse(&mut lifetime, secs(5) + NS, wall), 3);
    assert_ttl(browse(&mut lifetime, secs(8), wall), 1);
    assert_eq!(
        browse(&mut lifetime, secs(8) + NS, wall),
        Err(MdnsError::ClockInvalid)
    );
    assert_eq!(browse(&mut lifetime, secs(9), wall), Err(MdnsError::Closed));
}

#[test]
fn suppression_uses_the_same_effective_second_as_record_ttls() {
    let ad = announcement(7);
    let mut lifetime = ad.response_lifetime(START).unwrap();
    let input = query(&[(SERVICE, 12, 1)], &[local(12, 2)]);
    assert_ttl(browse(&mut lifetime, secs(0), START), 7);
    let wall = END - secs(5);
    assert_ttl(
        lifetime.prepare(&input, 5353, true, secs(1), wall, false),
        5,
    );
    assert_eq!(
        lifetime.prepare(&input, 5353, true, secs(2), wall, false),
        Ok(MdnsQueryResponse::AllDirectAnswersSuppressed)
    );
    assert_ttl(browse(&mut lifetime, secs(2), wall), 4);
}

#[test]
fn rejection_consumes_the_clock_sample_but_only_rejects_one_request() {
    let ad = announcement(100);
    for (input, port, error) in [
        (vec![], 5353, MdnsError::InvalidPacket),
        (vec![0; 4097], 5353, MdnsError::TooLarge),
        (browse_query(), 0, MdnsError::InvalidConfig),
    ] {
        let mut lifetime = ad.response_lifetime(START).unwrap();
        let wall = END - secs(3);
        assert_eq!(
            lifetime.prepare(&input, port, true, secs(1), wall, false),
            Err(error)
        );
        assert_ttl(browse(&mut lifetime, secs(2), wall), 2);
        assert_eq!(
            lifetime.prepare(&input, port, true, secs(4), wall, false),
            Err(MdnsError::ClockInvalid)
        );
        assert_eq!(browse(&mut lifetime, secs(5), wall), Err(MdnsError::Closed));
    }
}

#[test]
fn unmatched_and_context_only_inputs_do_not_renew_or_close_the_lifetime() {
    let ad = announcement(100);
    let mut lifetime = ad.response_lifetime(START).unwrap();
    let input = query(&[("other.local.", 1, 1)], &[]);
    let wall = END - secs(3);
    assert_eq!(
        lifetime.prepare(&input, 5353, true, secs(1), wall, false),
        Ok(MdnsQueryResponse::NoMatchingQuestion)
    );
    assert_eq!(
        lifetime.prepare(&input, 53, false, secs(2), wall, false),
        Ok(MdnsQueryResponse::RequiresContext(MdnsQueryContext {
            legacy_port: true,
            direct_unicast: true,
            ..Default::default()
        }))
    );
    assert_ttl(browse(&mut lifetime, secs(3), wall), 1);
    assert_eq!(
        browse(&mut lifetime, secs(4), wall),
        Err(MdnsError::ClockInvalid)
    );
}

#[test]
fn oversized_clock_samples_close_without_wrapping() {
    let ad = announcement(100);
    for (elapsed, wall) in [(Duration::MAX, START), (secs(0), Duration::MAX)] {
        let mut lifetime = ad.response_lifetime(START).unwrap();
        assert_eq!(
            browse(&mut lifetime, elapsed, wall),
            Err(MdnsError::ClockInvalid)
        );
        assert_eq!(
            browse(&mut lifetime, secs(0), START),
            Err(MdnsError::Closed)
        );
    }
}

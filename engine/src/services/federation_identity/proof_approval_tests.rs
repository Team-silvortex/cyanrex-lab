use super::*;
use crate::services::federation_identity::{create_node_identity, tests::Fixture};
use std::time::Duration;

const VERIFIED: Duration = Duration::from_secs(1000);
const END: Duration = Duration::from_secs(1120);
const CODE: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

fn report(a: &Fixture, b: &Fixture) -> TlsPeerProof {
    TlsPeerProof(super::super::PeerKeyProof {
        local: storage::read(&a.0).unwrap(),
        peer: storage::read(&b.0).unwrap(),
        protocol: 3,
        comparison_code: CODE.to_owned(),
        verified_at: VERIFIED,
    })
}

fn nodes() -> (Fixture, Fixture) {
    let (a, b) = (Fixture::new(), Fixture::new());
    create_node_identity(&a.0).unwrap();
    create_node_identity(&b.0).unwrap();
    (a, b)
}

#[test]
fn saving_approval_cannot_start_another_clock_or_reserve_on_a_clock_rollback() {
    use crate::services::federation_identity::pairing::{PairingError, Pairings};
    let (a, b) = nodes();
    let proof = report(&a, &b);
    let empty = Pairings::initialize(&a.0, proof.local().fingerprint()).unwrap();
    let approval = MutualApproval(proof, Window::new(Duration::MAX, APPROVAL_LIFETIME));
    assert_eq!(empty.pair(&a.0, approval), Err(PairingError::Expired));
    assert_eq!(Pairings::read(&a.0).unwrap(), empty);
}

#[test]
fn holding_a_completed_proof_does_not_postpone_the_approval_deadline() {
    let (a, b) = nodes();
    let target = storage::read(&b.0).unwrap();
    for now in [
        VERIFIED - Duration::from_nanos(1),
        END,
        END + Duration::from_secs(1),
    ] {
        assert!(matches!(
            report(&a, &b).approve_with_clock(
                Path::new("unavailable"),
                target.fingerprint(),
                3,
                CODE,
                || Ok(now)
            ),
            Err(ProofError::Expired)
        ));
    }
}

#[test]
fn signature_is_withheld_when_storage_work_crosses_the_deadline_or_the_clock_fails() {
    let (a, b) = nodes();
    let target = storage::read(&b.0).unwrap();
    for last in [Ok(END), Err(ProofError::Expired), Ok(VERIFIED)] {
        let mut samples = [Ok(END - Duration::from_secs(1)), last].into_iter();
        let result = report(&a, &b).approve_with_clock(&a.0, target.fingerprint(), 3, CODE, || {
            samples.next().unwrap()
        });
        assert!(matches!(result, Err(ProofError::Expired)));
        assert!(samples.next().is_none());
    }
}

#[test]
fn signing_at_the_last_second_does_not_restart_the_peer_approval_window() {
    let (a, b) = nodes();
    let local = storage::read(&a.0).unwrap();
    let peer = storage::read(&b.0).unwrap();
    let (_, signature) = report(&b, &a)
        .approve_with_clock(&b.0, local.fingerprint(), 3, CODE, || Ok(VERIFIED))
        .unwrap();
    let late = END - Duration::from_secs(1);
    let waiting = || {
        report(&a, &b)
            .approve_with_clock(&a.0, peer.fingerprint(), 3, CODE, || Ok(late))
            .unwrap()
            .0
    };
    let last_tick = END - Duration::from_nanos(1);
    assert!(waiting()
        .verify_with_clock(&signature, || Ok(last_tick))
        .is_ok());
    for stale in [END, VERIFIED] {
        assert!(matches!(
            waiting().verify_with_clock(&signature, || Ok(stale)),
            Err(ProofError::Expired)
        ));
    }
    for after in [Ok(END), Ok(late), Err(ProofError::Expired)] {
        let mut samples = [Ok(last_tick), after].into_iter();
        assert!(matches!(
            waiting().verify_with_clock(&signature, || samples.next().unwrap()),
            Err(ProofError::Expired)
        ));
        assert!(samples.next().is_none());
    }
}

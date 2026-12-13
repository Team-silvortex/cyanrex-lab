use super::*;
use crate::services::federation_identity::{create_node_identity, tests::Fixture};

#[test]
fn one_window_includes_signing_and_verification_and_never_renews() {
    let start = Duration::from_secs(100);
    let mut window = Window::new(start, LIFETIME);
    window.observe(start).unwrap();
    window.observe(start + Duration::from_secs(20)).unwrap();
    window
        .observe(start + Duration::from_secs(30) - Duration::from_nanos(1))
        .unwrap();
    assert_eq!(
        window.observe(start + Duration::from_secs(30)),
        Err(ProofError::Expired)
    );
    let mut rollback = Window::new(start, LIFETIME);
    rollback.observe(start + Duration::from_secs(2)).unwrap();
    assert_eq!(
        rollback.observe(start + Duration::from_secs(1)),
        Err(ProofError::Expired)
    );
}

#[test]
fn deadline_crossed_during_key_use_or_verification_discards_even_valid_output() {
    let (a, b) = (Fixture::new(), Fixture::new());
    let local = create_node_identity(&a.0).unwrap();
    let remote = create_node_identity(&b.0).unwrap();
    let right = ProofChallenge::begin(&remote, local.fingerprint(), 3).unwrap();
    let left = ProofChallenge::begin(&local, remote.fingerprint(), 3).unwrap();
    let last = left.window.last;
    let end = left.window.started + Duration::from_secs(30);
    let mut samples = [last, last, end].into_iter().map(Ok);
    assert!(matches!(
        left.respond_with_clock(&a.0, right.as_bytes(), || samples.next().unwrap()),
        Err(ProofError::Expired)
    ));
    assert!(
        samples.next().is_none(),
        "must reach the check after signing"
    );
    let left = ProofChallenge::begin(&local, remote.fingerprint(), 3).unwrap();
    let frame = *left.as_bytes();
    let (pending, _) = left.respond(&a.0, right.as_bytes()).unwrap();
    let (_, signature) = right.respond(&b.0, &frame).unwrap();
    let mut samples = [
        pending.window.last,
        pending.window.started + Duration::from_secs(30),
    ]
    .into_iter()
    .map(Ok);
    assert!(matches!(
        pending.verify_with_clock(&signature, || samples.next().unwrap()),
        Err(ProofError::Expired)
    ));
    assert!(
        samples.next().is_none(),
        "must reach the check after verification"
    );
}

#[test]
fn approval_clock_is_anchored_to_the_last_successful_verification_sample() {
    let (a, b) = (Fixture::new(), Fixture::new());
    let local = create_node_identity(&a.0).unwrap();
    let remote = create_node_identity(&b.0).unwrap();
    let left = ProofChallenge::begin(&local, remote.fingerprint(), 3).unwrap();
    let right = ProofChallenge::begin(&remote, local.fingerprint(), 3).unwrap();
    let frame = *left.as_bytes();
    let (pending, _) = left.respond(&a.0, right.as_bytes()).unwrap();
    let (_, signature) = right.respond(&b.0, &frame).unwrap();
    let completed = pending.window.started + LIFETIME - Duration::from_nanos(1);
    let mut samples = [pending.window.last, completed].into_iter().map(Ok);
    let proof = pending
        .verify_with_clock(&signature, || samples.next().unwrap())
        .unwrap();
    assert_eq!(proof.verified_at, completed);
    assert!(samples.next().is_none());
}

#[test]
fn malformed_frames_and_zero_or_reflected_nonces_do_not_reach_storage() {
    let (a, b) = (Fixture::new(), Fixture::new());
    let local = create_node_identity(&a.0).unwrap();
    let remote = create_node_identity(&b.0).unwrap();
    let challenge = ProofChallenge::begin(&remote, local.fingerprint(), 1).unwrap();
    for mutation in 0..7 {
        let state = ProofChallenge::begin(&local, remote.fingerprint(), 1).unwrap();
        let mut frame = challenge.as_bytes().to_vec();
        match mutation {
            0 => frame.truncate(102),
            1 => frame.push(0),
            2 => frame[0] ^= 1,
            3 => frame[4] ^= 1,
            4 => frame[71..].fill(0),
            5 => frame[71..].copy_from_slice(&state.as_bytes()[71..]),
            _ => frame.clear(),
        }
        assert!(matches!(
            state.respond(Path::new("missing"), &frame),
            Err(ProofError::InvalidChallenge)
        ));
    }
}

#[test]
fn a_matching_fingerprint_alone_does_not_make_a_valid_public_key() {
    let a = Fixture::new();
    let local = create_node_identity(&a.0).unwrap();
    let mut identity = [0; 32];
    identity[0] = 1;
    for invalid in [identity, [0; 32], [0xff; 32]] {
        let remote = describe(invalid).unwrap();
        let state = ProofChallenge::begin(&local, remote.fingerprint(), 1).unwrap();
        let frame = encode(HEADER, &remote, local.fingerprint(), 1, &[11; 32]).unwrap();
        assert!(matches!(
            state.respond(Path::new("missing"), &frame),
            Err(ProofError::InvalidChallenge)
        ));
    }
}

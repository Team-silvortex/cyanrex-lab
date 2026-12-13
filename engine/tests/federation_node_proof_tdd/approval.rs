//! Each operator supplies the independently checked code from the *other* endpoint.
use super::{advance, finish, pair, start, Node, ProofError, TlsPeerProof, ALPN, TLS13};
use cyanrex_engine::services::federation_identity::{
    proof::tls::approval::{PendingApproval, APPROVAL_BYTES},
    NodeIdentityError,
};
use std::fs;

fn reports(a: &Node, b: &Node) -> (TlsPeerProof, TlsPeerProof) {
    let (client, server) = pair(&TLS13, Some(ALPN));
    let (left, offer_a) = start(client, a, b);
    let (right, offer_b) = start(server, b, a);
    let (left, response_a) = advance(left, &offer_b);
    let (right, response_b) = advance(right, &offer_a);
    (finish(left, &response_b), finish(right, &response_a))
}

fn approvals<'a>(
    a: &'a Node,
    b: &'a Node,
) -> (
    (PendingApproval<'a>, [u8; APPROVAL_BYTES]),
    (PendingApproval<'a>, [u8; APPROVAL_BYTES]),
) {
    let (left, right) = reports(a, b);
    let code_a = left.comparison_code().to_owned();
    let approved_a = left
        .approve(&a.dir, b.pin(), 3, right.comparison_code())
        .unwrap();
    let approved_b = right.approve(&b.dir, a.pin(), 3, &code_a).unwrap();
    (approved_a, approved_b)
}

#[test]
fn each_end_requires_the_other_signature_and_observes_the_same_pair_without_writing_records() {
    let (a, b) = (Node::new(), Node::new());
    let ((waiting_a, sig_a), (waiting_b, sig_b)) = approvals(&a, &b);
    assert_eq!(sig_a.len(), 64);
    assert!(sig_a != sig_b);
    let seen_by_a = waiting_a.verify(&sig_b).unwrap();
    let seen_by_b = waiting_b.verify(&sig_a).unwrap();
    assert_eq!(seen_by_a.local(), &a.identity);
    assert_eq!(seen_by_a.peer(), &b.identity);
    assert_eq!(seen_by_b.local(), &b.identity);
    assert_eq!(seen_by_b.peer(), &a.identity);
    assert_eq!(seen_by_a.protocol(), 3);
    assert_eq!(seen_by_a.comparison_code(), seen_by_b.comparison_code());
    for node in [a, b] {
        assert_eq!(fs::read_dir(&node.dir).unwrap().count(), 1);
    }
}

#[test]
fn approval_requires_exact_intent_before_opening_the_local_key() {
    let (a, b) = (Node::new(), Node::new());
    for case in 0..7 {
        let (left, right) = reports(&a, &b);
        let mut code = right.comparison_code().to_owned();
        let mut selected = b.pin();
        let mut protocol = 3;
        match case {
            0 => selected = a.pin(),
            1 => protocol = 2,
            2 => code.clear(),
            3 => code.truncate(63),
            4 => code.push(' '),
            5 => code.replace_range(..1, "A"),
            _ => code = reports(&a, &b).1.comparison_code().to_owned(),
        }
        assert!(matches!(
            left.approve(&a.dir.join("missing"), selected, protocol, &code),
            Err(ProofError::ConfirmationMismatch)
        ));
    }
}

#[test]
fn decline_is_local_and_a_missing_reply_never_counts_as_consent() {
    let (a, b) = (Node::new(), Node::new());
    let (left, right) = reports(&a, &b);
    let (waiting, _) = left
        .approve(&a.dir, b.pin(), 3, right.comparison_code())
        .unwrap();
    fs::rename(
        b.dir.join("node-identity-v1.pk8"),
        b.dir.join("unavailable"),
    )
    .unwrap();
    right.decline();
    assert_eq!(fs::read_dir(&b.dir).unwrap().count(), 1);
    assert!(matches!(
        waiting.verify(&[]),
        Err(ProofError::InvalidApproval)
    ));
}

#[test]
fn approval_cannot_be_reflected_modified_truncated_extended_or_replayed_between_rounds() {
    let (a, b) = (Node::new(), Node::new());
    for case in 0..5 {
        let ((left, sig_a), (_, sig_b)) = approvals(&a, &b);
        let mut wire = sig_b.to_vec();
        match case {
            0 => wire.copy_from_slice(&sig_a),
            1 => wire[0] ^= 1,
            2 => wire.truncate(63),
            3 => wire.push(0),
            _ => {
                let (_, (_, other)) = approvals(&a, &b);
                wire.copy_from_slice(&other);
            }
        }
        assert!(matches!(
            left.verify(&wire),
            Err(ProofError::InvalidApproval)
        ));
    }
}

#[test]
fn both_signing_and_accepting_peer_consent_recheck_local_identity() {
    let (a, b) = (Node::new(), Node::new());
    let (left, right) = reports(&a, &b);
    assert!(matches!(
        left.approve(&b.dir, b.pin(), 3, right.comparison_code()),
        Err(ProofError::Identity(NodeIdentityError::InvalidKey))
    ));
    let ((waiting, _), (_, sig_b)) = approvals(&a, &b);
    fs::rename(
        b.dir.join("node-identity-v1.pk8"),
        a.dir.join("node-identity-v1.pk8"),
    )
    .unwrap();
    assert!(matches!(
        waiting.verify(&sig_b),
        Err(ProofError::Identity(NodeIdentityError::InvalidKey))
    ));
}

#[test]
fn evidence_is_not_returned_if_storage_becomes_uncertain_while_waiting() {
    let (a, b) = (Node::new(), Node::new());
    let ((waiting, _), (_, sig_b)) = approvals(&a, &b);
    fs::write(a.dir.join("node-identity-v1.pending"), []).unwrap();
    assert!(matches!(
        waiting.verify(&sig_b),
        Err(ProofError::Identity(NodeIdentityError::StorageRejected))
    ));
}

#[path = "pairing.rs"]
mod pairing;

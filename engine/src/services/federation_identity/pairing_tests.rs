use super::super::storage;
use super::*;
use crate::services::federation_identity::{create_node_identity, tests::Fixture};
use std::{
    fs,
    os::unix::fs::{symlink, PermissionsExt},
};

fn fixture() -> (Fixture, Pairings) {
    let dir = Fixture::new();
    let local = create_node_identity(&dir.0).unwrap();
    let book = Pairings::initialize(&dir.0, local.fingerprint()).unwrap();
    (dir, book)
}

#[test]
fn damaged_or_missing_pairing_state_is_not_a_fresh_start_or_a_legacy_key() {
    for fault in 0..10 {
        let (dir, book) = fixture();
        let file = dir.0.join("node-pairings-v1.bin");
        let head = dir.0.join("node-pairings-v1.head");
        let original = fs::read(&file).unwrap();
        match fault {
            0 => fs::remove_file(&file).unwrap(),
            1 => fs::remove_file(&head).unwrap(),
            2 => fs::write(dir.0.join("node-pairings-v1.pending"), []).unwrap(),
            3 => fs::set_permissions(&file, fs::Permissions::from_mode(0o440)).unwrap(),
            4 => fs::hard_link(&file, dir.0.join("alias")).unwrap(),
            5 => {
                let other = dir.0.join("target");
                fs::rename(&file, &other).unwrap();
                symlink(other, &file).unwrap();
            }
            6 => fs::write(&head, [0; 32]).unwrap(),
            7 => fs::write(&head, []).unwrap(),
            8 => fs::write(dir.0.join("node-identity-v1.pending"), []).unwrap(),
            _ => {
                let mut forged = original;
                forged[0] ^= 1;
                fs::set_permissions(&file, fs::Permissions::from_mode(0o600)).unwrap();
                fs::write(&file, forged).unwrap();
                fs::set_permissions(&file, fs::Permissions::from_mode(0o400)).unwrap();
            }
        }
        assert!(Pairings::read(&dir.0).is_err(), "{fault}");
        assert!(Pairings::initialize(&dir.0, book.local().fingerprint()).is_err());
        assert!(book.rotate_local_key(&dir.0).is_err());
        assert!(storage::read(&dir.0).is_err());
    }
}

#[test]
fn restoring_only_the_old_snapshot_never_reenables_a_retired_local_key() {
    let (dir, before) = fixture();
    let file = dir.0.join("node-pairings-v1.bin");
    let backup = dir.0.join("old");
    fs::copy(&file, &backup).unwrap();
    let after = before.rotate_local_key(&dir.0).unwrap();
    assert_ne!(before.local(), after.local());
    fs::rename(backup, file).unwrap();
    assert!(Pairings::read(&dir.0).is_err());
    assert!(storage::read(&dir.0).is_err());
    assert!(before.rotate_local_key(&dir.0).is_err());
}

#[test]
fn full_history_still_allows_a_revocation_and_does_not_recycle_a_slot() {
    let (_dir, mut book) = fixture();
    for index in 0..MAX_PEERS {
        let mut bytes = [0; 32];
        bytes[..8].copy_from_slice(&(index as u64).to_be_bytes());
        book.add(super::super::describe(bytes).unwrap(), 3).unwrap();
    }
    let pin = book.peers()[0].identity().fingerprint().clone();
    book.retire(&pin, None).unwrap();
    assert_eq!(book.find(&pin).unwrap().state(), PeerState::Revoked);
    assert_eq!(
        book.add(super::super::describe([42; 32]).unwrap(), 3),
        Err(PairingError::Capacity)
    );
}

#[test]
fn exhausting_the_local_rotation_budget_keeps_the_last_generation_readable() {
    let (dir, mut book) = fixture();
    for generation in 1..=MAX_LOCAL_ROTATIONS {
        let previous = book.local().clone();
        book = book.rotate_local_key(&dir.0).unwrap();
        assert_eq!(book.retired_local_keys().last(), Some(&previous));
        assert_eq!(book.revision(), generation as u64);
    }
    assert_eq!(book.rotate_local_key(&dir.0), Err(PairingError::Capacity));
    assert_eq!(Pairings::read(&dir.0).unwrap(), book);
    assert_eq!(storage::read(&dir.0).unwrap(), *book.local());
}

#[test]
fn a_new_digest_cannot_confirm_a_snapshot_with_a_modified_signature() {
    use sha2::{Digest, Sha256};
    let (dir, _) = fixture();
    let file = dir.0.join("node-pairings-v1.bin");
    let mut bytes = fs::read(&file).unwrap();
    *bytes.last_mut().unwrap() ^= 1;
    fs::set_permissions(&file, fs::Permissions::from_mode(0o600)).unwrap();
    fs::write(&file, &bytes).unwrap();
    fs::set_permissions(&file, fs::Permissions::from_mode(0o400)).unwrap();
    fs::write(dir.0.join("node-pairings-v1.head"), Sha256::digest(bytes)).unwrap();
    assert_eq!(Pairings::read(&dir.0), Err(PairingError::Storage));
}

#[test]
fn restoring_both_metadata_files_cannot_hide_a_later_local_key() {
    let (dir, book) = fixture();
    let names = ["node-pairings-v1.bin", "node-pairings-v1.head"];
    for name in names {
        fs::copy(dir.0.join(name), dir.0.join(format!("{name}.old"))).unwrap();
    }
    book.rotate_local_key(&dir.0).unwrap();
    for name in names {
        fs::rename(dir.0.join(format!("{name}.old")), dir.0.join(name)).unwrap();
    }
    assert!(Pairings::read(&dir.0).is_err());
    assert!(storage::read(&dir.0).is_err());
}

#[test]
fn conflicting_locks_are_reported_separately_from_storage_failures() {
    use super::super::filesystem::{lock, open_directory};
    let (dir, book) = fixture();
    let held = open_directory(&dir.0).unwrap();
    lock(&held, true).unwrap();
    assert_eq!(book.rotate_local_key(&dir.0), Err(PairingError::Busy));
    assert_eq!(Pairings::read(&dir.0), Err(PairingError::Busy));
    drop(held);
    assert_eq!(Pairings::read(&dir.0), Ok(book));
}

#[test]
fn even_a_signed_snapshot_needs_distinct_keys_and_a_valid_forward_rotation_chain() {
    use super::super::{decode_key, public_identity};
    use ring::{rand::SystemRandom, signature::Ed25519KeyPair};
    let (dir, mut book) = fixture();
    let key = decode_key(&zeroize::Zeroizing::new(
        fs::read(dir.0.join("node-identity-v1.pk8")).unwrap(),
    ))
    .unwrap();
    for protocol in [3, 4, 5] {
        let generated = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        let pair = Ed25519KeyPair::from_pkcs8(generated.as_ref()).unwrap();
        book.add(public_identity(&pair).unwrap(), protocol).unwrap();
        book.advance().unwrap();
    }
    let pins: Vec<_> = book
        .peers
        .iter()
        .map(|p| p.identity.fingerprint().clone())
        .collect();
    book.retire(&pins[0], Some((&pins[1], 4))).unwrap();
    book.retire(&pins[1], Some((&pins[2], 5))).unwrap();
    book.retire(&pins[2], None).unwrap();
    book.advance().unwrap();
    let signed = |state: &Pairings| {
        let mut bytes = format::encode(state).unwrap();
        let signature = key.sign(&bytes);
        bytes.extend_from_slice(signature.as_ref());
        bytes
    };
    let original = signed(&book);
    assert_eq!(format::decode(&original), Ok(book.clone()));
    for end in 0..original.len() {
        assert!(format::decode(&original[..end]).is_err());
    }
    // Replacing the middle record leaves the first successor unresolved. That case
    // must fail at encoding, before there can even be a signed snapshot to decode.
    let mut dangling = book.clone();
    dangling.peers[1].identity = book.peers[2].identity.clone();
    assert_eq!(format::encode(&dangling), Err(PairingError::Storage));
    for case in 0..9 {
        let mut invalid = book.clone();
        match case {
            0 => invalid.peers[0].identity = book.local.clone(),
            1 => invalid.peers[0].identity = book.peers[2].identity.clone(),
            2 => invalid.peers[0].successor = None,
            3 => invalid.peers[0].successor = Some(pins[2].clone()),
            4 => invalid.peers[1].successor = Some(pins[0].clone()),
            5 => invalid.peers[2].state = PeerState::NeedsApproval,
            6 => invalid.peers[2].protocol = 1,
            7 => invalid.peers[0].protocol = 0,
            _ => invalid.revision = u64::MAX,
        }
        assert!(format::decode(&signed(&invalid)).is_err());
    }
}

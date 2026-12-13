use super::*;
use crate::services::federation_identity::{create_node_identity, tests::Fixture};
use std::fs;

fn identity() -> (Fixture, NodePublicIdentity) {
    let path = Fixture::new();
    let id = create_node_identity(&path.0).unwrap();
    (path, id)
}

#[test]
fn an_inherited_descriptor_cannot_extend_a_completed_operation_lock() {
    let (path, id) = identity();
    let book = Pairings::initialize(&path.0, id.fingerprint()).unwrap();
    for exclusive in [false, true] {
        let locked = open(&path.0, exclusive).unwrap();
        let inherited = locked.file.try_clone().unwrap();
        assert!(matches!(open(&path.0, true), Err(Error::Busy)));
        drop(locked);
        let next = open(&path.0, true).unwrap();
        assert_eq!(current(&next, &book).unwrap().book, book);
        drop(inherited);
        assert_eq!(Pairings::read(&path.0), Err(Error::Busy));
    }
}

#[test]
fn a_stranded_generation_is_not_a_legacy_identity_or_an_empty_directory() {
    for index in [1, 32] {
        let (path, id) = identity();
        fs::write(path.0.join(key_name(index).to_str().unwrap()), []).unwrap();
        assert!(super::super::read(&path.0).is_err());
        assert!(Pairings::initialize(&path.0, id.fingerprint()).is_err());
        fs::remove_file(path.0.join(KEY.to_str().unwrap())).unwrap();
        assert!(create_node_identity(&path.0).is_err());
        assert!(!path.0.join(KEY.to_str().unwrap()).exists());
    }
}

#[test]
fn replacement_of_the_signer_during_registry_readback_is_not_confirmed() {
    let (path, local) = identity();
    let dir = open(&path.0, true).unwrap();
    let result = publish_book(
        &dir,
        None,
        Pairings::empty(local, [1; 16]),
        None,
        || Ok(()),
        |stage| {
            if stage == Stage::ReadBack {
                let file = path.0.join(KEY.to_str().unwrap());
                let new = path.0.join("other");
                fs::copy(&file, &new)?;
                fs::rename(new, file)?;
            }
            Ok(())
        },
    );
    assert_eq!(result, Err(UNKNOWN));
}

#[test]
fn rotation_faults_retain_evidence_and_never_fall_back_to_an_old_signer() {
    for fault in [
        Stage::Reserved,
        Stage::KeySynced,
        Stage::SnapshotSynced,
        Stage::HeadSynced,
        Stage::Published,
        Stage::DirectorySynced,
        Stage::ReadBack,
    ] {
        let (path, local) = identity();
        let before = Pairings::initialize(&path.0, local.fingerprint()).unwrap();
        let mut next = before.clone();
        let bytes = generate_key().unwrap();
        let replacement = decode(&bytes).unwrap();
        next.replace_local(replacement.clone()).unwrap();
        next.advance().unwrap();
        let dir = open(&path.0, true).unwrap();
        let old = current(&dir, &before).unwrap();
        let result = publish_book(
            &dir,
            Some(&old),
            next.clone(),
            Some(&bytes),
            || Ok(()),
            |stage| {
                if stage == fault {
                    Err(rejected())
                } else {
                    Ok(())
                }
            },
        );
        drop(dir);
        assert_eq!(result, Err(UNKNOWN));
        assert!(before.rotate_local_key(&path.0).is_err());
        assert!(Pairings::initialize(&path.0, local.fingerprint()).is_err());
        if matches!(
            fault,
            Stage::Published | Stage::DirectorySynced | Stage::ReadBack
        ) {
            assert_eq!(Pairings::read(&path.0), Ok(next));
            assert_eq!(super::super::read(&path.0).unwrap(), replacement);
        } else {
            assert!(path.0.join(REGISTRY_PENDING.to_str().unwrap()).is_file());
            assert!(Pairings::read(&path.0).is_err());
            assert!(super::super::read(&path.0).is_err());
        }
    }
}

#[test]
fn expiry_before_reservation_is_clean_and_late_expiry_does_not_publish() {
    for cutoff in 1..=3 {
        let (path, local) = identity();
        let dir = open(&path.0, true).unwrap();
        let mut seen = 0;
        let result = publish_book(
            &dir,
            None,
            Pairings::empty(local, [7; 16]),
            None,
            || {
                seen += 1;
                if seen == cutoff {
                    Err(Error::Expired)
                } else {
                    Ok(())
                }
            },
            |_| Ok(()),
        );
        assert_eq!(seen, cutoff);
        assert_eq!(
            result,
            Err(if cutoff == 1 { Error::Expired } else { UNKNOWN })
        );
        assert!(!exists(&dir.file, REGISTRY).unwrap());
        assert_eq!(exists(&dir.file, REGISTRY_PENDING).unwrap(), cutoff > 1);
    }
}

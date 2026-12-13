use super::*;
use crate::services::federation_identity::tests::Fixture;
use std::{
    fs,
    os::unix::fs::{symlink, PermissionsExt},
};

fn present(path: &Path, name: &CStr) -> bool {
    fs::symlink_metadata(path.join(name.to_str().unwrap())).is_ok()
}

#[test]
fn every_post_reservation_fault_is_uncertain_and_preserves_evidence_without_retry() {
    for fault in [
        Stage::Reserved,
        Stage::Written,
        Stage::FileSynced,
        Stage::Published,
        Stage::DirectorySynced,
        Stage::ReadBack,
    ] {
        let fixture = Fixture::new();
        let result = create_inner(&fixture.0, |stage| {
            if stage == fault {
                Err(rejected())
            } else {
                Ok(())
            }
        });
        assert_eq!(result, Err(Error::UnconfirmedWrite));
        assert_eq!(create(&fixture.0), Err(Error::Occupied));
        let published = matches!(
            fault,
            Stage::Published | Stage::DirectorySynced | Stage::ReadBack
        );
        assert_eq!(present(&fixture.0, KEY), published);
        assert_eq!(present(&fixture.0, PENDING), !published);
        // A later read can observe an identity, but never changes the original unknown receipt.
        assert_eq!(read(&fixture.0).is_ok(), published);
    }
}

#[test]
fn a_target_created_before_publish_is_never_overwritten_and_pending_evidence_survives() {
    let fixture = Fixture::new();
    let result = create_inner(&fixture.0, |stage| {
        if stage == Stage::FileSynced {
            fs::write(
                fixture.0.join(KEY.to_str().unwrap()),
                b"synthetic-race-winner",
            )?;
        }
        Ok(())
    });
    assert_eq!(result, Err(Error::UnconfirmedWrite));
    assert!(fs::read(fixture.0.join(KEY.to_str().unwrap())).unwrap() == b"synthetic-race-winner");
    assert!(present(&fixture.0, PENDING));
    assert_eq!(create(&fixture.0), Err(Error::Occupied));
    assert!(read(&fixture.0).is_err());
}

#[test]
fn replacing_the_directory_never_publishes_into_the_new_path() {
    let fixture = Fixture::new();
    let path = fixture.0.join("original");
    fs::create_dir(&path).unwrap();
    fs::set_permissions(&path, Permissions::from_mode(0o700)).unwrap();
    let moved = fixture.0.join("moved");
    let result = create_inner(&path, |stage| {
        if stage == Stage::FileSynced {
            fs::rename(&path, &moved)?;
            fs::create_dir(&path)?;
            fs::set_permissions(&path, Permissions::from_mode(0o700))?;
        }
        Ok(())
    });
    assert_eq!(result, Err(Error::UnconfirmedWrite));
    assert_eq!(fs::read_dir(&path).unwrap().count(), 0);
    assert!(present(&moved, PENDING));
    assert!(!present(&moved, KEY));
}

#[test]
fn substituting_the_pending_inode_before_publish_cannot_create_a_confirmed_identity() {
    let fixture = Fixture::new();
    let result = create_inner(&fixture.0, |stage| {
        if stage == Stage::FileSynced {
            let pending = fixture.0.join(PENDING.to_str().unwrap());
            fs::rename(&pending, fixture.0.join("preserved-original"))?;
            symlink("absent", &pending)?;
        }
        Ok(())
    });
    assert_eq!(result, Err(Error::UnconfirmedWrite));
    assert!(present(&fixture.0, PENDING));
    assert!(!present(&fixture.0, KEY));
    assert!(fixture.0.join("preserved-original").is_file());
}

#[test]
fn a_changed_final_inode_after_readback_is_not_a_successful_write_receipt() {
    let fixture = Fixture::new();
    let result = create_inner(&fixture.0, |stage| {
        if stage == Stage::ReadBack {
            let key = fixture.0.join(KEY.to_str().unwrap());
            fs::rename(&key, fixture.0.join("preserved-original"))?;
            fs::write(&key, b"synthetic-substitute")?;
            fs::set_permissions(&key, Permissions::from_mode(0o400))?;
        }
        Ok(())
    });
    assert_eq!(result, Err(Error::UnconfirmedWrite));
    assert!(present(&fixture.0, KEY));
    assert!(fixture.0.join("preserved-original").is_file());
}

#[test]
fn same_inode_key_rewrite_after_readback_cannot_confirm_the_old_identity() {
    let fixture = Fixture::new();
    let other = Fixture::new();
    let other_identity = create(&other.0).unwrap();
    let other_bytes =
        zeroize::Zeroizing::new(fs::read(other.0.join(KEY.to_str().unwrap())).unwrap());
    let result = create_inner(&fixture.0, |stage| {
        if stage == Stage::ReadBack {
            let key = fixture.0.join(KEY.to_str().unwrap());
            fs::set_permissions(&key, Permissions::from_mode(0o600))?;
            fs::write(&key, &*other_bytes)?;
            fs::set_permissions(&key, Permissions::from_mode(0o400))?;
        }
        Ok(())
    });
    assert_eq!(result, Err(Error::UnconfirmedWrite));
    assert_eq!(read(&fixture.0).unwrap(), other_identity);
}

#[test]
fn another_initializer_cannot_overtake_the_final_pre_reservation_check() {
    let fixture = Fixture::new();
    let result = create_inner(&fixture.0, |stage| {
        if stage == Stage::BeforeReservation {
            assert_eq!(create(&fixture.0), Err(Error::Occupied));
            assert!(!present(&fixture.0, KEY));
            assert!(!present(&fixture.0, PENDING));
        }
        Ok(())
    });
    assert_eq!(result.unwrap(), read(&fixture.0).unwrap());
    assert!(!present(&fixture.0, PENDING));
}

#[test]
fn reads_fail_without_waiting_while_an_exclusive_directory_lock_is_held() {
    let fixture = Fixture::new();
    let identity = create(&fixture.0).unwrap();
    let directory = open_directory(&fixture.0).unwrap();
    lock(&directory, true).unwrap();
    assert_eq!(read(&fixture.0), Err(Error::StorageRejected));
    assert_eq!(create(&fixture.0), Err(Error::Occupied));
    assert!(!present(&fixture.0, PENDING));
    drop(directory);
    assert_eq!(read(&fixture.0).unwrap(), identity);
}

#[test]
fn shared_directory_locks_coexist_without_allowing_an_initializer_to_reserve() {
    let fixture = Fixture::new();
    let identity = create(&fixture.0).unwrap();
    let a = open_directory(&fixture.0).unwrap();
    let b = open_directory(&fixture.0).unwrap();
    lock(&a, false).unwrap();
    lock(&b, false).unwrap();
    assert_eq!(read(&fixture.0).unwrap(), identity);
    assert_eq!(create(&fixture.0), Err(Error::Occupied));
    assert!(!present(&fixture.0, PENDING));
}

#[test]
fn changing_the_visible_key_during_use_discards_the_result_under_the_shared_lock() {
    let fixture = Fixture::new();
    let identity = create(&fixture.0).unwrap();
    let key = fixture.0.join(KEY.to_str().unwrap());
    let replacement = fixture.0.join("replacement");
    fs::copy(&key, &replacement).unwrap();
    fs::set_permissions(&replacement, Permissions::from_mode(0o400)).unwrap();

    let result = with_stored_key(&fixture.0, |pair| {
        assert_eq!(public_identity(pair)?, identity);
        let directory = open_directory(&fixture.0).unwrap();
        assert_eq!(
            lock(&directory, true).unwrap_err().kind(),
            io::ErrorKind::WouldBlock
        );
        fs::rename(&replacement, &key).unwrap();
        Ok(())
    });
    assert_eq!(result, Err(Error::StorageRejected));
    // Even identical public metadata on a new inode must invalidate the previous operation.
    assert_eq!(read(&fixture.0).unwrap(), identity);
}

#[test]
fn pending_before_or_during_key_use_blocks_output_and_retains_evidence() {
    let fixture = Fixture::new();
    create(&fixture.0).unwrap();
    let result = with_stored_key(&fixture.0, |_| {
        fs::write(fixture.0.join(PENDING.to_str().unwrap()), b"pending").unwrap();
        Ok(())
    });
    assert_eq!(result, Err(Error::StorageRejected));
    let second: Result<()> = with_stored_key(&fixture.0, |_| panic!("unexpected key use"));
    assert_eq!(second, Err(Error::StorageRejected));
    assert!(present(&fixture.0, PENDING));
    assert!(present(&fixture.0, KEY));
}

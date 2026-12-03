#![cfg(target_os = "linux")]
//! Real local filesystem boundary only; no pairing, network or application storage.
use cyanrex_engine::services::federation_identity::{
    create_node_identity, read_node_identity, NodeIdentityError,
};
use std::{
    fs,
    os::unix::fs::{symlink, MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
};

const KEY: &str = "node-identity-v1.pk8";
const PENDING: &str = "node-identity-v1.pending";

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("cyanrex-node-test-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&path).unwrap();
        fs::set_permissions(&path, fs::Permissions::from_mode(0o700)).unwrap();
        Self(path)
    }
    fn path(&self) -> &Path {
        &self.0
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn creates_one_private_identity_and_reopens_the_exact_public_identity() {
    let fixture = Fixture::new();
    let created = create_node_identity(fixture.path()).unwrap();
    let reopened = read_node_identity(fixture.path()).unwrap();
    assert_eq!(created, reopened);
    assert_eq!(created.public_key().len(), 32);
    assert_eq!(created.fingerprint().as_str().len(), 64);
    let metadata = fs::metadata(fixture.0.join(KEY)).unwrap();
    assert_eq!(metadata.mode() & 0o7777, 0o400);
    assert_eq!(metadata.nlink(), 1);
    assert!(metadata.len() > 32 && metadata.len() <= 1024);
    assert!(!fixture.0.join(PENDING).exists());
    assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 1);
}

#[test]
fn different_nodes_have_different_os_random_keys() {
    let a = Fixture::new();
    let b = Fixture::new();
    let a = create_node_identity(a.path()).unwrap();
    let b = create_node_identity(b.path()).unwrap();
    assert_ne!(a.public_key(), b.public_key());
    assert_ne!(a.fingerprint(), b.fingerprint());
}

#[test]
fn existing_identity_is_never_overwritten_adopted_or_rotated_by_init() {
    let fixture = Fixture::new();
    let original = create_node_identity(fixture.path()).unwrap();
    let before = fs::metadata(fixture.0.join(KEY)).unwrap();
    let bytes = fs::read(fixture.0.join(KEY)).unwrap();
    assert_eq!(
        create_node_identity(fixture.path()),
        Err(NodeIdentityError::Occupied)
    );
    let after = fs::metadata(fixture.0.join(KEY)).unwrap();
    assert_eq!((before.dev(), before.ino()), (after.dev(), after.ino()));
    assert!(bytes == fs::read(fixture.0.join(KEY)).unwrap());
    assert_eq!(read_node_identity(fixture.path()).unwrap(), original);
    assert!(!fixture.0.join(PENDING).exists());
}

#[test]
fn reading_missing_storage_does_not_create_files_or_parent_directories() {
    let fixture = Fixture::new();
    assert!(read_node_identity(fixture.path()).is_err());
    let absent = fixture.0.join("absent");
    assert!(create_node_identity(&absent).is_err());
    assert!(read_node_identity(&absent).is_err());
    assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 0);
}

#[test]
fn shared_directory_or_any_symlink_component_is_rejected_without_writes() {
    let fixture = Fixture::new();
    fs::set_permissions(fixture.path(), fs::Permissions::from_mode(0o755)).unwrap();
    assert!(create_node_identity(fixture.path()).is_err());
    fs::set_permissions(fixture.path(), fs::Permissions::from_mode(0o700)).unwrap();
    symlink(fixture.path(), fixture.0.join("alias")).unwrap();
    assert!(create_node_identity(&fixture.0.join("alias")).is_err());
    fs::create_dir(fixture.0.join("child")).unwrap();
    fs::set_permissions(fixture.0.join("child"), fs::Permissions::from_mode(0o700)).unwrap();
    assert!(create_node_identity(&fixture.0.join("alias/child")).is_err());
    assert!(!fixture.0.join(KEY).exists());
    assert!(!fixture.0.join(PENDING).exists());
}

#[test]
fn pending_reservation_is_terminal_and_never_adopted_or_cleaned() {
    let fixture = Fixture::new();
    let pending = fixture.0.join(PENDING);
    fs::write(&pending, b"synthetic-interrupted-private-data").unwrap();
    fs::set_permissions(&pending, fs::Permissions::from_mode(0o400)).unwrap();
    assert_eq!(
        create_node_identity(fixture.path()),
        Err(NodeIdentityError::Occupied)
    );
    assert!(read_node_identity(fixture.path()).is_err());
    assert!(fs::read(&pending).unwrap() == b"synthetic-interrupted-private-data");
    assert!(!fixture.0.join(KEY).exists());
}

#[test]
fn malformed_or_unsafe_key_file_fails_closed_without_repair() {
    for mode in [0o600, 0o644, 0o440, 0o000] {
        let fixture = Fixture::new();
        create_node_identity(fixture.path()).unwrap();
        fs::set_permissions(fixture.0.join(KEY), fs::Permissions::from_mode(mode)).unwrap();
        assert!(read_node_identity(fixture.path()).is_err());
        assert_eq!(
            fs::metadata(fixture.0.join(KEY)).unwrap().mode() & 0o7777,
            mode
        );
    }
    let fixture = Fixture::new();
    create_node_identity(fixture.path()).unwrap();
    fs::set_permissions(fixture.0.join(KEY), fs::Permissions::from_mode(0o600)).unwrap();
    fs::write(fixture.0.join(KEY), b"synthetic-corruption").unwrap();
    fs::set_permissions(fixture.0.join(KEY), fs::Permissions::from_mode(0o400)).unwrap();
    assert!(read_node_identity(fixture.path()).is_err());
    assert_eq!(
        create_node_identity(fixture.path()),
        Err(NodeIdentityError::Occupied)
    );
    assert!(fs::read(fixture.0.join(KEY)).unwrap() == b"synthetic-corruption");
}

#[test]
fn hardlinks_symlinks_and_special_files_are_not_private_identity_files() {
    let fixture = Fixture::new();
    create_node_identity(fixture.path()).unwrap();
    fs::hard_link(fixture.0.join(KEY), fixture.0.join("other")).unwrap();
    assert!(read_node_identity(fixture.path()).is_err());
    let linked = Fixture::new();
    symlink(fixture.0.join(KEY), linked.0.join(KEY)).unwrap();
    assert!(read_node_identity(linked.path()).is_err());
    assert_eq!(
        create_node_identity(linked.path()),
        Err(NodeIdentityError::Occupied)
    );
    let directory = Fixture::new();
    fs::create_dir(directory.0.join(KEY)).unwrap();
    assert!(read_node_identity(directory.path()).is_err());
    assert_eq!(
        create_node_identity(directory.path()),
        Err(NodeIdentityError::Occupied)
    );
}

#[test]
fn concurrent_initializers_have_one_winner_not_two_successful_identities() {
    let fixture = Fixture::new();
    let path = fixture.0.clone();
    let barrier = std::sync::Arc::new(std::sync::Barrier::new(2));
    let other = barrier.clone();
    let thread = std::thread::spawn(move || {
        other.wait();
        create_node_identity(&path)
    });
    barrier.wait();
    let a = create_node_identity(fixture.path());
    let b = thread.join().unwrap();
    let (winner, loser) = if a.is_ok() { (a, b) } else { (b, a) };
    assert_eq!(loser, Err(NodeIdentityError::Occupied));
    assert_eq!(winner.unwrap(), read_node_identity(fixture.path()).unwrap());
}

#[test]
fn noncanonical_directory_spellings_are_rejected_without_normalization() {
    let fixture = Fixture::new();
    let directory = fixture.0.to_str().unwrap();
    for path in [
        String::new(),
        ".".into(),
        "/".into(),
        "relative".into(),
        format!("{directory}/"),
        format!("{directory}/."),
        format!("{directory}/child/.."),
        directory.replacen("/tmp/", "/tmp//", 1),
        format!("/{}", "a".repeat(4096)),
    ] {
        assert!(create_node_identity(Path::new(&path)).is_err());
        assert!(read_node_identity(Path::new(&path)).is_err());
    }
    assert_eq!(fs::read_dir(fixture.path()).unwrap().count(), 0);
}

#[test]
fn a_fifo_does_not_block_reading_or_get_replaced_by_initialization() {
    let fixture = Fixture::new();
    use std::{ffi::CString, os::unix::ffi::OsStrExt};
    let key = fixture.0.join(KEY);
    let name = CString::new(key.as_os_str().as_bytes()).unwrap();
    // SAFETY: the fixture path is a valid NUL-terminated string; creates only its own FIFO.
    assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o400) }, 0);
    assert!(read_node_identity(fixture.path()).is_err());
    assert_eq!(
        create_node_identity(fixture.path()),
        Err(NodeIdentityError::Occupied)
    );
    use std::os::unix::fs::FileTypeExt;
    assert!(fs::symlink_metadata(&key).unwrap().file_type().is_fifo());
}

#[test]
fn bounded_exact_private_envelopes_reject_truncation_and_trailing_bytes_on_disk() {
    for change in [0, 1, 2, 3] {
        let fixture = Fixture::new();
        create_node_identity(fixture.path()).unwrap();
        let key = fixture.0.join(KEY);
        let mut bytes = zeroize::Zeroizing::new(fs::read(&key).unwrap());
        match change {
            0 => bytes.clear(),
            1 => {
                bytes.pop();
            }
            2 => bytes.push(0),
            3 => bytes.resize(1025, 0),
            _ => unreachable!(),
        }
        fs::set_permissions(&key, fs::Permissions::from_mode(0o600)).unwrap();
        fs::write(&key, &*bytes).unwrap();
        fs::set_permissions(&key, fs::Permissions::from_mode(0o400)).unwrap();
        assert!(read_node_identity(fixture.path()).is_err());
        assert_eq!(
            create_node_identity(fixture.path()),
            Err(NodeIdentityError::Occupied)
        );
        assert!(fs::read(&key).unwrap() == *bytes);
        assert!(!fixture.0.join(PENDING).exists());
    }
}

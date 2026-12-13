use super::{
    decode, decode_key, filesystem::*, public_identity, NodeIdentityError as Error,
    NodePublicIdentity, Result, MAGIC, MAX_KEY_BYTES,
};
use ring::{rand::SystemRandom, signature::Ed25519KeyPair};
use std::{
    ffi::CStr,
    fs::{File, Permissions},
    io::{self, Read, Seek, Write},
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
};
use zeroize::Zeroizing;

#[path = "pairing_store.rs"]
pub(super) mod registry;

struct Directory {
    path: PathBuf,
    file: File,
    identity: DirectoryIdentity,
}

impl Drop for Directory {
    fn drop(&mut self) {
        // Another thread can spawn a child while we hold this lock. O_CLOEXEC closes
        // its copy only on exec. End our critical section even if a duplicate survives.
        unlock(&self.file);
    }
}

impl Directory {
    fn open(path: &Path) -> io::Result<Self> {
        let file = open_directory(path)?;
        let identity = DirectoryIdentity::of(&file.metadata()?);
        Ok(Self {
            path: path.to_owned(),
            file,
            identity,
        })
    }
    fn verify(&self) -> io::Result<()> {
        let visible = open_directory(&self.path)?;
        if DirectoryIdentity::of(&visible.metadata()?) != self.identity
            || DirectoryIdentity::of(&self.file.metadata()?) != self.identity
        {
            return Err(rejected());
        }
        Ok(())
    }
    fn verify_entry(&self, name: &CStr, original: &File, snapshot: &Snapshot) -> io::Result<()> {
        let visible = open_at(&self.file, name, libc::O_RDONLY, 0)?;
        if !snapshot.matches(&visible.metadata()?)? || !snapshot.matches(&original.metadata()?)? {
            return Err(rejected());
        }
        self.verify()
    }
    fn with_key<T>(&self, use_key: impl FnOnce(&Ed25519KeyPair) -> Result<T>) -> Result<T> {
        self.with_named_key(KEY, use_key)
    }
    fn with_named_key<T>(
        &self,
        name: &CStr,
        use_key: impl FnOnce(&Ed25519KeyPair) -> Result<T>,
    ) -> Result<T> {
        let operation = || {
            self.verify()?;
            let mut original = open_at(&self.file, name, libc::O_RDONLY, 0)?;
            let before = original.metadata()?;
            let snapshot = Snapshot::private(&before)?;
            let mut bytes = Zeroizing::new(Vec::with_capacity(MAX_KEY_BYTES + 1));
            (&mut original)
                .take(MAX_KEY_BYTES as u64 + 1)
                .read_to_end(&mut bytes)?;
            if bytes.len() as u64 != before.len() {
                return Err(rejected());
            }
            self.verify_entry(name, &original, &snapshot)?;
            Ok::<_, io::Error>((bytes, original, snapshot))
        };
        let (bytes, original, snapshot) = operation().map_err(|_| Error::StorageRejected)?;
        let result = use_key(&decode_key(&bytes)?)?;
        self.verify_entry(name, &original, &snapshot)
            .map_err(|_| Error::StorageRejected)?;
        Ok(result)
    }
}

// Keep the callback private to storage. Only publish results after the same descriptor,
// path and pending-state checks used for reading the local identity.
fn with_stored_key<T>(
    path: &Path,
    use_key: impl FnOnce(&Ed25519KeyPair) -> Result<T>,
) -> Result<T> {
    let directory = Directory::open(path).map_err(|_| Error::StorageRejected)?;
    lock(&directory.file, false).map_err(|_| Error::StorageRejected)?;
    if exists(&directory.file, PENDING).map_err(|_| Error::StorageRejected)? {
        return Err(Error::StorageRejected);
    }
    let result = registry::with_current_key(&directory, use_key)?;
    if exists(&directory.file, PENDING).map_err(|_| Error::StorageRejected)? {
        return Err(Error::StorageRejected);
    }
    directory.verify().map_err(|_| Error::StorageRejected)?;
    Ok(result)
}

pub(super) fn read(path: &Path) -> Result<NodePublicIdentity> {
    with_stored_key(path, public_identity)
}

pub(super) fn sign_proof(
    path: &Path,
    expected: &NodePublicIdentity,
    transcript: &super::proof::Transcript,
) -> Result<[u8; 64]> {
    with_stored_key(path, |pair| {
        if &public_identity(pair)? != expected {
            return Err(Error::InvalidKey);
        }
        pair.sign(transcript.as_bytes())
            .as_ref()
            .try_into()
            .map_err(|_| Error::InvalidKey)
    })
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Stage {
    BeforeReservation,
    Reserved,
    Written,
    FileSynced,
    Published,
    DirectorySynced,
    ReadBack,
}

pub(super) fn create(path: &Path) -> Result<NodePublicIdentity> {
    create_inner(path, |_| Ok(()))
}

fn create_inner(
    path: &Path,
    mut checkpoint: impl FnMut(Stage) -> io::Result<()>,
) -> Result<NodePublicIdentity> {
    let directory = Directory::open(path).map_err(|_| Error::StorageRejected)?;
    lock(&directory.file, true).map_err(|error| {
        if error.kind() == io::ErrorKind::WouldBlock {
            Error::Occupied
        } else {
            Error::StorageRejected
        }
    })?;
    for name in [KEY, PENDING, REGISTRY_PENDING, REGISTRY, HEAD] {
        if exists(&directory.file, name).map_err(|_| Error::StorageRejected)? {
            return Err(Error::Occupied);
        }
    }
    if registry::generation_present(&directory).map_err(|_| Error::StorageRejected)? {
        return Err(Error::Occupied);
    }
    let bytes = generate_key()?;
    let expected = decode(&bytes)?;
    directory.verify().map_err(|_| Error::StorageRejected)?;
    checkpoint(Stage::BeforeReservation).map_err(|_| Error::StorageRejected)?;
    let mut file = open_at(
        &directory.file,
        PENDING,
        libc::O_RDWR | libc::O_CREAT | libc::O_EXCL,
        0o600,
    )
    .map_err(|error| {
        if error.kind() == io::ErrorKind::AlreadyExists {
            Error::Occupied
        } else {
            Error::UnconfirmedWrite
        }
    })?;
    // No unlink, permission repair of old files, alternate path, adoption or retry after reservation.
    let mut operation = || -> io::Result<NodePublicIdentity> {
        checkpoint(Stage::Reserved)?;
        let created = file.metadata()?;
        if !created.is_file()
            || created.uid() != uid()
            || created.nlink() != 1
            || created.len() != 0
            || created.mode() & 0o7777 != 0o600
        {
            return Err(rejected());
        }
        directory.verify()?;
        file.write_all(&bytes)?;
        checkpoint(Stage::Written)?;
        file.set_permissions(Permissions::from_mode(0o400))?;
        file.sync_all()?;
        checkpoint(Stage::FileSynced)?;
        // Re-read the original private inode and verify its current path before publishing it.
        file.rewind()?;
        let snapshot = Snapshot::private(&file.metadata()?)?;
        let mut actual = Zeroizing::new(Vec::with_capacity(MAX_KEY_BYTES + 1));
        (&mut file)
            .take(MAX_KEY_BYTES as u64 + 1)
            .read_to_end(&mut actual)?;
        if *actual != *bytes {
            return Err(rejected());
        }
        directory.verify_entry(PENDING, &file, &snapshot)?;
        publish(&directory.file)?;
        checkpoint(Stage::Published)?;
        directory.file.sync_all()?;
        checkpoint(Stage::DirectorySynced)?;
        // Freeze the original inode's published state before readback, not a replacement snapshot
        // after the observation. Same-inode rewrites must not confirm the previous public identity.
        let final_snapshot = Snapshot::private(&file.metadata()?)?;
        let identity = directory
            .with_key(public_identity)
            .map_err(|_| rejected())?;
        checkpoint(Stage::ReadBack)?;
        directory.verify_entry(KEY, &file, &final_snapshot)?;
        if identity != expected || registry::generation_present(&directory)? {
            return Err(rejected());
        }
        for name in [PENDING, REGISTRY_PENDING, REGISTRY, HEAD] {
            if exists(&directory.file, name)? {
                return Err(rejected());
            }
        }
        directory.verify_entry(KEY, &file, &final_snapshot)?;
        Ok(identity)
    };
    operation().map_err(|_| Error::UnconfirmedWrite)
}

fn generate_key() -> Result<Zeroizing<Vec<u8>>> {
    let document = Ed25519KeyPair::generate_pkcs8(&SystemRandom::new())
        .map_err(|_| Error::GenerationFailed)?;
    let mut bytes = Zeroizing::new(Vec::with_capacity(MAX_KEY_BYTES));
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(document.as_ref());
    Ok(bytes)
}

#[cfg(test)]
#[path = "storage_tests.rs"]
mod tests;

//! One directory lock covers selection, snapshot comparison, mutation and readback.
//! A pending snapshot blocks legacy signing too. Every append commits to exactly one revision.
use super::{
    super::{
        pairing::{format, PairingError as Error, Pairings, Result, MAX_LOCAL_ROTATIONS},
        NodeFingerprint,
    },
    *,
};
use ring::rand::SecureRandom;
use sha2::{Digest, Sha256};
use std::{ffi::CString, io::SeekFrom};

const HEAD_LIMIT: u64 = (format::MAX_REVISION + 1) * 32;
const STORAGE: Error = Error::Storage;
const UNKNOWN: Error = Error::UnconfirmedWrite;

fn key_name(generation: usize) -> CString {
    if generation == 0 {
        return KEY.to_owned();
    }
    CString::new(format!("node-identity-v1-{generation}.pk8")).expect("numeric key name")
}

fn open(path: &Path, exclusive: bool) -> Result<Directory> {
    let dir = Directory::open(path).map_err(|_| STORAGE)?;
    lock(&dir.file, exclusive).map_err(|e| match e.kind() {
        io::ErrorKind::WouldBlock => Error::Busy,
        _ => STORAGE,
    })?;
    ready(&dir)?;
    Ok(dir)
}

fn ready(dir: &Directory) -> Result<()> {
    dir.verify().map_err(|_| STORAGE)?;
    for name in [PENDING, REGISTRY_PENDING] {
        if exists(&dir.file, name).map_err(|_| STORAGE)? {
            return Err(STORAGE);
        }
    }
    Ok(())
}

pub(super) fn generation_present(dir: &Directory) -> io::Result<bool> {
    for generation in 1..=MAX_LOCAL_ROTATIONS {
        if exists(&dir.file, &key_name(generation))? {
            return Ok(true);
        }
    }
    Ok(false)
}

fn initialized(dir: &Directory) -> Result<bool> {
    let present = exists(&dir.file, REGISTRY).map_err(|_| STORAGE)?;
    if present != exists(&dir.file, HEAD).map_err(|_| STORAGE)?
        || (!present && generation_present(dir).map_err(|_| STORAGE)?)
    {
        return Err(STORAGE);
    }
    Ok(present)
}

struct Held {
    file: File,
    stamp: Snapshot,
}

impl Held {
    fn open(dir: &Directory, name: &CStr, mode: u32, limit: u64) -> io::Result<Self> {
        let file = open_at(&dir.file, name, libc::O_RDONLY, 0)?;
        let stamp = Snapshot::bounded(&file.metadata()?, mode, limit)?;
        Ok(Self { file, stamp })
    }

    fn verify(&self, dir: &Directory, name: &CStr) -> io::Result<()> {
        dir.verify_entry(name, &self.file, &self.stamp)
    }
}

struct Loaded {
    book: Pairings,
    snapshot: Held,
    head: Held,
    signer: Held,
}

impl Loaded {
    fn load(dir: &Directory) -> Result<Self> {
        ready(dir)?;
        if !initialized(dir)? {
            return Err(Error::Uninitialized);
        }
        let mut snapshot =
            Held::open(dir, REGISTRY, 0o400, format::MAX_BYTES as u64).map_err(|_| STORAGE)?;
        let mut head = Held::open(dir, HEAD, 0o600, HEAD_LIMIT).map_err(|_| STORAGE)?;
        let mut bytes = Vec::new();
        (&mut snapshot.file)
            .take(format::MAX_BYTES as u64 + 1)
            .read_to_end(&mut bytes)
            .map_err(|_| STORAGE)?;
        let book = format::decode(&bytes)?;
        // A later key left behind by a partial restore must not revive the old signer.
        if book.retired_local_keys().len() < MAX_LOCAL_ROTATIONS
            && exists(&dir.file, &key_name(book.retired_local_keys().len() + 1))
                .map_err(|_| STORAGE)?
        {
            return Err(STORAGE);
        }
        let length = head.file.seek(SeekFrom::End(0)).map_err(|_| STORAGE)?;
        if length != (book.revision() + 1) * 32 {
            return Err(STORAGE);
        }
        head.file.seek(SeekFrom::End(-32)).map_err(|_| STORAGE)?;
        let mut digest = [0; 32];
        head.file.read_exact(&mut digest).map_err(|_| STORAGE)?;
        if Sha256::digest(&bytes)[..] != digest {
            return Err(STORAGE);
        }
        let signer = Held::open(
            dir,
            &key_name(book.retired_local_keys().len()),
            0o400,
            MAX_KEY_BYTES as u64,
        )
        .map_err(|_| STORAGE)?;
        let loaded = Self {
            book,
            snapshot,
            head,
            signer,
        };
        loaded.verify(dir)?;
        Ok(loaded)
    }

    fn verify(&self, dir: &Directory) -> Result<()> {
        self.signer
            .verify(dir, &key_name(self.book.retired_local_keys().len()))
            .map_err(|_| STORAGE)?;
        self.snapshot.verify(dir, REGISTRY).map_err(|_| STORAGE)?;
        self.head.verify(dir, HEAD).map_err(|_| STORAGE)?;
        ready(dir)
    }

    fn check_identity(&self, dir: &Directory) -> Result<()> {
        let name = key_name(self.book.retired_local_keys().len());
        if &dir
            .with_named_key(&name, public_identity)
            .map_err(|_| STORAGE)?
            != self.book.local()
        {
            return Err(Error::Identity);
        }
        self.verify(dir)
    }
}

// Called only by the private signer/read path with a shared directory lock already held.
pub(super) fn with_current_key<T>(
    dir: &Directory,
    use_key: impl FnOnce(&Ed25519KeyPair) -> super::Result<T>,
) -> super::Result<T> {
    let rejected = super::Error::StorageRejected;
    ready(dir).map_err(|_| rejected)?;
    if !initialized(dir).map_err(|_| rejected)? {
        let output = dir.with_key(use_key)?;
        ready(dir).map_err(|_| rejected)?;
        if initialized(dir).map_err(|_| rejected)? {
            return Err(rejected);
        }
        return Ok(output);
    }
    let loaded = Loaded::load(dir).map_err(|_| rejected)?;
    let name = key_name(loaded.book.retired_local_keys().len());
    let output = dir.with_named_key(&name, |pair| {
        if &public_identity(pair)? != loaded.book.local() {
            return Err(rejected);
        }
        use_key(pair)
    })?;
    loaded.verify(dir).map_err(|_| rejected)?;
    Ok(output)
}

pub(in crate::services::federation_identity) fn read(path: &Path) -> Result<Pairings> {
    let dir = open(path, false)?;
    let current = Loaded::load(&dir)?;
    current.check_identity(&dir)?;
    Ok(current.book)
}

pub(in crate::services::federation_identity) fn initialize(
    path: &Path,
    expected: &NodeFingerprint,
) -> Result<Pairings> {
    let dir = open(path, true)?;
    if initialized(&dir)? {
        return Err(Error::Occupied);
    }
    let local = dir.with_key(public_identity).map_err(|_| STORAGE)?;
    if local.fingerprint() != expected {
        return Err(Error::Identity);
    }
    let mut id = [0; 16];
    SystemRandom::new()
        .fill(&mut id)
        .map_err(|_| Error::Generation)?;
    publish_book(
        &dir,
        None,
        Pairings::empty(local, id),
        None,
        || Ok(()),
        |_| Ok(()),
    )
}

fn current(dir: &Directory, expected: &Pairings) -> Result<Loaded> {
    let loaded = Loaded::load(dir)?;
    if &loaded.book != expected {
        return Err(Error::Stale);
    }
    loaded.check_identity(dir)?;
    Ok(loaded)
}

pub(in crate::services::federation_identity) fn update(
    path: &Path,
    expected: &Pairings,
    mut next: Pairings,
    fresh: impl FnMut() -> Result<()>,
) -> Result<Pairings> {
    let dir = open(path, true)?;
    let loaded = current(&dir, expected)?;
    next.advance()?;
    publish_book(&dir, Some(&loaded), next, None, fresh, |_| Ok(()))
}

pub(in crate::services::federation_identity) fn rotate_local(
    path: &Path,
    expected: &Pairings,
) -> Result<Pairings> {
    let dir = open(path, true)?;
    let loaded = current(&dir, expected)?;
    let bytes = generate_key().map_err(|_| Error::Generation)?;
    let mut next = expected.clone();
    next.replace_local(decode(&bytes).map_err(|_| Error::Generation)?)?;
    next.advance()?;
    publish_book(
        &dir,
        Some(&loaded),
        next,
        Some(&bytes),
        || Ok(()),
        |_| Ok(()),
    )
}

fn reserve(dir: &Directory, name: &CStr) -> io::Result<File> {
    let file = open_at(
        &dir.file,
        name,
        libc::O_RDWR | libc::O_CREAT | libc::O_EXCL,
        0o600,
    )?;
    let meta = file.metadata()?;
    if !meta.is_file()
        || meta.nlink() != 1
        || meta.uid() != uid()
        || meta.mode() & 0o7777 != 0o600
        || meta.len() != 0
    {
        return Err(rejected());
    }
    dir.verify()?;
    Ok(file)
}

fn write_private(dir: &Directory, name: &CStr, mut file: File, bytes: &[u8]) -> io::Result<Held> {
    file.write_all(bytes)?;
    file.set_permissions(Permissions::from_mode(0o400))?;
    file.sync_all()?;
    let stamp = Snapshot::bounded(&file.metadata()?, 0o400, bytes.len() as u64)?;
    file.rewind()?;
    let mut actual = Zeroizing::new(vec![0; bytes.len()]);
    file.read_exact(&mut actual)?;
    if actual[..] != *bytes {
        return Err(rejected());
    }
    let held = Held { file, stamp };
    held.verify(dir, name)?;
    Ok(held)
}

fn append_head(dir: &Directory, prior: Option<&Loaded>, bytes: &[u8]) -> io::Result<Held> {
    let mut file = if let Some(old) = prior {
        let file = open_at(&dir.file, HEAD, libc::O_WRONLY | libc::O_APPEND, 0)?;
        dir.verify_entry(HEAD, &file, &old.head.stamp)?;
        file
    } else {
        reserve(dir, HEAD)?
    };
    file.write_all(&Sha256::digest(bytes))?;
    file.sync_all()?;
    let stamp = Snapshot::bounded(&file.metadata()?, 0o600, HEAD_LIMIT)?;
    let held = Held { file, stamp };
    held.verify(dir, HEAD)?;
    Ok(held)
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Stage {
    Reserved,
    KeySynced,
    SnapshotSynced,
    HeadSynced,
    Published,
    DirectorySynced,
    ReadBack,
}

// Every failure after reservation retains evidence. No cleanup, retry, or fallback to the
// preceding generation. The two files are not a multi-file filesystem transaction.
fn publish_book(
    dir: &Directory,
    prior: Option<&Loaded>,
    next: Pairings,
    new_key: Option<&[u8]>,
    mut fresh: impl FnMut() -> Result<()>,
    mut checkpoint: impl FnMut(Stage) -> io::Result<()>,
) -> Result<Pairings> {
    let name = key_name(next.retired_local_keys().len());
    let mut bytes = format::encode(&next)?;
    if new_key.is_some() && exists(&dir.file, &name).map_err(|_| STORAGE)? {
        return Err(Error::Occupied);
    }
    ready(dir)?;
    fresh()?;
    let file = reserve(dir, REGISTRY_PENDING).map_err(|_| UNKNOWN)?;
    let commit = || -> io::Result<()> {
        checkpoint(Stage::Reserved)?;
        let key = if let Some(secret) = new_key {
            let key = write_private(dir, &name, reserve(dir, &name)?, secret)?;
            dir.file.sync_all()?;
            checkpoint(Stage::KeySynced)?;
            key
        } else {
            Held::open(dir, &name, 0o400, MAX_KEY_BYTES as u64)?
        };
        let signature = dir
            .with_named_key(&name, |pair| {
                if &public_identity(pair)? != next.local() {
                    return Err(super::Error::InvalidKey);
                }
                Ok(pair.sign(&bytes))
            })
            .map_err(|_| rejected())?;
        bytes.extend_from_slice(signature.as_ref());
        let staged = write_private(dir, REGISTRY_PENDING, file, &bytes)?;
        checkpoint(Stage::SnapshotSynced)?;
        if let Some(old) = prior {
            old.snapshot.verify(dir, REGISTRY)?;
        }
        fresh().map_err(|_| rejected())?;
        let head = append_head(dir, prior, &bytes)?;
        checkpoint(Stage::HeadSynced)?;
        staged.verify(dir, REGISTRY_PENDING)?;
        head.verify(dir, HEAD)?;
        if let Some(old) = prior {
            old.snapshot.verify(dir, REGISTRY)?;
        }
        if let Some(old) = prior {
            old.signer
                .verify(dir, &key_name(old.book.retired_local_keys().len()))?;
        }
        key.verify(dir, &name)?;
        if exists(&dir.file, PENDING)? {
            return Err(rejected());
        }
        fresh().map_err(|_| rejected())?;
        publish_registry(&dir.file, prior.is_none())?;
        checkpoint(Stage::Published)?;
        dir.file.sync_all()?;
        checkpoint(Stage::DirectorySynced)?;
        let final_stamp =
            Snapshot::bounded(&staged.file.metadata()?, 0o400, format::MAX_BYTES as u64)?;
        let confirmed = Loaded::load(dir).map_err(|_| rejected())?;
        confirmed.check_identity(dir).map_err(|_| rejected())?;
        checkpoint(Stage::ReadBack)?;
        dir.verify_entry(REGISTRY, &staged.file, &final_stamp)?;
        head.verify(dir, HEAD)?;
        key.verify(dir, &name)?;
        confirmed.verify(dir).map_err(|_| rejected())?;
        if confirmed.book != next {
            return Err(rejected());
        }
        Ok(())
    };
    commit().map_err(|_| UNKNOWN)?;
    Ok(next)
}

#[cfg(test)]
#[path = "pairing_store_tests.rs"]
mod tests;

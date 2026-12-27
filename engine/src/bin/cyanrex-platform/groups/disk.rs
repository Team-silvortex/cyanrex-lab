//! Dedicated Linux directory, no path from the wire. Hold one exclusive directory lock
//! through the last in-flight operation. Never open the live ledger for modification.
use crate::private_input;
use cyanrex_engine::services::work_groups::{Journal, StorageError, MAX_BYTES};
use std::{
    ffi::CString,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    os::{
        fd::AsRawFd,
        unix::fs::{MetadataExt, OpenOptionsExt},
    },
    path::{Path, PathBuf},
};

const NAME: &str = "groups-v1.ledger";
type Result<T> = std::result::Result<T, StorageError>;
type Pin = (u64, u64, u64, i64, i64, i64, i64);

pub(super) struct Disk {
    config: PathBuf,
    bytes: Vec<u8>,
    directory: File,
    current: Option<Pin>,
}

fn pin(file: &File) -> Result<Pin> {
    let meta = file.metadata().map_err(|_| StorageError)?;
    // SAFETY: geteuid has no parameters or memory preconditions.
    if !meta.is_file()
        || meta.uid() != unsafe { libc::geteuid() }
        || meta.mode() & 0o7777 != 0o600
        || meta.nlink() != 1
        || meta.len() > MAX_BYTES as u64
    {
        return Err(StorageError);
    }
    Ok((
        meta.dev(),
        meta.ino(),
        meta.len(),
        meta.mtime(),
        meta.mtime_nsec(),
        meta.ctime(),
        meta.ctime_nsec(),
    ))
}

impl Disk {
    pub(super) fn lock(config: &Path, bytes: Vec<u8>) -> Result<Self> {
        let (directory, name) = private_input::parent(config).map_err(|_| StorageError)?;
        if name == NAME {
            return Err(StorageError);
        }
        directory.try_lock().map_err(|_| StorageError)?;
        let disk = Self {
            config: config.into(),
            bytes,
            directory,
            current: None,
        };
        disk.check_directory()?;
        Ok(disk)
    }

    fn path(&self, name: &str) -> PathBuf {
        // The final component is always a constant or an internally generated UUID.
        PathBuf::from(format!("/proc/self/fd/{}", self.directory.as_raw_fd())).join(name)
    }

    fn check_directory(&self) -> Result<()> {
        let (visible, _) = private_input::parent(&self.config).map_err(|_| StorageError)?;
        let expected = self.directory.metadata().map_err(|_| StorageError)?;
        let actual = visible.metadata().map_err(|_| StorageError)?;
        if expected.dev() != actual.dev()
            || expected.ino() != actual.ino()
            || private_input::read(&self.config).map_err(|_| StorageError)? != self.bytes
        {
            return Err(StorageError);
        }
        Ok(())
    }
    fn readable(&self) -> Result<File> {
        OpenOptions::new()
            .read(true)
            .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
            .open(self.path(NAME))
            .map_err(|_| StorageError)
    }
    fn read_back(&self) -> Result<(Pin, Vec<u8>)> {
        let mut file = self.readable()?;
        let before = pin(&file)?;
        let mut data = Vec::with_capacity(before.2 as usize);
        (&mut file)
            .take(MAX_BYTES as u64 + 1)
            .read_to_end(&mut data)
            .map_err(|_| StorageError)?;
        if data.len() as u64 != before.2
            || pin(&file)? != before
            || pin(&self.readable()?)? != before
        {
            return Err(StorageError);
        }
        Ok((before, data))
    }

    fn publish(&self, pending: &str, create: bool) -> Result<()> {
        self.check()?;
        let source = CString::new(pending).map_err(|_| StorageError)?;
        let name = CString::new(NAME).map_err(|_| StorageError)?;
        let fd = self.directory.as_raw_fd();
        let flags = if create { libc::RENAME_NOREPLACE } else { 0 };
        // SAFETY: both names are owned NUL-terminated components relative to the held
        // private directory. The initializer cannot overwrite an existing entry.
        if unsafe { libc::renameat2(fd, source.as_ptr(), fd, name.as_ptr(), flags) } != 0 {
            return Err(StorageError);
        }
        self.directory.sync_all().map_err(|_| StorageError)
    }
}

impl Journal for Disk {
    fn load(&mut self) -> Result<Vec<u8>> {
        self.check_directory()?;
        let (current, bytes) = self.read_back()?;
        self.current = Some(current);
        Ok(bytes)
    }
    fn check(&self) -> Result<()> {
        self.check_directory()?;
        match self.current {
            Some(current) if current == pin(&self.readable()?)? => Ok(()),
            None if fs::symlink_metadata(self.path(NAME))
                .is_err_and(|e| e.kind() == io::ErrorKind::NotFound) =>
            {
                Ok(())
            }
            _ => Err(StorageError),
        }
    }
    fn save(&mut self, bytes: &[u8], create: bool) -> Result<()> {
        if create != self.current.is_none() || bytes.len() > MAX_BYTES {
            return Err(StorageError);
        }
        self.check()?;
        let name = format!(".groups-{}.pending", uuid::Uuid::new_v4());
        let path = self.path(&name);
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .custom_flags(libc::O_NOFOLLOW | libc::O_CLOEXEC)
            .open(&path)
            .map_err(|_| StorageError)?;
        let mut commit = || -> Result<()> {
            file.write_all(bytes)
                .and_then(|_| file.sync_all())
                .map_err(|_| StorageError)?;
            pin(&file)?;
            self.publish(&name, create)
        };
        if commit().is_err() {
            let _ = fs::remove_file(&path);
            return Err(StorageError);
        }
        let (current, read) = self.read_back()?;
        if pin(&file)? != current || read != bytes {
            return Err(StorageError);
        }
        self.current = Some(current);
        self.check()
    }
}

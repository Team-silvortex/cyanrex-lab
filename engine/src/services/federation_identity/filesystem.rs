//! Linux descriptor-relative private-directory walk. No implicit path or permission repair.
use std::{
    ffi::{CStr, OsStr},
    fs::{File, Metadata, OpenOptions},
    io,
    os::{
        fd::{AsRawFd, FromRawFd},
        unix::fs::{MetadataExt, OpenOptionsExt},
    },
    path::Path,
};

pub(super) const KEY: &CStr = c"node-identity-v1.pk8";
pub(super) const PENDING: &CStr = c"node-identity-v1.pending";

pub(super) fn uid() -> u32 {
    // SAFETY: geteuid takes no arguments and has no memory preconditions.
    unsafe { libc::geteuid() }
}

pub(super) fn rejected() -> io::Error {
    io::ErrorKind::PermissionDenied.into()
}

pub(super) fn open_at(parent: &File, name: &CStr, flags: i32, mode: u32) -> io::Result<File> {
    // SAFETY: live descriptor, bounded NUL-terminated name and mode for O_CREAT.
    let fd = unsafe {
        libc::openat(
            parent.as_raw_fd(),
            name.as_ptr(),
            flags | libc::O_CLOEXEC | libc::O_NOFOLLOW | libc::O_NONBLOCK,
            mode,
        )
    };
    if fd < 0 {
        return Err(io::Error::last_os_error());
    }
    // SAFETY: openat returned one newly owned descriptor, wrapped exactly once.
    Ok(unsafe { File::from_raw_fd(fd) })
}

pub(super) fn exists(parent: &File, name: &CStr) -> io::Result<bool> {
    let mut metadata = std::mem::MaybeUninit::<libc::stat>::uninit();
    // SAFETY: the live descriptor/name and real stat output remain valid during fstatat.
    let result = unsafe {
        libc::fstatat(
            parent.as_raw_fd(),
            name.as_ptr(),
            metadata.as_mut_ptr(),
            libc::AT_SYMLINK_NOFOLLOW,
        )
    };
    if result == 0 {
        return Ok(true);
    }
    let error = io::Error::last_os_error();
    if error.kind() == io::ErrorKind::NotFound {
        Ok(false)
    } else {
        Err(error)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(super) struct DirectoryIdentity(u64, u64, u32, u32, u32);
impl DirectoryIdentity {
    pub(super) fn of(meta: &Metadata) -> Self {
        Self(meta.dev(), meta.ino(), meta.uid(), meta.gid(), meta.mode())
    }
}

/// UTF-8 absolute, exact lexical path; do not normalize '.'/'..', repeated or final separators.
pub(super) fn open_directory(path: &Path) -> io::Result<File> {
    let text = path.to_str().ok_or_else(rejected)?;
    if text.len() > 4096
        || !text.starts_with('/')
        || text.len() <= 1
        || text.as_bytes().contains(&0)
        || text
            .split('/')
            .skip(1)
            .any(|part| part.is_empty() || part == "." || part == "..")
    {
        return Err(rejected());
    }
    let mut directory = OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC | libc::O_NONBLOCK)
        .open("/")?;
    for name in text.split('/').skip(1) {
        let meta = directory.metadata()?;
        if !meta.is_dir()
            || ![0, uid()].contains(&meta.uid())
            || (meta.mode() & 0o022 != 0 && !(meta.uid() == 0 && meta.mode() & 0o1000 != 0))
        {
            return Err(rejected());
        }
        use std::{ffi::CString, os::unix::ffi::OsStrExt};
        let name = CString::new(OsStr::new(name).as_bytes()).map_err(|_| rejected())?;
        directory = open_at(&directory, &name, libc::O_RDONLY | libc::O_DIRECTORY, 0)?;
    }
    let meta = directory.metadata()?;
    if !meta.is_dir() || meta.uid() != uid() || meta.mode() & 0o7777 != 0o700 {
        return Err(rejected());
    }
    Ok(directory)
}

#[derive(PartialEq, Eq)]
pub(super) struct Snapshot(u64, u64, u32, u32, u32, u64, u64, i64, i64, i64, i64);
impl Snapshot {
    pub(super) fn private(meta: &Metadata) -> io::Result<Self> {
        if !meta.is_file()
            || meta.uid() != uid()
            || meta.nlink() != 1
            || meta.mode() & 0o7777 != 0o400
            || meta.len() == 0
            || meta.len() > super::MAX_KEY_BYTES as u64
        {
            return Err(rejected());
        }
        Ok(Self(
            meta.dev(),
            meta.ino(),
            meta.uid(),
            meta.gid(),
            meta.mode(),
            meta.nlink(),
            meta.len(),
            meta.mtime(),
            meta.mtime_nsec(),
            meta.ctime(),
            meta.ctime_nsec(),
        ))
    }
}

pub(super) fn publish(directory: &File) -> io::Result<()> {
    // SAFETY: both names are static C strings relative to the same held live directory.
    // No plain rename fallback: a filesystem without NOREPLACE must fail closed.
    let result = unsafe {
        libc::renameat2(
            directory.as_raw_fd(),
            PENDING.as_ptr(),
            directory.as_raw_fd(),
            KEY.as_ptr(),
            libc::RENAME_NOREPLACE,
        )
    };
    if result != 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(())
    }
}

/// Serialize cooperating operations on the original directory without creating a lock file.
/// Advisory only, not protection against same-UID/root mutation. Never wait or retry a busy lock.
pub(super) fn lock(directory: &File, exclusive: bool) -> io::Result<()> {
    let mode = if exclusive {
        libc::LOCK_EX
    } else {
        libc::LOCK_SH
    };
    // SAFETY: fixed lock operation on the live owned directory descriptor.
    let result = unsafe { libc::flock(directory.as_raw_fd(), mode | libc::LOCK_NB) };
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

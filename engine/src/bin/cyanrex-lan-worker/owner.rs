//! The parent owns the sole control writer. Hangup means stop, any data is an error.
//! Nothing on this channel is parsed or used to construct a declaration.
use std::{
    fs::File,
    io::{self, Write},
    mem::MaybeUninit,
    os::{
        fd::{AsFd, AsRawFd, RawFd},
        unix::fs::MetadataExt,
    },
    time::{Duration, Instant},
};

// Linux uapi/linux/magic.h. Named FIFOs do not live on the internal pipe filesystem.
const PIPEFS_MAGIC: libc::c_long = 0x50495045;
const OUTPUT_LIMIT: Duration = Duration::from_millis(250);

fn pipe(file: &File, direction: libc::c_int) -> Result<u64, ()> {
    let mut filesystem = MaybeUninit::<libc::statfs>::uninit();
    let fd = file.as_raw_fd();
    // SAFETY: the File keeps fd open. F_GETFL takes no additional pointer.
    let flags = unsafe { libc::fcntl(fd, libc::F_GETFL) };
    if flags < 0 || flags & libc::O_ACCMODE != direction {
        return Err(());
    }
    // SAFETY: fstatfs initializes this statfs on success for the borrowed descriptor.
    if unsafe { libc::fstatfs(fd, filesystem.as_mut_ptr()) } != 0 {
        return Err(());
    }
    // SAFETY: the syscall succeeded above.
    if unsafe { filesystem.assume_init() }.f_type as libc::c_long != PIPEFS_MAGIC {
        return Err(());
    }
    Ok(file.metadata().map_err(|_| ())?.ino())
}

fn events(
    fd: RawFd,
    interests: libc::c_short,
    timeout_ms: libc::c_int,
) -> Result<libc::c_short, ()> {
    let mut descriptor = libc::pollfd {
        fd,
        events: interests,
        revents: 0,
    };
    // SAFETY: exactly one properly initialized pollfd is writable for this call.
    match unsafe { libc::poll(&mut descriptor, 1, timeout_ms) } {
        0 => Ok(0),
        1 => Ok(descriptor.revents),
        _ => Err(()),
    }
}

fn check(input: RawFd, output: RawFd) -> Result<bool, ()> {
    // POLLERR on a pipe writer means the panel stopped consuming output.
    if events(output, 0, 0)? != 0 {
        return Err(());
    }
    match events(input, libc::POLLIN, 0)? {
        0 => Ok(false),
        libc::POLLHUP => Ok(true),
        // Includes unread input with a simultaneous hangup. It never counts as a clean stop.
        _ => Err(()),
    }
}

pub(super) fn stop_requested() -> Result<bool, ()> {
    check(libc::STDIN_FILENO, libc::STDOUT_FILENO)
}

pub(super) fn open() -> Result<File, ()> {
    let input = File::from(io::stdin().as_fd().try_clone_to_owned().map_err(|_| ())?);
    let output = File::from(io::stdout().as_fd().try_clone_to_owned().map_err(|_| ())?);
    if pipe(&input, libc::O_RDONLY)? == pipe(&output, libc::O_WRONLY)?
        || stop_requested()?
        || events(output.as_raw_fd(), libc::POLLOUT, 0)? != libc::POLLOUT
    {
        return Err(());
    }
    Ok(output)
}

// One writer per anonymous pipe. POLLOUT admits an atomic PIPE_BUF write. Bound the
// entire row, so a stalled panel cannot retain the watch or consume a fresh deadline
// on each chunk. Incomplete lines are never retried or reported as a success.
pub(super) fn write_line(output: &mut File, line: &[u8]) -> io::Result<()> {
    let deadline = Instant::now() + OUTPUT_LIMIT;
    for chunk in line.chunks(libc::PIPE_BUF) {
        let ms = deadline
            .saturating_duration_since(Instant::now())
            .as_millis() as i32;
        if ms == 0 || events(output.as_raw_fd(), libc::POLLOUT, ms) != Ok(libc::POLLOUT) {
            return Err(io::ErrorKind::TimedOut.into());
        }
        if output.write(chunk)? != chunk.len() {
            return Err(io::ErrorKind::WriteZero.into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{io::Read, os::fd::OwnedFd};

    #[test]
    fn an_open_writer_owns_the_run_and_its_clean_hangup_requests_stop() {
        let (reader, writer) = io::pipe().unwrap();
        let (peer, output) = io::pipe().unwrap();
        let state = || check(reader.as_raw_fd(), output.as_raw_fd());
        assert_eq!(state(), Ok(false));
        drop(writer);
        assert_eq!(state(), Ok(true));
        // Losing both pipes cannot be mistaken for graceful delivery.
        drop(peer);
        assert_eq!(state(), Err(()));
    }

    #[test]
    fn unread_input_stays_invalid_after_hangup() {
        let (reader, mut writer) = io::pipe().unwrap();
        let (_peer, output) = io::pipe().unwrap();
        let state = || check(reader.as_raw_fd(), output.as_raw_fd());
        writer.write_all(b"\n").unwrap();
        assert_eq!(state(), Err(()));
        drop(writer);
        assert_eq!(state(), Err(()));
    }

    #[test]
    fn a_complete_bounded_row_is_forwarded_without_wrapping() {
        let (mut reader, writer) = io::pipe().unwrap();
        let mut output = File::from(OwnedFd::from(writer));
        let mut row = vec![b'a'; crate::output::MAX_OUTPUT_BYTES - 1];
        row.push(b'\n');
        std::thread::scope(|scope| {
            let peer = scope.spawn(|| {
                let mut bytes = Vec::new();
                reader.read_to_end(&mut bytes).unwrap();
                bytes
            });
            write_line(&mut output, &row).unwrap();
            drop(output);
            assert_eq!(peer.join().unwrap(), row);
        });
    }

    #[test]
    fn a_stalled_reader_leaves_one_incomplete_row_and_a_terminal_error() {
        let (mut reader, writer) = io::pipe().unwrap();
        let mut output = File::from(OwnedFd::from(writer));
        // SAFETY: F_GETPIPE_SZ requires only a live pipe descriptor.
        let capacity = unsafe { libc::fcntl(output.as_raw_fd(), libc::F_GETPIPE_SZ) };
        assert!(capacity > 0);
        let mut row = vec![b'a'; capacity as usize];
        row.push(b'\n');
        assert_eq!(
            write_line(&mut output, &row).unwrap_err().kind(),
            io::ErrorKind::TimedOut
        );
        drop(output);
        let mut partial = Vec::new();
        reader.read_to_end(&mut partial).unwrap();
        assert_eq!(partial, row[..row.len() - 1]);
    }
}

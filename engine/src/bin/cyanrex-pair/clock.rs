//! Elapsed budgets include suspension. A failed or regressing sample rejects the operation.
use std::{
    os::fd::{AsRawFd, RawFd},
    time::Duration,
};

pub(super) fn now() -> Result<Duration, ()> {
    let mut time = libc::timespec {
        tv_sec: 0,
        tv_nsec: 0,
    };
    // SAFETY: the output points to one writable timespec for the duration of this call.
    if unsafe { libc::clock_gettime(libc::CLOCK_BOOTTIME, &mut time) } != 0
        || time.tv_sec < 0
        || !(0..1_000_000_000).contains(&time.tv_nsec)
    {
        return Err(());
    }
    Ok(Duration::new(time.tv_sec as u64, time.tv_nsec as u32))
}

pub(super) struct Limit {
    last: Duration,
    end: Duration,
}
impl Limit {
    pub(super) fn start(duration: Duration) -> Result<Self, ()> {
        let last = now()?;
        Ok(Self {
            last,
            end: last.checked_add(duration).ok_or(())?,
        })
    }
    pub(super) fn check(&mut self) -> Result<(), ()> {
        let sample = now()?;
        if sample < self.last || sample >= self.end {
            return Err(());
        }
        self.last = sample;
        Ok(())
    }
    pub(super) fn readable(&mut self, source: &impl AsRawFd) -> Result<(), ()> {
        self.wait(source.as_raw_fd(), libc::POLLIN)
    }
    pub(super) fn wait(&mut self, fd: RawFd, events: libc::c_short) -> Result<(), ()> {
        self.check()?;
        let mut entry = libc::pollfd {
            fd,
            events,
            revents: 0,
        };
        // Short slices also check elapsed time after suspend.
        loop {
            let ms = (self.end - self.last).as_millis().clamp(1, 250) as i32;
            // SAFETY: the caller retains the descriptor, and the array has one writable element.
            let count = unsafe { libc::poll(&mut entry, 1, ms) };
            self.check()?;
            if count == 0 {
                continue;
            }
            return if count == 1
                && entry.revents & events != 0
                && entry.revents & (libc::POLLERR | libc::POLLNVAL) == 0
            {
                Ok(())
            } else {
                Err(())
            };
        }
    }
}

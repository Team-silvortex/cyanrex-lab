//! Caller-owned lifetime for preparing responses from a single frozen declaration.
use super::{MdnsAnnouncement, MdnsError, MdnsQueryResponse, Result};
use std::time::Duration;

struct Sample {
    elapsed: Duration,
    wall: Duration,
    effective: Duration,
}

/// One local preparation interval. It owns no I/O and cannot renew the declaration.
pub struct MdnsResponseLifetime<'a> {
    pub(super) announcement: &'a MdnsAnnouncement,
    expires: Duration,
    last: Option<Sample>,
}

impl MdnsAnnouncement {
    /// Start at elapsed zero with a caller-supplied Unix wall time.
    pub fn response_lifetime(&self, initial_wall: Duration) -> Result<MdnsResponseLifetime<'_>> {
        Ok(MdnsResponseLifetime {
            announcement: self,
            expires: Duration::from_secs(self.checked_expiry(initial_wall.as_secs())?),
            last: Some(Sample {
                elapsed: Duration::ZERO,
                wall: initial_wall,
                effective: initial_wall,
            }),
        })
    }
}

impl MdnsResponseLifetime<'_> {
    /// Prepare at most one reply. Supply total monotonic time since construction
    /// and the current Unix wall time. The caller owns the freshness of both samples.
    pub fn prepare(
        &mut self,
        bytes: &[u8],
        source_port: u16,
        multicast_destination: bool,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<MdnsQueryResponse> {
        let effective = self.advance(elapsed, wall, cancelled)?;
        self.announcement.prepare_query_response(
            bytes,
            source_port,
            multicast_destination,
            effective.as_secs(),
        )
    }

    pub(super) fn advance(
        &mut self,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<Duration> {
        // Remain closed after cancellation, expiry or a bad clock. Malformed
        // packets, in contrast, must neither stop this instance nor reset its age.
        let previous = self.last.take().ok_or(MdnsError::Closed)?;
        if cancelled {
            return Err(MdnsError::Cancelled);
        }
        if wall < previous.wall {
            return Err(MdnsError::ClockInvalid);
        }
        let delta = elapsed
            .checked_sub(previous.elapsed)
            .ok_or(MdnsError::ClockInvalid)?;
        // A forward wall jump spends the lease immediately. If the wall then
        // stalls, elapsed time continues from the advanced sample.
        let effective = previous
            .effective
            .checked_add(delta)
            .ok_or(MdnsError::ClockInvalid)?
            .max(wall);
        if effective >= self.expires {
            return Err(MdnsError::ClockInvalid);
        }
        self.last = Some(Sample {
            elapsed,
            wall,
            effective,
        });
        Ok(effective)
    }

    /// Permanently stop this instance, including before the first request.
    pub fn close(&mut self) {
        self.last = None;
    }
}

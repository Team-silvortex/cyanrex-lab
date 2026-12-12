//! Caller-owned lifetime for preparing responses from a single frozen declaration.
use super::{MdnsAnnouncement, MdnsError, MdnsQueryResponse, Result};
use std::time::Duration;

pub(in crate::services::federation_mdns) struct Sample {
    pub(in crate::services::federation_mdns) elapsed: Duration,
    pub(in crate::services::federation_mdns) wall: Duration,
    pub(in crate::services::federation_mdns) effective: Duration,
}

impl Sample {
    // The live driver also uses this rule for the final two checks around withdrawal.
    pub(in crate::services::federation_mdns) fn next(
        &self,
        elapsed: Duration,
        wall: Duration,
    ) -> Result<Self> {
        if wall < self.wall {
            return Err(MdnsError::ClockInvalid);
        }
        let delta = elapsed
            .checked_sub(self.elapsed)
            .ok_or(MdnsError::ClockInvalid)?;
        // A forward jump spends the lease immediately, even if the wall then stalls.
        let effective = self
            .effective
            .checked_add(delta)
            .ok_or(MdnsError::ClockInvalid)?
            .max(wall);
        Ok(Self {
            elapsed,
            wall,
            effective,
        })
    }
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
        let next = previous.next(elapsed, wall)?;
        let effective = next.effective;
        if effective >= self.expires {
            return Err(MdnsError::ClockInvalid);
        }
        self.last = Some(next);
        Ok(effective)
    }

    /// Permanently stop this instance, including before the first request.
    pub fn close(&mut self) {
        self.last = None;
    }
}

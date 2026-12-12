//! A caller-driven plan for a single declaration. No I/O, ownership or delivery proof.
use super::{
    AnnouncementStep, MdnsAnnouncement, MdnsAnnouncementSchedule, MdnsError, MdnsQueryResponse,
    MdnsResponseLifetime, ResponseConflictObservation, Result,
};
use std::time::Duration;

/// Only the initial pair is scheduled. Ready means no more announcements are due.
#[derive(Debug, PartialEq, Eq)]
pub enum PublicationStep {
    Wait(Duration),
    Announcement { ordinal: u8, bytes: Vec<u8> },
    Ready,
}

/// The caller supplies total monotonic time since construction and current Unix time
/// on every operation. Prepared bytes can become stale immediately.
pub struct MdnsPublicationPlan<'a> {
    startup: MdnsAnnouncementSchedule<'a>,
    lifetime: MdnsResponseLifetime<'a>,
}

impl MdnsAnnouncement {
    /// Coordinate initial announcements, replies, conflicts and explicit withdrawal.
    /// This never consumes a probe observation or grants permission to send.
    pub fn publication_plan(
        &self,
        initial_wall: Duration,
        startup_timeout: Duration,
    ) -> Result<MdnsPublicationPlan<'_>> {
        Ok(MdnsPublicationPlan {
            startup: self.initial_schedule(initial_wall, startup_timeout)?,
            lifetime: self.response_lifetime(initial_wall)?,
        })
    }
}

impl MdnsPublicationPlan<'_> {
    /// Prepare one announcement at a time. Report completion before polling again.
    pub fn poll(
        &mut self,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<PublicationStep> {
        let effective = self.advance(elapsed, wall, cancelled)?;
        if self.startup.is_complete() {
            return Ok(PublicationStep::Ready);
        }
        // The scheduler must also see elapsed time spent after a forward wall jump.
        match self.startup.step(elapsed, effective, false) {
            Ok(AnnouncementStep::Wait(delay)) => Ok(PublicationStep::Wait(delay)),
            Ok(AnnouncementStep::Prepare { ordinal }) => {
                match self.lifetime.announcement.encode_at(effective.as_secs()) {
                    Ok(bytes) => Ok(PublicationStep::Announcement { ordinal, bytes }),
                    Err(error) => self.stop(error),
                }
            }
            Ok(AnnouncementStep::Complete) => Ok(PublicationStep::Ready),
            Err(error) => self.stop(error),
        }
    }

    /// Record local completion only. A failed attempt should instead call close.
    pub fn record_completion(
        &mut self,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<()> {
        let effective = self.advance(elapsed, wall, cancelled)?;
        if self.startup.is_complete() {
            return self.stop(MdnsError::Closed);
        }
        if let Err(error) = self.startup.record_completion(elapsed, effective, false) {
            return self.stop(error);
        }
        Ok(())
    }

    /// None until the first completion. Invalid input consumes its clock sample
    /// but cannot cancel the plan or postpone the next announcement.
    pub fn prepare_query(
        &mut self,
        bytes: &[u8],
        source_port: u16,
        multicast_destination: bool,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<Option<MdnsQueryResponse>> {
        let effective = self.advance(elapsed, wall, cancelled)?;
        if !self.startup.has_completion() {
            return Ok(None);
        }
        self.lifetime
            .announcement
            .prepare_query_response(
                bytes,
                source_port,
                multicast_destination,
                effective.as_secs(),
            )
            .map(Some)
    }

    /// A validated conflict stops all preparation, even while completion is pending.
    pub fn observe_response(
        &mut self,
        bytes: &[u8],
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<ResponseConflictObservation> {
        self.advance(elapsed, wall, cancelled)?;
        let observation = self
            .lifetime
            .announcement
            .observe_response_conflict(bytes)?;
        if observation == ResponseConflictObservation::ConflictingRecord {
            self.close();
        }
        Ok(observation)
    }

    /// End this live plan and prepare one goodbye only after a reported completion.
    pub fn withdraw(
        &mut self,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<Option<Vec<u8>>> {
        self.advance(elapsed, wall, cancelled)?;
        let announced = self.startup.has_completion();
        self.close();
        announced
            .then(|| self.lifetime.announcement.encode_goodbye())
            .transpose()
    }

    /// Idempotent silent termination. Dropping the plan also does no work.
    pub fn close(&mut self) {
        self.lifetime.close();
        self.startup.close();
    }

    pub(in crate::services::federation_mdns) fn advance(
        &mut self,
        elapsed: Duration,
        wall: Duration,
        cancelled: bool,
    ) -> Result<Duration> {
        let effective = self.lifetime.advance(elapsed, wall, cancelled)?;
        if !self.startup.is_complete() && self.startup.timed_out(elapsed) {
            return self.stop(MdnsError::DeadlineExceeded);
        }
        Ok(effective)
    }

    fn stop<T>(&mut self, error: MdnsError) -> Result<T> {
        self.close();
        Err(error)
    }
}

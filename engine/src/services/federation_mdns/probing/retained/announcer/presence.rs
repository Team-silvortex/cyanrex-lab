//! Discovery state for one explicit publication, scoped to the original interface and clocks.
use super::{
    random_delay, reply_delay, Channel, Clock, Live, MdnsAnnouncement, MdnsConfig, MdnsError, Mode,
    Result, Sample, Window, SECOND,
};
use crate::services::{
    federation_discovery::lan::{CacheTime, LanDiscoveredCandidate},
    federation_mdns::{
        runtime::{candidate_events, Intake},
        ReceivedMdns,
    },
};
use std::{sync::atomic::AtomicBool, time::Duration};

#[cfg(test)]
mod tests;

/// Only a successful local withdrawal returns the final unverified candidate snapshot.
#[derive(Debug)]
pub enum PresenceOutcome {
    Withdrawn {
        replies: u16,
        queries: u16,
        candidates: Vec<LanDiscoveredCandidate>,
    },
    ExistingResponse,
    CompetingProbe,
    Conflict,
}

/// Announce and discover on a single private IPv4 interface for 4..=120 seconds.
/// Use the local declaration's fingerprint, protocol and capabilities for selection.
/// No key proof, connection, registration, background task or automatic renewal.
pub fn presence_once(
    config: &MdnsConfig,
    announcement: &MdnsAnnouncement,
    duration: Duration,
    cancellation: &AtomicBool,
) -> Result<PresenceOutcome> {
    super::publish(config, announcement, duration, cancellation, Mode::Presence)
}

#[derive(Default)]
struct Schedule {
    next: Option<Duration>,
    last: Option<Duration>,
    queries: u16,
}

impl Schedule {
    fn start(&mut self, second_completion: Duration, jitter: Duration) {
        // Two nodes entering together need time to finish their positive-send cooldowns.
        self.next = Some(second_completion + SECOND + jitter);
    }

    fn wait(&self, now: Duration, end: Duration) -> Duration {
        let remaining = end.saturating_sub(now);
        match self.next {
            Some(next) if remaining > SECOND && next < end - SECOND && self.queries < 7 => {
                next.saturating_sub(now)
            }
            _ => remaining,
        }
    }

    fn sent(&mut self, completed: Duration) {
        // Measure from actual completions, including time suppressed by a live candidate.
        let interval = self.last.map_or(SECOND, |last| 2 * (completed - last));
        self.next = Some(completed + interval);
        self.last = Some(completed);
        self.queries += 1;
    }
}

fn time(now: &Sample) -> Result<CacheTime> {
    CacheTime::new(now.effective.as_secs(), now.elapsed.as_secs())
        .map_err(|_| MdnsError::ClockInvalid)
}

pub(super) struct Presence {
    intake: Intake,
    schedule: Schedule,
    last_view: Option<CacheTime>,
}

impl Presence {
    pub(super) fn new(declaration: &MdnsAnnouncement) -> Result<Self> {
        Ok(Self {
            intake: Intake::fresh(declaration.discovery_policy()?)?,
            schedule: Schedule::default(),
            last_view: None,
        })
    }

    pub(super) fn after_pair(&mut self, completed: Duration) -> Result<()> {
        let jitter = Duration::from_millis(u64::from(random_delay(reply_delay)?));
        self.schedule.start(completed, jitter);
        Ok(())
    }

    pub(super) fn receive(
        &mut self,
        channel: Channel,
        received: &ReceivedMdns,
        now: &Sample,
    ) -> Result<()> {
        if channel != Channel::Multicast {
            return Ok(());
        }
        for event in candidate_events(&received.bytes)? {
            // The raw wall still bounds future issue times. The effective clock additionally
            // spends elapsed lifetime after any forward jump, even while wall time stalls.
            self.intake
                .apply(event, received.source, time(now)?, now.wall.as_secs())?;
            self.last_view = None;
        }
        Ok(())
    }

    fn wait(&mut self, now: &Sample, end: Duration) -> Result<Duration> {
        let delay = self.schedule.wait(now.elapsed, end);
        if !delay.is_zero() || self.intake.is_empty_at(time(now)?)? {
            return Ok(delay);
        }
        // No known records are retransmitted. Listen passively until the cache empties.
        // The shared receive loop revisits this at least once per bounded poll timeout.
        Ok(end.saturating_sub(now.elapsed))
    }

    /// Called after both queues are drained. A zero wait forces another drain after dispatch.
    pub(super) fn browse(
        &mut self,
        live: &Live<'_>,
        clock: &mut Clock<'_>,
        window: &Window,
        now: &Sample,
    ) -> Result<Duration> {
        let wait = self.wait(now, window.end)?;
        if wait.is_zero()
            && live.io.send_browse_if(|| {
                let fresh = clock.sample()?;
                Ok(!clock.stopping()
                    && fresh.elapsed < window.end - SECOND
                    && self.wait(&fresh, window.end)?.is_zero())
            })?
        {
            let completed = clock.sample()?.elapsed;
            window.check_active(completed)?;
            self.schedule.sent(completed);
        }
        Ok(wait)
    }

    pub(super) fn refresh(&mut self, watch: &super::watch::Shared, now: &Sample) -> Result<()> {
        let current = time(now)?;
        if self.last_view != Some(current) {
            watch.active(self.intake.snapshot(current)?);
            self.last_view = Some(current);
        }
        Ok(())
    }

    fn snapshot(&mut self, now: &Sample) -> Result<Vec<LanDiscoveredCandidate>> {
        self.intake.snapshot(time(now)?)
    }

    pub(super) fn finish(mut self, now: &Sample, replies: u16) -> Result<PresenceOutcome> {
        Ok(PresenceOutcome::Withdrawn {
            replies,
            queries: self.schedule.queries,
            candidates: self.snapshot(now)?,
        })
    }
}

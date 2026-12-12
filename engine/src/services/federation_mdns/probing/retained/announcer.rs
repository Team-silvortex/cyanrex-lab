//! One explicit local publication. No external quiet handle, retry, renewal or peer trust.
use super::super::{probe_retained_guarded, random_delay, wall_time, Channel, Ingress};
use super::{
    cancelled, Live, MdnsAnnouncement, MdnsError, ProbeRunObservation, Result, RetainedProbeOutcome,
};
use crate::services::federation_mdns::{
    announcement::Sample, MdnsConfig, MdnsPublicationPlan, MdnsQueryResponse, ProbeObservation,
    PublicationStep, ResponseConflictObservation, MDNS_PORT,
};
use std::{
    sync::atomic::AtomicBool,
    time::{Duration, Instant},
};

mod presence;
#[cfg(test)]
mod tests;
mod watch;
use presence::Presence;
pub use presence::{presence_once, PresenceOutcome};
pub use watch::{PresencePhase, PresenceSnapshot, PresenceWatch};

#[derive(Clone, Copy)]
enum Mode<'a> {
    Announce,
    Presence,
    Watch(&'a watch::Shared),
}

const SECOND: Duration = Duration::from_secs(1);
const GRACE: Duration = Duration::from_millis(250);

/// Local observations only. Even a completed withdrawal is no evidence of remote delivery.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnnouncementOutcome {
    Withdrawn { replies: u16 },
    ExistingResponse,
    CompetingProbe,
    Conflict,
}

// Only this driver can construct an outgoing packet. The socket consumes it exactly once.
pub(in crate::services::federation_mdns) struct PreparedPublication(Vec<u8>);

impl PreparedPublication {
    pub(in crate::services::federation_mdns) fn bytes(&self) -> &[u8] {
        &self.0
    }
}

/// Probe a single declared private IPv4 endpoint, announce on the same interface and
/// withdraw once after 3..=30 seconds from first completion. The configured probe timeout
/// remains 1..=2 seconds. Conflicts, cancellation and errors stop silently without withdrawal.
pub fn announce_once(
    config: &MdnsConfig,
    announcement: &MdnsAnnouncement,
    duration: Duration,
    cancellation: &AtomicBool,
) -> Result<AnnouncementOutcome> {
    Ok(
        match publish(config, announcement, duration, cancellation, Mode::Announce)? {
            PresenceOutcome::Withdrawn { replies, .. } => {
                AnnouncementOutcome::Withdrawn { replies }
            }
            PresenceOutcome::ExistingResponse => AnnouncementOutcome::ExistingResponse,
            PresenceOutcome::CompetingProbe => AnnouncementOutcome::CompetingProbe,
            PresenceOutcome::Conflict => AnnouncementOutcome::Conflict,
        },
    )
}

fn validate(
    config: &MdnsConfig,
    announcement: &MdnsAnnouncement,
    duration: Duration,
    mode: Mode<'_>,
    wall: Duration,
) -> Result<Duration> {
    let range = match mode {
        Mode::Announce => 3 * SECOND..=30 * SECOND,
        Mode::Presence | Mode::Watch(_) => 4 * SECOND..=120 * SECOND,
    };
    if !range.contains(&duration)
        || !(SECOND..=2 * SECOND).contains(&config.timeout())
        || !announcement.matches_probe_source(config.local_address())
        || Duration::from_secs(u64::from(announcement.ttl_at(wall.as_secs())?)) < duration
    {
        return Err(MdnsError::InvalidConfig);
    }
    let expiry = Duration::from_secs(announcement.checked_expiry(wall.as_secs())?);
    if expiry.saturating_sub(wall) < duration + 3 * SECOND {
        return Err(MdnsError::InvalidConfig);
    }
    Ok(expiry)
}

fn publish(
    config: &MdnsConfig,
    announcement: &MdnsAnnouncement,
    duration: Duration,
    cancellation: &AtomicBool,
    mode: Mode<'_>,
) -> Result<PresenceOutcome> {
    cancelled(cancellation)?;
    let started = Instant::now();
    let wall = wall_time()?;
    let expiry = validate(config, announcement, duration, mode, wall)?;
    let discovery = match mode {
        Mode::Announce => None,
        Mode::Presence | Mode::Watch(_) => Some(Presence::new(announcement)?),
    };

    // The initial five-second budget includes probing. Every probe check also advances
    // the publication clock, so a wall jump followed by a stall cannot renew the lease.
    let mut clock = Clock {
        started,
        cancellation,
        watch: match mode {
            Mode::Watch(shared) => Some(shared),
            _ => None,
        },
        plan: announcement.publication_plan(wall, 5 * SECOND)?,
    };
    let mut retained =
        match probe_retained_guarded(config, announcement, cancellation, &mut || {
            clock.sample()?;
            clock.check_start()
        })? {
            RetainedProbeOutcome::Quiet(handle) => handle,
            RetainedProbeOutcome::ExistingResponse => return Ok(PresenceOutcome::ExistingResponse),
            RetainedProbeOutcome::CompetingProbe => return Ok(PresenceOutcome::CompetingProbe),
        };
    match retained.review(cancellation)? {
        ProbeRunObservation::ExistingResponse => return Ok(PresenceOutcome::ExistingResponse),
        ProbeRunObservation::CompetingProbe => return Ok(PresenceOutcome::CompetingProbe),
        ProbeRunObservation::NoConflictObserved => {}
    }
    let mut live = retained.live.take().ok_or(MdnsError::Closed)?;
    if live.controller.is_some() {
        return Err(MdnsError::Closed);
    }
    let sample = clock.sample()?;
    let PublicationStep::Announcement { ordinal: 1, bytes } =
        clock.plan.poll(sample.elapsed, sample.wall, false)?
    else {
        return Err(MdnsError::Closed);
    };
    live.io.send_publication(PreparedPublication(bytes), || {
        let elapsed = live.started.elapsed();
        live.bounds.window.check(elapsed)?;
        live.bounds.limits.check(elapsed, wall_time()?)?;
        let fresh = clock.before_positive(live.announcement, &sample)?;
        if expiry.saturating_sub(fresh.effective) < duration + GRACE {
            return Err(MdnsError::ClockInvalid);
        }
        clock.check_start()
    })?;
    let first = clock.completed()?;
    if let Some(watch) = clock.watch {
        watch.active(Vec::new());
    }
    let window = Window::new(first, duration);
    run_active(live, clock, window, discovery)
}

struct Clock<'a> {
    started: Instant,
    cancellation: &'a AtomicBool,
    watch: Option<&'a watch::Shared>,
    plan: MdnsPublicationPlan<'a>,
}

impl Clock<'_> {
    fn stopping(&self) -> bool {
        self.watch.and_then(watch::Shared::stop_at).is_some()
    }

    fn check_start(&self) -> Result<()> {
        if self.stopping() {
            return Err(MdnsError::Cancelled);
        }
        Ok(())
    }

    fn sample(&mut self) -> Result<Sample> {
        cancelled(self.cancellation)?;
        let elapsed = self.started.elapsed();
        let wall = wall_time()?;
        let effective = self.plan.advance(elapsed, wall, false)?;
        Ok(Sample {
            elapsed,
            wall,
            effective,
        })
    }

    fn before_positive(
        &mut self,
        declaration: &MdnsAnnouncement,
        prepared: &Sample,
    ) -> Result<Sample> {
        let now = self.sample()?;
        if declaration.ttl_at(now.effective.as_secs())?
            != declaration.ttl_at(prepared.effective.as_secs())?
        {
            return Err(MdnsError::ClockInvalid);
        }
        Ok(now)
    }

    fn completed(&mut self) -> Result<Duration> {
        let now = self.sample()?;
        self.plan.record_completion(now.elapsed, now.wall, false)?;
        Ok(now.elapsed)
    }
}

struct Window {
    end: Duration,
    last_sent: Duration,
    pair_complete: bool,
}

impl Window {
    fn new(first: Duration, duration: Duration) -> Self {
        Self {
            end: first + duration,
            last_sent: first,
            pair_complete: false,
        }
    }

    fn may_send_positive(&self, now: Duration) -> bool {
        now >= self.last_sent + SECOND && now < self.end - SECOND
    }

    fn shorten(&mut self, requested: Duration) {
        self.end = self.end.min(requested.max(self.last_sent + SECOND));
    }

    fn check_active(&self, now: Duration) -> Result<()> {
        if now >= self.end {
            return Err(MdnsError::DeadlineExceeded);
        }
        Ok(())
    }

    fn check_withdrawal(&self, now: Duration) -> Result<()> {
        if now < self.end || now >= self.end + GRACE || now < self.last_sent + SECOND {
            return Err(MdnsError::DeadlineExceeded);
        }
        Ok(())
    }
}

// 648 equiprobable values for each millisecond in 20..=120, excluding the incomplete tail.
fn reply_delay(raw: u16) -> Option<u16> {
    (raw < 648 * 101).then_some(20 + raw % 101)
}

struct Pending {
    query: Vec<u8>,
    due: Duration,
}

impl Pending {
    fn eligible(&self, window: &Window, now: Duration) -> bool {
        now >= self.due && now < self.due + GRACE && window.may_send_positive(now)
    }
}

fn observe(
    live: &mut Live<'_>,
    clock: &mut Clock<'_>,
    window: &Window,
    pending: &mut Option<Pending>,
    discovery: &mut Option<Presence>,
    batch: Vec<Ingress>,
) -> Result<bool> {
    // Charge both queues, even rejected datagrams, before making any decision.
    let elapsed = live.started.elapsed();
    for item in &batch {
        if !matches!(item.received, Ok(None)) {
            live.bounds.limits.admit(elapsed)?;
        }
    }
    for packet in batch {
        let Some(received) = packet.received? else {
            continue;
        };
        let bytes = &received.bytes;
        let now = clock.sample()?;
        if bytes.get(2).is_some_and(|flags| flags & 0x80 != 0) {
            if clock
                .plan
                .observe_response(bytes, now.elapsed, now.wall, false)?
                == ResponseConflictObservation::ConflictingRecord
            {
                return Ok(true);
            }
            if let Some(discovery) = discovery {
                discovery.receive(packet.channel, &received, &now)?;
            }
            continue;
        }
        // Both receivers already verified source port, destination, link TTL and interface.
        let multicast = packet.channel == Channel::Multicast;
        match clock
            .plan
            .prepare_query(bytes, MDNS_PORT, multicast, now.elapsed, now.wall, false)?
        {
            Some(MdnsQueryResponse::RequiresContext(context)) if context.authority_records => {
                if live.announcement.observe_probe_packet(bytes)?
                    == ProbeObservation::CompetingProbe
                {
                    return Ok(true);
                }
            }
            Some(MdnsQueryResponse::Packet(_))
                if multicast
                    && window.pair_complete
                    && pending.is_none()
                    && window.may_send_positive(now.elapsed) =>
            {
                let delay = Duration::from_millis(u64::from(random_delay(reply_delay)?));
                *pending = Some(Pending {
                    query: received.bytes,
                    due: now.elapsed + delay,
                });
            }
            _ => {}
        }
    }
    Ok(false)
}

fn run_active(
    mut live: Live<'_>,
    mut clock: Clock<'_>,
    mut window: Window,
    mut discovery: Option<Presence>,
) -> Result<PresenceOutcome> {
    let mut pending = None;
    let mut replies = 0;
    let mut wait = Duration::ZERO;
    loop {
        let now = clock.sample()?;
        if now.elapsed >= window.end + GRACE {
            return Err(MdnsError::DeadlineExceeded);
        }
        let batch = live
            .io
            .receive_ready(wait.min(window.end.saturating_sub(now.elapsed)))?;
        // A timer never outranks a conflict. Drain both queues to a fresh zero-wait poll
        // before any send, still subject to the original quota and the absolute end.
        if !batch.is_empty() {
            if observe(
                &mut live,
                &mut clock,
                &window,
                &mut pending,
                &mut discovery,
                batch,
            )? {
                return Ok(PresenceOutcome::Conflict);
            }
            wait = Duration::ZERO;
            continue;
        }
        if !wait.is_zero() {
            wait = Duration::ZERO;
            continue;
        }
        let stop = clock.watch.and_then(watch::Shared::stop_at);
        if let Some(at) = stop {
            window.shorten(at.saturating_duration_since(clock.started));
        }
        let now = clock.sample()?;
        if now.elapsed >= window.end {
            if !window.pair_complete && stop.is_none() {
                return Err(MdnsError::DeadlineExceeded);
            }
            let finished = withdraw(&live, &mut clock, &window, now)?;
            let outcome = match discovery {
                Some(discovery) => discovery.finish(&finished, replies)?,
                None => PresenceOutcome::Withdrawn {
                    replies,
                    queries: 0,
                    candidates: Vec::new(),
                },
            };
            cancelled(clock.cancellation)?;
            return Ok(outcome);
        }
        if stop.is_some() {
            // Keep draining both queues until the cooldown ends. Never poll a
            // pending second announcement again after a stop at its send gate.
            wait = window.end - now.elapsed;
            continue;
        }
        if let (Some(watch), Some(discovery)) = (clock.watch, &mut discovery) {
            discovery.refresh(watch, &now)?;
        }
        match clock.plan.poll(now.elapsed, now.wall, false)? {
            PublicationStep::Wait(delay) => wait = delay,
            PublicationStep::Announcement { ordinal: 2, bytes } => {
                let sent = live.io.send_positive_if(PreparedPublication(bytes), || {
                    let fresh = clock.before_positive(live.announcement, &now)?;
                    if clock.stopping() {
                        return Ok(false);
                    }
                    if !window.may_send_positive(fresh.elapsed) {
                        return Err(MdnsError::DeadlineExceeded);
                    }
                    Ok(true)
                })?;
                if !sent {
                    continue;
                }
                window.last_sent = clock.completed()?;
                window.pair_complete = true;
                if let Some(discovery) = &mut discovery {
                    discovery.after_pair(window.last_sent)?;
                }
            }
            PublicationStep::Announcement { .. } => return Err(MdnsError::Closed),
            PublicationStep::Ready => {
                let browse_wait = match &mut discovery {
                    Some(discovery) => discovery.browse(&live, &mut clock, &window, &now)?,
                    None => window.end - now.elapsed,
                };
                if browse_wait.is_zero() {
                    continue;
                }
                let Some(request) = pending.take() else {
                    wait = browse_wait;
                    continue;
                };
                if now.elapsed < request.due {
                    wait = (request.due - now.elapsed).min(browse_wait);
                    pending = Some(request);
                    continue;
                }
                if !request.eligible(&window, now.elapsed) {
                    continue;
                }
                // Recompute TTL, known-answer suppression and dependencies at dispatch.
                let Some(MdnsQueryResponse::Packet(bytes)) = clock.plan.prepare_query(
                    &request.query,
                    MDNS_PORT,
                    true,
                    now.elapsed,
                    now.wall,
                    false,
                )?
                else {
                    continue;
                };
                let sent = live.io.send_positive_if(PreparedPublication(bytes), || {
                    let fresh = clock.before_positive(live.announcement, &now)?;
                    Ok(!clock.stopping() && request.eligible(&window, fresh.elapsed))
                })?;
                if !sent {
                    continue;
                }
                window.last_sent = clock.sample()?.elapsed;
                window.check_active(window.last_sent)?;
                replies += 1;
            }
        }
    }
}

fn withdraw(
    live: &Live<'_>,
    clock: &mut Clock<'_>,
    window: &Window,
    now: Sample,
) -> Result<Sample> {
    window.check_withdrawal(now.elapsed)?;
    let bytes = clock
        .plan
        .withdraw(now.elapsed, now.wall, false)?
        .ok_or(MdnsError::Closed)?;
    // The plan has irreversibly closed. Keep checking its last effective time and
    // original F0 expiry around the sole goodbye, without creating another plan.
    let mut previous = now;
    let mut check = || {
        cancelled(clock.cancellation)?;
        let elapsed = clock.started.elapsed();
        window.check_withdrawal(elapsed)?;
        previous = previous.next(elapsed, wall_time()?)?;
        live.announcement
            .probe_remaining(live.interface.local_address(), previous.effective.as_secs())?;
        Ok(())
    };
    live.io
        .send_publication(PreparedPublication(bytes), &mut check)?;
    check()?;
    Ok(previous)
}

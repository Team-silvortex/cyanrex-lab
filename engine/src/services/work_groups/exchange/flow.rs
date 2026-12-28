//! One pending note per connection. State changes, including refusal and
//! publication, invalidate the version that authorized the previous decision.
use super::{
    fresh,
    wire::{Frame, Notice},
    Contact, Error, EventId, Group, QuoteSource, Result, Scope, Step,
};
use serde::Serialize;
use std::time::Duration;

// No human interaction is needed between the last signed Send and the
// matching text frame. Foreground polls must not renew this short window.
const RELEASE: Duration = Duration::from_secs(10);

#[derive(PartialEq, Eq, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Phase {
    Idle,
    Starting,
    Listening,
    Ready,
    Offered,
    Requested,
    Accepted,
    Approved,
    Sending,
    Receiving,
    Sent,
    Preview,
    Posted,
    Confirmed,
    Declined,
    Checking,
    Unknown,
    Interrupted,
    Unpaired,
    Setup,
    Busy,
}

pub(super) struct Flow {
    pub version: EventId,
    pub phase: Phase,
    pub peer: Option<Scope>,
    pub note: Option<Notice>,
    pub body: Option<String>,
    pub operation: Option<EventId>,
    releasing: Option<Duration>,
}

impl Contact {
    pub fn source(&self, message: EventId) -> QuoteSource {
        QuoteSource {
            authority: self.peer_authority,
            group: self.peer_group,
            message,
        }
    }
}

impl Flow {
    pub fn new(phase: Phase) -> Self {
        Self {
            version: fresh(),
            phase,
            peer: None,
            note: None,
            body: None,
            operation: None,
            releasing: None,
        }
    }
    pub fn advance(&mut self, phase: Phase) {
        self.phase = phase;
        self.version = fresh();
        self.body = None;
        self.operation = None;
        self.releasing = None;
    }
    fn begin_release(&mut self, phase: Phase) -> Result<()> {
        let started = super::time()?;
        self.advance(phase);
        self.releasing = Some(started);
        Ok(())
    }
    pub fn timely(&self, now: Duration) -> bool {
        match (self.phase, self.releasing) {
            (Phase::Sending | Phase::Receiving, Some(start)) => {
                now >= start && now - start < RELEASE
            }
            (Phase::Sending | Phase::Receiving, None) => false,
            (_, started) => started.is_none(),
        }
    }
    pub fn ready(&mut self, peer: Scope) -> Result<()> {
        if !matches!(self.phase, Phase::Starting | Phase::Listening)
            || !(1..=32).contains(&peer.size)
            || peer.audience < peer.size
        {
            return Err(Error::Invalid);
        }
        self.peer = Some(peer);
        self.advance(Phase::Ready);
        Ok(())
    }
    fn free(&self) -> bool {
        use Phase::*;
        self.peer.is_some() && matches!(self.phase, Ready | Declined | Posted | Confirmed | Unknown)
    }
    fn current(&self) -> Result<&Notice> {
        self.note.as_ref().ok_or(Error::Stale)
    }

    pub fn local(&mut self, room: &Group, step: Step) -> Result<Frame> {
        use Phase::*;
        let frame = match step {
            Step::Offer { message, .. } | Step::Lookup { message, .. } if self.free() => {
                let note = Notice::new(message, room.original(message)?);
                self.note = Some(note.clone());
                if matches!(step, Step::Lookup { .. }) {
                    self.advance(Checking);
                    Frame::Lookup { note }
                } else {
                    self.advance(Offered);
                    Frame::Offer { note }
                }
            }
            Step::Allow { .. } if self.phase == Requested => {
                let round = self.current()?.round;
                self.advance(Accepted);
                Frame::Allow { round }
            }
            Step::Decline { .. }
                if matches!(self.phase, Requested | Accepted | Receiving | Preview) =>
            {
                let round = self.current()?.round;
                self.advance(Declined);
                Frame::Decline { round }
            }
            Step::Send { .. } if self.phase == Approved => {
                // The approval may have been withdrawn while the sender read the
                // confirmation dialog. Ask again on this stream before reading text.
                let round = self.current()?.round;
                self.begin_release(Sending)?;
                Frame::Recheck { round }
            }
            _ => return Err(Error::Stale),
        };
        Ok(frame)
    }

    pub fn receive(
        &mut self,
        room: &Group,
        contact: &Contact,
        frame: Frame,
    ) -> Result<Option<Frame>> {
        use Phase::*;
        if !self.timely(super::time()?) {
            return Err(Error::Stale);
        }
        let offer = matches!(frame, Frame::Offer { .. });
        match frame {
            Frame::Offer { note } | Frame::Lookup { note } if self.free() && note.valid() => {
                let operation =
                    room.recorded(contact.source(note.message), &note.digest, note.bytes)?;
                if !offer || operation.is_some() {
                    // A read-only reconciliation must never replace a local draft, invite
                    // a second publish or trigger any content transfer.
                    return Ok(Some(Frame::Receipt { note, operation }));
                }
                self.note = Some(note);
                self.advance(Requested);
            }
            Frame::Allow { round } if self.phase == Offered && self.current()?.round == round => {
                self.advance(Approved);
            }
            Frame::Decline { round }
                if matches!(self.phase, Offered | Approved | Sending | Sent)
                    && self.current()?.round == round =>
            {
                self.advance(Declined);
            }
            Frame::Recheck { round }
                if self.phase == Accepted && self.current()?.round == round =>
            {
                self.begin_release(Receiving)?;
                return Ok(Some(Frame::Permit { round }));
            }
            Frame::Permit { round } if self.phase == Sending && self.current()?.round == round => {
                let note = self.current()?;
                let text = room.original(note.message)?;
                if !note.matches(text) {
                    return Err(Error::Stale);
                }
                self.advance(Sent);
                return Ok(Some(Frame::Text {
                    round,
                    text: text.to_owned(),
                }));
            }
            Frame::Text { round, text }
                if self.phase == Receiving
                    && self.current()?.round == round
                    && self.current()?.matches(&text) =>
            {
                self.advance(Preview);
                self.body = Some(text);
            }
            Frame::Receipt { note, operation }
                if matches!(self.phase, Offered | Checking | Sent)
                    && self.current()? == &note
                    && (operation.is_some() || self.phase == Checking) =>
            {
                self.advance(if operation.is_some() {
                    Confirmed
                } else {
                    Unknown
                });
                self.operation = operation;
            }
            _ => return Err(Error::Stale),
        }
        Ok(None)
    }

    pub fn authorize(&self, contact: &Contact, source: QuoteSource, text: &str) -> Result<Notice> {
        let note = self.current()?;
        if self.phase != Phase::Preview
            || self.peer.is_none()
            || self.body.as_deref() != Some(text)
            || contact.source(note.message) != source
            || !note.matches(text)
        {
            return Err(Error::Stale);
        }
        Ok(note.clone())
    }

    pub fn published(&mut self, note: Notice, operation: EventId) -> Frame {
        self.advance(Phase::Posted);
        self.operation = Some(operation);
        Frame::Receipt {
            note,
            operation: Some(operation),
        }
    }
}

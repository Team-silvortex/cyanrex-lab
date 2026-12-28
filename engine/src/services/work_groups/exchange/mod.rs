//! Opt-in, single-contact text exchange. All user decisions go through the local
//! challenge/signature service. A peer can only advance volatile transfer state.
mod channel;
mod contact;
mod flow;
#[cfg(test)]
mod tests;
mod tls;
mod wire;

use super::{
    digest, now, rules, AuthorityId, Error, EventId, Group, Journal, Request, Result, Service,
    WorkKey, WorkspaceId,
};
use crate::{
    models::collaboration::group::{Action, QuoteSource, Step},
    services::federation_identity::proof::boot_time,
};
use contact::Verified;
use flow::{Flow, Phase};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{sync::Arc, time::Duration};
use tokio::sync::{oneshot, Notify};
use wire::{Frame, Notice};

pub use channel::Job;
pub use contact::{Contact, Endpoint};
pub use tls::{Material, ReadMaterial};

const LIFETIME: Duration = Duration::from_secs(300);
const FOREGROUND: Duration = Duration::from_secs(20);

fn fresh() -> EventId {
    // A v4 UUID always has a nonzero version nibble.
    uuid::Uuid::new_v4().try_into().expect("non-nil v4 event")
}
fn time() -> Result<Duration> {
    boot_time().map_err(|_| Error::Unavailable)
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct Scope {
    pub(super) term: EventId,
    pub(super) audience: u32,
    pub(super) size: u32,
}

struct Live {
    id: EventId,
    viewer: EventId,
    scope: Scope,
    started: Duration,
    seen: Duration,
    verified: Arc<Verified>,
    notify: Arc<Notify>,
    // Dropping this sender closes the socket worker, even while waiting for accept.
    _cancel: oneshot::Sender<()>,
    pending: Option<Frame>,
}

fn active_window(started: Duration, seen: Duration, current: Duration) -> bool {
    started <= seen
        && seen <= current
        && current - seen < FOREGROUND
        && current - started < LIFETIME
}

impl Live {
    fn queue(&mut self, frame: Frame) {
        self.pending = Some(frame);
        self.notify.notify_one();
    }
}

pub(super) struct Desk {
    contact: Arc<Contact>,
    binding: [u8; 32],
    material: ReadMaterial,
    flow: Flow,
    live: Option<Live>,
    worker: Option<EventId>,
    job: Option<Job>,
}

impl Desk {
    pub(super) fn visible(
        &self,
        room: &Group,
        actor: WorkKey,
        group: WorkspaceId,
        at: u64,
    ) -> bool {
        self.contact.group == group && self.contact.owner == actor && room.scope(actor, at).is_ok()
    }

    fn current(&self, room: &Group, at: u64) -> Result<()> {
        let live = self.live.as_ref().ok_or(Error::Stale)?;
        if room.scope(self.contact.owner, at)? != live.scope {
            return Err(Error::Stale);
        }
        live.verified.check()?;
        let current = time()?;
        if !active_window(live.started, live.seen, current) || !self.flow.timely(current) {
            return Err(Error::Stale);
        }
        Ok(())
    }

    fn stop(&mut self, phase: Phase) {
        self.live = None;
        self.flow = Flow::new(phase);
        if self.job.take().is_some() {
            self.worker = None;
        }
    }

    fn start(&mut self, viewer: EventId, scope: Scope) -> Result<()> {
        if self.live.is_some() || self.worker.is_some() {
            return Err(Error::Busy);
        }
        let verified = self.contact.verify()?;
        let tls = tls::Tls::new(&self.contact, (self.material)(&self.contact.endpoint)?)?;
        let (tx, cancel) = oneshot::channel();
        let notify = Arc::new(Notify::new());
        let id = fresh();
        let started = time()?;
        verified.check()?;
        self.live = Some(Live {
            id,
            viewer,
            scope,
            started,
            seen: started,
            verified: verified.clone(),
            notify: notify.clone(),
            _cancel: tx,
            pending: None,
        });
        self.worker = Some(id);
        self.flow = Flow::new(Phase::Starting);
        self.job = Some(Job {
            id,
            scope,
            verified,
            tls,
            notify,
            cancel,
            contact: self.contact.clone(),
            binding: self.binding,
        });
        Ok(())
    }

    fn project(&self, viewer: EventId) -> Value {
        let c = &self.contact;
        let busy = self.live.as_ref().is_some_and(|live| live.viewer != viewer);
        let f = &self.flow;
        let mut data = json!({
            "group":c.group,"owner":c.owner,"local_node":c.local_node,
            "peer_authority":c.peer_authority,"peer_group":c.peer_group,"peer_owner":c.peer_owner,
            "peer_node":c.peer_node, "label":c.label, "protocol":c.protocol,"revision":c.revision,
            "role":if c.endpoint.listener() {"listen"}else{"connect"},
            "connection":self.live.as_ref().map(|live|live.id),
            "version":f.version,"phase":if busy {Phase::Busy}else{f.phase},
        });
        if !busy {
            data["peer"] = json!(f.peer);
            data["note"] = json!(f.note);
            data["text"] = json!(f.body);
            data["operation"] = json!(f.operation);
        }
        data
    }

    fn act(
        &mut self,
        room: &Group,
        scope: Scope,
        at: u64,
        viewer: EventId,
        step: Step,
    ) -> Result<Value> {
        if self.live.is_some() && self.current(room, at).is_err() {
            self.stop(Phase::Interrupted);
        }
        if let Some(live) = self.live.as_mut().filter(|l| l.viewer == viewer) {
            live.seen = time()?;
        }
        let version = match step {
            Step::View {} => return Ok(self.project(viewer)),
            // A revocation fences this connection, even as an offer changes
            // phase. Never let an old decision terminate a new connection.
            Step::End { connection } => {
                if self.live.as_ref().is_none_or(|live| live.id != connection) {
                    return Err(Error::Stale);
                }
                self.stop(Phase::Idle);
                return Ok(self.project(viewer));
            }
            Step::Start { version }
            | Step::Offer { version, .. }
            | Step::Lookup { version, .. }
            | Step::Allow { version }
            | Step::Decline { version }
            | Step::Send { version } => version,
        };
        if version != self.flow.version {
            return Err(Error::Stale);
        }
        match step {
            Step::Start { .. } => match self.start(viewer, scope) {
                Ok(()) => {}
                Err(Error::Denied) => self.stop(Phase::Unpaired),
                Err(Error::Invalid | Error::Unavailable) => self.stop(Phase::Setup),
                Err(error) => return Err(error),
            },
            _ => {
                let live = self
                    .live
                    .as_mut()
                    .filter(|l| l.viewer == viewer)
                    .ok_or(Error::Denied)?;
                if live.pending.is_some() {
                    return Err(Error::Busy);
                }
                live.queue(self.flow.local(room, step)?);
            }
        }
        Ok(self.project(viewer))
    }
}

pub(super) struct Approval {
    version: EventId,
    note: Notice,
}

impl<J: Journal> Service<J> {
    /// Called by the private file loader, never by the browser or another host.
    pub fn enable_exchange(&mut self, contact: Contact, material: ReadMaterial) -> Result<()> {
        if self.exchange.is_some() {
            return Err(Error::Busy);
        }
        let authority = self.ledger.config.authority;
        contact.validate(authority)?;
        self.exchange = Some(Desk {
            binding: contact.binding(authority)?,
            contact: Arc::new(contact),
            material,
            flow: Flow::new(Phase::Idle),
            live: None,
            worker: None,
            job: None,
        });
        Ok(())
    }

    pub fn take_exchange_job(&mut self) -> Option<Job> {
        self.exchange.as_mut()?.job.take()
    }

    pub(super) fn exchange_step(&mut self, actor: WorkKey, at: u64, req: Request) -> Result<Value> {
        let Request::Exchange {
            group,
            term,
            audience,
            viewer,
            step,
        } = req
        else {
            return Err(Error::Invalid);
        };
        let desk = self
            .exchange
            .as_mut()
            .filter(|d| d.contact.group == group && d.contact.owner == actor)
            .ok_or(Error::Denied)?;
        let room = self.book.room(group)?;
        let scope = room.scope(actor, at)?;
        if scope.term != term || scope.audience != audience {
            return Err(Error::Stale);
        }
        desk.act(room, scope, at, viewer, step)
    }

    pub(super) fn approval(
        &self,
        actor: WorkKey,
        at: u64,
        request: &Request,
    ) -> Result<Option<Approval>> {
        let Request::Change {
            group,
            action:
                Action::Quote {
                    source,
                    text,
                    viewer,
                    version,
                },
            ..
        } = request
        else {
            return Ok(None);
        };
        let desk = self
            .exchange
            .as_ref()
            .filter(|d| d.contact.group == *group && d.contact.owner == actor)
            .ok_or(Error::Denied)?;
        desk.current(self.book.room(*group)?, at)?;
        let live = desk
            .live
            .as_ref()
            .filter(|l| l.viewer == *viewer)
            .ok_or(Error::Denied)?;
        if desk.flow.version != *version || live.pending.is_some() {
            return Err(Error::Stale);
        }
        let note = desk.flow.authorize(&desk.contact, *source, text)?;
        Ok(Some(Approval {
            version: *version,
            note,
        }))
    }

    pub(super) fn recheck(&self, approval: &Option<Approval>) -> Result<()> {
        if let Some(token) = approval {
            let desk = self
                .exchange
                .as_ref()
                .filter(|d| d.flow.version == token.version)
                .ok_or(Error::Stale)?;
            desk.current(self.book.room(desk.contact.group)?, now()?)?;
        }
        Ok(())
    }

    // Runs under the journal writer lock after durable install and successful readback.
    pub(super) fn after_publish(&mut self, scope: rules::Context, approval: Option<Approval>) {
        let Some(desk) = self
            .exchange
            .as_mut()
            .filter(|d| d.contact.group == scope.group && d.live.is_some())
        else {
            return;
        };
        if self
            .book
            .room(scope.group)
            .and_then(|room| desk.current(room, now()?))
            .is_err()
        {
            desk.stop(Phase::Interrupted);
            return;
        }
        if let (Some(token), Some(live)) = (approval, &mut desk.live) {
            live.queue(desk.flow.published(token.note, scope.operation));
        }
    }
}

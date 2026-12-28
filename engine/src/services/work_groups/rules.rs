//! All checks here run on a prospective copy of exactly one group while the host owns
//! its writer slot. The live view changes only after durable publication and readback.
mod archive;
mod exchange;
#[cfg(test)]
mod tests;
mod view;

use super::{Error, Result};
use crate::models::collaboration::{
    group::{Action, QuoteSource, TextCopy, WorkKey},
    EventId, WorkspaceId,
};
use serde::Serialize;
use std::{collections::BTreeMap, sync::Arc};

const MAX_MEMBERS: usize = 32;
const INTERVAL: u64 = 7 * 24 * 60 * 60;

#[derive(Default)]
pub(super) struct Book {
    pub groups: BTreeMap<WorkspaceId, Group>,
    pub receipts: BTreeMap<EventId, (WorkKey, String)>,
}

#[derive(Clone, Copy)]
pub(super) struct Context {
    pub actor: WorkKey,
    pub operation: EventId,
    pub group: WorkspaceId,
    pub term: Option<EventId>,
    pub audience: u32,
    pub now: u64,
}

#[derive(Clone, Serialize)]
struct Member {
    actor: WorkKey,
    term: EventId,
    alias: String,
    #[serde(skip)]
    since: u32,
}
#[derive(Clone, Serialize)]
struct Invitation {
    invitation: EventId,
    recipient: WorkKey,
    expires: u64,
}
#[derive(Clone, Serialize)]
struct Mandate {
    mandate: EventId,
    from: EventId,
    to: EventId,
}
#[derive(Clone, Serialize)]
struct Post {
    message: EventId,
    sender: Member,
    on_behalf: Option<Member>,
    #[serde(skip_serializing_if = "Option::is_none")]
    source: Option<QuoteSource>,
    text: String,
    at: u64,
    #[serde(skip)]
    audience: u32,
}
#[derive(Clone)]
struct Archive {
    archive: EventId,
    by: Member,
    audience: u32,
    copy: Arc<TextCopy>,
    at: u64,
}
#[derive(Clone, Serialize)]
struct Check {
    operation: EventId,
    archive: EventId,
    checksum: String,
    at: u64,
}
#[derive(Clone, Serialize)]
struct Offer {
    checks: Vec<Check>,
    offer: EventId,
    target: EventId,
    expires: u64,
}

#[derive(Clone, Serialize)]
struct Handover {
    previous: Member,
    accepted_by: EventId,
    operation: EventId,
    offer: EventId,
    checks: Vec<Check>,
    at: u64,
}

#[derive(Clone)]
pub(super) struct Group {
    group: WorkspaceId,
    name: String,
    owner: EventId,
    audience: u32,
    members: Vec<Member>,
    invitations: Vec<Invitation>,
    mandates: Vec<Mandate>,
    messages: Vec<Post>,
    archives: Vec<Archive>,
    offer: Option<Offer>,
    handover: Option<Handover>,
}

pub(super) fn label(s: &str, limit: usize) -> Result<()> {
    if s.trim().is_empty()
        || s.trim() != s
        || s.len() > limit
        || s.chars()
            .any(|c| c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}'))
    {
        return Err(Error::Invalid);
    }
    Ok(())
}

pub(super) fn text_valid(s: &str) -> bool {
    !s.chars()
        .any(|c| c.is_control() && !matches!(c, '\r' | '\n' | '\t'))
}

impl Book {
    pub fn prepare(&self, founder: WorkKey, c: Context, action: Action) -> Result<Group> {
        if let Action::Create { name, alias } = action {
            if c.actor != founder || c.term.is_some() || c.audience != 0 {
                return Err(Error::Denied);
            }
            if c.group.as_uuid() != c.operation.as_uuid() || self.groups.contains_key(&c.group) {
                return Err(Error::Stale);
            }
            if self.groups.len() >= 16 {
                return Err(Error::Full);
            }
            label(&name, 128)?;
            label(&alias, 96)?;
            return Ok(Group {
                group: c.group,
                name,
                owner: c.operation,
                audience: 1,
                members: vec![Member {
                    actor: c.actor,
                    term: c.operation,
                    alias,
                    since: 1,
                }],
                invitations: vec![],
                mandates: vec![],
                messages: vec![],
                archives: vec![],
                offer: None,
                handover: None,
            });
        }
        let mut next = self.groups.get(&c.group).ok_or(Error::Denied)?.clone();
        next.invitations.retain(|i| i.expires > c.now);
        if next.offer.as_ref().is_some_and(|o| o.expires <= c.now) {
            next.offer = None;
        }
        next.change(c, action)?;
        Ok(next)
    }
}

impl Group {
    fn by_term(&self, term: EventId) -> Result<&Member> {
        self.members
            .iter()
            .find(|m| m.term == term)
            .ok_or(Error::Denied)
    }
    fn member(&self, actor: WorkKey) -> Result<&Member> {
        self.members
            .iter()
            .find(|m| m.actor == actor)
            .ok_or(Error::Denied)
    }
    fn depart(&mut self, term: EventId) -> Result<()> {
        if term == self.owner {
            return Err(Error::Denied);
        }
        self.by_term(term)?;
        self.members.retain(|m| m.term != term);
        self.mandates.retain(|g| g.from != term && g.to != term);
        self.offer = None;
        self.audience += 1;
        Ok(())
    }
    fn answer(&mut self, c: Context, invitation: EventId, alias: Option<String>) -> Result<()> {
        if c.term.is_some() || c.audience != 0 || self.member(c.actor).is_ok() {
            return Err(Error::Denied);
        }
        let index = self
            .invitations
            .iter()
            .position(|i| i.recipient == c.actor && i.invitation == invitation)
            .ok_or(Error::Denied)?;
        self.invitations.remove(index);
        if let Some(alias) = alias {
            label(&alias, 96)?;
            if self.members.len() >= MAX_MEMBERS {
                return Err(Error::Full);
            }
            self.audience += 1;
            self.offer = None;
            self.members.push(Member {
                actor: c.actor,
                term: c.operation,
                alias,
                since: self.audience,
            });
        }
        Ok(())
    }
    fn change(&mut self, c: Context, action: Action) -> Result<()> {
        use Action::*;
        match action {
            Join { invitation, alias } => return self.answer(c, invitation, Some(alias)),
            Decline { invitation } => return self.answer(c, invitation, None),
            _ => {}
        }
        let me = self.member(c.actor)?.clone();
        if c.term != Some(me.term) {
            return Err(Error::Denied);
        }
        if c.audience != self.audience {
            return Err(Error::Stale);
        }
        let owner = me.term == self.owner;
        match action {
            Invite { recipient } if owner => {
                if self.member(recipient).is_ok()
                    || self.invitations.iter().any(|i| i.recipient == recipient)
                {
                    return Err(Error::Stale);
                }
                if self.invitations.len() + self.members.len() >= MAX_MEMBERS {
                    return Err(Error::Full);
                }
                self.invitations.push(Invitation {
                    invitation: c.operation,
                    recipient,
                    expires: c.now + INTERVAL,
                });
            }
            CancelInvite { invitation } if owner => {
                let pos = self
                    .invitations
                    .iter()
                    .position(|i| i.invitation == invitation)
                    .ok_or(Error::Stale)?;
                self.invitations.remove(pos);
            }
            Leave {} => self.depart(me.term)?,
            Remove { target } if owner => self.depart(target)?,
            Delegate { target } if me.term != target => {
                self.by_term(target)?;
                if self
                    .mandates
                    .iter()
                    .any(|m| m.from == me.term && m.to == target)
                {
                    return Err(Error::Stale);
                }
                if self.mandates.len() >= 32 {
                    return Err(Error::Full);
                }
                self.mandates.push(Mandate {
                    mandate: c.operation,
                    from: me.term,
                    to: target,
                });
            }
            Withdraw { mandate } => {
                let pos = self
                    .mandates
                    .iter()
                    .position(|m| m.mandate == mandate && (m.from == me.term || m.to == me.term))
                    .ok_or(Error::Denied)?;
                self.mandates.remove(pos);
            }
            Post { text, mandate } => {
                if text.len() > 4096 || text.trim().is_empty() || !text_valid(&text) {
                    return Err(Error::Invalid);
                }
                let on_behalf = mandate
                    .map(|id| {
                        let grant = self
                            .mandates
                            .iter()
                            .find(|m| m.mandate == id && m.to == me.term)
                            .ok_or(Error::Denied)?;
                        self.by_term(grant.from).cloned()
                    })
                    .transpose()?;
                if self.messages.len() >= 512 {
                    return Err(Error::Full);
                }
                self.messages.push(super::rules::Post {
                    message: c.operation,
                    sender: me,
                    on_behalf,
                    source: None,
                    text,
                    at: c.now,
                    audience: c.audience,
                });
            }
            Quote { source, text, .. } if owner && self.offer.is_none() => {
                self.quote(c, me, source, text)?;
            }
            Deliver { copy } => self.deliver(c, me, copy)?,
            Offer { target, archives } if owner && target != me.term => {
                self.by_term(target)?;
                if self.offer.is_some() || self.archives.iter().map(|a| a.archive).ne(archives) {
                    return Err(Error::Stale);
                }
                self.offer = Some(super::rules::Offer {
                    offer: c.operation,
                    checks: Vec::new(),
                    target,
                    expires: c.now + INTERVAL,
                });
            }
            CancelOffer { offer }
                if self
                    .offer
                    .as_ref()
                    .is_some_and(|o| o.offer == offer && (owner || o.target == me.term)) =>
            {
                self.offer = None;
            }
            Attest {
                offer,
                archive,
                trial: _,
                checksum,
            } => {
                let proposal = self
                    .offer
                    .as_mut()
                    .filter(|o| o.offer == offer && o.target == me.term)
                    .ok_or(Error::Denied)?;
                if proposal.checks.iter().any(|check| check.archive == archive)
                    || !self
                        .archives
                        .iter()
                        .any(|a| a.archive == archive && a.copy.checksum == checksum)
                {
                    return Err(Error::Stale);
                }
                proposal.checks.push(Check {
                    operation: c.operation,
                    archive,
                    checksum,
                    at: c.now,
                });
            }
            Accept { offer, verified } => {
                let proposal = self
                    .offer
                    .take()
                    .filter(|o| o.offer == offer && o.target == me.term)
                    .ok_or(Error::Denied)?;
                if proposal.checks.len() != self.archives.len()
                    || verified.len() != self.archives.len()
                    || verified
                        .iter()
                        .zip(&self.archives)
                        .any(|(v, a)| v.archive != a.archive || v.checksum != a.copy.checksum)
                {
                    return Err(Error::Stale);
                }
                let previous = self.owner;
                self.handover = Some(Handover {
                    previous: self.by_term(previous)?.clone(),
                    accepted_by: me.term,
                    operation: c.operation,
                    offer,
                    checks: proposal.checks,
                    at: c.now,
                });
                self.owner = me.term;
                self.invitations.clear();
                self.depart(previous)?;
            }
            _ => return Err(Error::Denied),
        }
        Ok(())
    }
}

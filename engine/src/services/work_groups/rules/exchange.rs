//! Projections for a single paired contact. Only the receiving owner's signed Quote
//! can create a local post. Replaying that local post needs no live contact.
use super::*;
use crate::services::work_groups::{digest, exchange::Scope};

impl Group {
    pub(in crate::services::work_groups) fn scope(
        &self,
        actor: WorkKey,
        now: u64,
    ) -> Result<Scope> {
        let me = self.member(actor)?;
        if me.term != self.owner || self.offer.as_ref().is_some_and(|o| o.expires > now) {
            return Err(Error::Denied);
        }
        Ok(Scope {
            term: me.term,
            audience: self.audience,
            size: self.members.len() as u32,
        })
    }

    pub(in crate::services::work_groups) fn original(&self, message: EventId) -> Result<&str> {
        self.messages
            .iter()
            .find(|p| {
                p.message == message
                    && p.sender.term == self.owner
                    && p.on_behalf.is_none()
                    && p.source.is_none()
            })
            .map(|p| p.text.as_str())
            .ok_or(Error::Denied)
    }

    /// Answer only for the exact previously confirmed import in this owner's term.
    pub(in crate::services::work_groups) fn recorded(
        &self,
        source: QuoteSource,
        hash: &str,
        bytes: u32,
    ) -> Result<Option<EventId>> {
        let Some(p) = self.messages.iter().find(|p| p.source == Some(source)) else {
            return Ok(None);
        };
        if p.sender.term != self.owner
            || p.text.len() != bytes as usize
            || digest(p.text.as_bytes()) != hash
        {
            return Err(Error::Stale);
        }
        Ok(Some(p.message))
    }

    pub(super) fn quote(
        &mut self,
        c: Context,
        me: Member,
        source: QuoteSource,
        text: String,
    ) -> Result<()> {
        if text.len() > 4096 || text.trim().is_empty() || !text_valid(&text) {
            return Err(Error::Invalid);
        }
        if self.messages.iter().any(|p| p.source == Some(source)) {
            return Err(Error::Stale);
        }
        if self.messages.len() >= 512 {
            return Err(Error::Full);
        }
        self.messages.push(Post {
            message: c.operation,
            sender: me,
            on_behalf: None,
            source: Some(source),
            text,
            at: c.now,
            audience: c.audience,
        });
        Ok(())
    }
}

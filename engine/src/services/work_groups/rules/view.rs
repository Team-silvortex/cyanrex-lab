//! Projection is performed before serialization. A pending invitation reveals only the
//! inviter, group name, lifetime and identifiers needed to accept or decline it.
use super::*;
use serde_json::{json, Value};

impl Book {
    pub(in crate::services::work_groups) fn home(
        &self,
        actor: WorkKey,
        founder: WorkKey,
        now: u64,
    ) -> Result<Value> {
        let mut groups = Vec::new();
        let mut invitations = Vec::new();
        for group in self.groups.values() {
            if let Ok(me) = group.member(actor) {
                groups.push(json!({"group":group.group,"name":group.name,"term":me.term,
                    "alias":me.alias,"owner":group.owner==me.term}));
            } else if let Some(i) = group
                .invitations
                .iter()
                .find(|i| i.recipient == actor && i.expires > now)
            {
                let owner = group.by_term(group.owner)?;
                invitations.push(
                    json!({"group":group.group,"name":group.name,"invitation":i.invitation,
                    "expires":i.expires,"sender":owner.actor,"alias":owner.alias}),
                );
            }
        }
        Ok(
            json!({"actor":actor,"can_create":actor==founder,"groups":groups,"invitations":invitations}),
        )
    }
}

impl Group {
    fn summary(&self, me: &Member, now: u64) -> Result<Value> {
        let owner = me.term == self.owner;
        let offer = self
            .offer
            .as_ref()
            .filter(|o| o.expires > now && (owner || o.target == me.term));
        let invitations = self
            .invitations
            .iter()
            .filter(|i| owner && i.expires > now)
            .collect::<Vec<_>>();
        let mandates = self
            .mandates
            .iter()
            .filter(|g| g.from == me.term || g.to == me.term)
            .collect::<Vec<_>>();
        let mut data = json!({"group":self.group,"name":self.name,"audience":self.audience,
            "owner":self.owner,"me":me.term,"members":self.members,
            "handover":if owner {self.handover.as_ref()} else {None},
            "invitations":invitations,"offer":offer,"mandates":mandates,
            "delivery_paused":self.offer.as_ref().is_some_and(|o|o.expires>now),
            "archives":self.archive_list(me,now)});
        // Hash only this member's projection. Private invitations and unrelated mandates
        // must not even change an observer's version.
        let version =
            super::super::digest(&serde_json::to_vec(&data).map_err(|_| Error::Unavailable)?);
        data["version"] = json!(version);
        Ok(data)
    }

    fn posts(&self, me: &Member, after: Option<EventId>) -> Result<Value> {
        let mut visible = self.messages.iter().filter(|p| p.audience >= me.since);
        if let Some(message) = after {
            if !visible.any(|p| p.message == message) {
                return Err(Error::Stale);
            }
        }
        Ok(json!(visible.collect::<Vec<_>>()))
    }

    pub(in crate::services::work_groups) fn open(&self, actor: WorkKey, now: u64) -> Result<Value> {
        let me = self.member(actor)?;
        let mut data = self.summary(me, now)?;
        data["messages"] = self.posts(me, None)?;
        Ok(data)
    }

    pub(in crate::services::work_groups) fn sync(
        &self,
        actor: WorkKey,
        term: EventId,
        version: &str,
        after: Option<EventId>,
        now: u64,
    ) -> Result<Value> {
        let me = self.member(actor)?;
        if me.term != term {
            return Err(Error::Denied);
        }
        if version.len() != 64
            || !version
                .bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
        {
            return Err(Error::Invalid);
        }
        let current = self.summary(me, now)?;
        let changed = current["version"] != version;
        let mut response = json!({"group":self.group,"term":me.term,"version":version,"after":after,"changed":changed});
        if !changed {
            response["messages"] = self.posts(me, after)?;
        }
        Ok(response)
    }
}

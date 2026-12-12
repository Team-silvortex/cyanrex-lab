//! Pull-based transactional outbox for owner-issued schema-3 grants.
//!
//! One immutable change row stores one event. The mutation verifies its exact event
//! projection after deferred work. Pulls recheck both the head and every change,
//! including acknowledged events. No second insert, migration or dispatch on open.
use super::{
    records::{invalid, reviewer_columns, Change, Selected},
    schema::SchemaPin,
    *,
};
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;

const BATCH_SIZE: usize = 8;

/// Historical transition metadata. An event never authorizes a read or a write.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct ReviewDelegationEvent {
    id: [u8; 32],
    delegation_id: ReviewDelegationId,
    revision: RevisionNumber,
    state: ReviewDelegationState,
    recorded_at: UtcTimestamp,
}

impl ReviewDelegationEvent {
    /// Stable across reopen and subsequent revocation. Scope the consumer's durable
    /// acknowledgements to one installation, owner account and participant filter.
    pub fn id(&self) -> [u8; 32] {
        self.id
    }
    pub fn delegation_id(&self) -> ReviewDelegationId {
        self.delegation_id
    }
    pub fn revision(&self) -> RevisionNumber {
        self.revision
    }
    pub fn state(&self) -> ReviewDelegationState {
        self.state
    }
    pub fn recorded_at(&self) -> UtcTimestamp {
        self.recorded_at
    }
}

/// At most eight events, ordered by delegation UUID then revision. A later
/// transaction may add a lower UUID. Only exact acknowledgements exclude events.
pub struct ReviewDelegationOutbox {
    events: Vec<ReviewDelegationEvent>,
    has_more: bool,
}

impl ReviewDelegationOutbox {
    pub fn events(&self) -> &[ReviewDelegationEvent] {
        &self.events
    }

    pub fn has_more(&self) -> bool {
        self.has_more
    }
}

pub(crate) struct PendingDelegationOutbox {
    schema: SchemaPin,
    owner: ReviewParticipantRef,
    inventory: Vec<ReviewDelegationEvent>,
}

impl PendingDelegationOutbox {
    /// Filter only after final observation. Even an acknowledged row must remain
    /// verifiable, and a revocation cannot be acknowledged before its issuance.
    pub(crate) fn batch(
        self,
        mut acknowledged: BTreeSet<[u8; 32]>,
    ) -> Result<ReviewDelegationOutbox> {
        let mut events = Vec::with_capacity(BATCH_SIZE);
        let mut has_more = false;
        let mut last_pending = None;
        for event in self.inventory {
            if acknowledged.remove(&event.id) {
                if last_pending == Some(event.delegation_id) {
                    return Err(ReviewDelegationStoreError::InvalidInput);
                }
                continue;
            }
            last_pending = Some(event.delegation_id);
            if events.len() < BATCH_SIZE {
                events.push(event);
            } else {
                has_more = true;
            }
        }
        if !acknowledged.is_empty() {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        Ok(ReviewDelegationOutbox { events, has_more })
    }
}

impl ReviewDelegationStore {
    /// The canonical Session payload covers the installation, scope, namespace,
    /// SQL origins, source, resource binding, UUID, issue time and exact intent.
    /// Exclude mutable head fields so revocation never changes the issue ID.
    fn event(&self, selected: &Selected, change: &Change) -> Result<ReviewDelegationEvent> {
        let record = &selected.record;
        let state = match u64::from(change.revision) {
            1 => ReviewDelegationState::Issued,
            2 => ReviewDelegationState::Revoked,
            _ => return Err(invalid()),
        };
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.review-delegation.event.v1\0");
        hash.update(u64::from(change.revision).to_be_bytes());
        hash.update(change.recorded_at.unix_seconds().to_be_bytes());
        hash.update(self.encode_intent(record.id, &change.intent, record.issued_at)?);
        Ok(ReviewDelegationEvent {
            id: hash.finalize().into(),
            delegation_id: record.id,
            revision: change.revision,
            state,
            recorded_at: change.recorded_at,
        })
    }

    pub(super) fn appended_event(
        &self,
        selected: &Selected,
    ) -> Result<Option<ReviewDelegationEvent>> {
        if self.session_binding.is_none() {
            return Ok(None);
        }
        let change = selected.changes.last().ok_or_else(invalid)?;
        if change.revision != selected.record.revision
            || change.actor != selected.record.intent.owner()
            || change.intent != selected.record.intent
        {
            return Err(invalid());
        }
        self.event(selected, change).map(Some)
    }

    pub(crate) fn check_event_ids(&self, ids: &[[u8; 32]]) -> Result<BTreeSet<[u8; 32]>> {
        if self.session_binding.is_none() || (self.participants.is_some() && self.pins.is_none()) {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        if ids.len() > self.max_delegations as usize * 2 {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        let unique = ids.iter().copied().collect::<BTreeSet<_>>();
        if unique.len() != ids.len() {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        Ok(unique)
    }

    async fn event_inventory(
        &self,
        tx: &mut Tx<'_>,
        owner: ReviewParticipantRef,
    ) -> Result<Vec<ReviewDelegationEvent>> {
        self.check_owner(owner)?;
        let people = self.participants.as_ref();
        if people.is_some_and(|bound| bound.owner != owner) {
            return Ok(Vec::new());
        }
        let (principals, accounts) = reviewer_columns(people);
        // Scope before payload decoding. An orphan attributed to this owner yields
        // a NULL id and invalidates the observation instead of silently losing an event.
        let rows = sqlx::query(
            "SELECT DISTINCT h.delegation_id FROM collaboration_review_delegations h
             FULL JOIN collaboration_review_delegation_changes c ON c.delegation_id=h.delegation_id
             WHERE (h.owner_id=$1 AND h.owner_account_id=$2 AND ($3 OR EXISTS (
                 SELECT 1 FROM ROWS FROM (pg_catalog.unnest($4::uuid[]), pg_catalog.unnest($5::uuid[]))
                 AS allowed(principal, account)
                 WHERE h.reviewer_id=allowed.principal AND h.reviewer_account_id=allowed.account)))
             OR (h.delegation_id IS NULL AND c.actor_id=$1 AND c.actor_account_id=$2)
             ORDER BY h.delegation_id LIMIT $6",
        )
        .bind(owner.principal().principal_id.as_uuid())
        .bind(owner.account_id().as_uuid())
        .bind(people.is_none())
        .bind(principals)
        .bind(accounts)
        .bind(i64::from(self.max_delegations) + 1)
        .fetch_all(&mut **tx)
        .await?;
        if rows.len() > self.max_delegations as usize {
            return Err(invalid());
        }
        let mut events = Vec::with_capacity(rows.len() * 2);
        for row in rows {
            let uuid = row
                .try_get::<Option<Uuid>, _>("delegation_id")?
                .ok_or_else(invalid)?;
            let id = ReviewDelegationId::try_from(uuid).map_err(|_| invalid())?;
            let selected = self
                .read_selected(tx, id, Some(owner))
                .await?
                .ok_or_else(invalid)?;
            for change in &selected.changes {
                events.push(self.event(&selected, change)?);
            }
        }
        Ok(events)
    }

    pub(crate) async fn pending_outbox(
        &self,
        tx: &mut Tx<'_>,
        owner: ReviewParticipantRef,
    ) -> Result<PendingDelegationOutbox> {
        self.fence_metadata_read(tx).await?;
        let schema = self.check_schema(tx, false).await?;
        let inventory = self.event_inventory(tx, owner).await?;
        Ok(PendingDelegationOutbox {
            schema,
            owner,
            inventory,
        })
    }

    pub(crate) async fn verify_outbox(
        &self,
        tx: &mut Tx<'_>,
        pending: &PendingDelegationOutbox,
    ) -> Result<()> {
        self.fence_metadata_read(tx).await?;
        pending.schema.verify(self, tx, false).await?;
        if self.event_inventory(tx, pending.owner).await? != pending.inventory {
            return Err(invalid());
        }
        pending.schema.verify(self, tx, false).await
    }
}

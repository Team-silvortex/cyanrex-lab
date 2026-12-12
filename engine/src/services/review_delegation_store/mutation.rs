//! Borrowed transaction mutations: no independent transaction, settings, authorization or ACK.
use super::*;
use ledger::Ledger;
use records::{Change, Selected};
use schema::SchemaPin;

/// Move-only original pins, complete selected history and expected whole-ledger delta.
/// Caller must flush deferred work, verify this object and confirm COMMIT before disclosure.
pub(crate) struct PendingReviewDelegationMutation {
    schema: SchemaPin,
    #[cfg(unix)]
    appended: Option<ReviewDelegationEvent>,
    selected: Selected,
    fingerprint: [u8; 32],
    ledger: Ledger,
    verify_resource_origins: bool,
}

impl PendingReviewDelegationMutation {
    #[cfg(unix)]
    pub(super) fn for_review_action(
        schema: SchemaPin,
        selected: Selected,
        ledger: Ledger,
    ) -> Result<Self> {
        Ok(Self {
            schema,
            appended: None,
            fingerprint: selected.fingerprint()?,
            selected,
            ledger,
            verify_resource_origins: true,
        })
    }

    pub(crate) fn into_record(self) -> StoredReviewDelegation {
        self.selected.record
    }
}

impl ReviewDelegationStore {
    /// Only the explicit invitation command adds this row, in the same issuance transaction.
    #[cfg(unix)]
    pub(crate) async fn invite_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        pending: &mut PendingReviewDelegationMutation,
        snapshot: &[u8; 32],
    ) -> Result<()> {
        let grant = &pending.selected.record;
        let binding = self.review_binding(grant, snapshot, None)?;
        pending.schema.verify(self, tx, true).await?;
        if pending
            .ledger
            .reviews
            .insert(grant.id, opinion::ReviewStamp::expected(binding, None))
            .is_some()
        {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        confirmed_one(
            sqlx::query(
                "INSERT INTO collaboration_delegated_reviews(delegation_id,binding) VALUES($1,$2)",
            )
            .bind(grant.id.as_uuid())
            .bind(binding.as_slice())
            .execute(&mut **tx)
            .await?
            .rows_affected(),
        )
    }

    /// Acquire the Session writer fence before any Task locks. Issuance repeats the check
    /// after switching back to the ledger in the same transaction.
    #[cfg(unix)]
    pub(crate) async fn lock_session_ledger(&self, tx: &mut Tx<'_>) -> Result<()> {
        if self.session_binding.is_none() {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        self.check_schema(tx, true).await?;
        Ok(())
    }

    pub(crate) async fn issue_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        intent: TaskReviewDelegationIntent,
    ) -> Result<PendingReviewDelegationMutation> {
        self.check_intent(&intent)?;
        // SRE directly, before rows: no SHARE-to-writer upgrade cycle.
        let schema = self.check_schema(tx, true).await?;
        self.verify_sql_origins(tx).await?;
        schema.verify(self, tx, true).await?;
        let mut expected = self.ledger(tx).await?;
        if expected.contains(id) {
            return Err(ReviewDelegationStoreError::Conflict);
        }
        if expected.len() >= self.max_delegations as usize {
            return Err(ReviewDelegationStoreError::QuotaExceeded);
        }
        let issued_at = self.database_now(tx).await?;
        let revision = records::revision(1)?;
        let change = Change {
            revision,
            actor: intent.owner(),
            recorded_at: issued_at,
            intent: intent.clone(),
        };
        let record = StoredReviewDelegation {
            id,
            revision,
            intent,
            issued_at,
            revoked_at: None,
        };
        let selected = Selected {
            record,
            changes: vec![change],
        };
        let fingerprint = selected.fingerprint()?;
        expected.add(&selected)?;
        let intent = &selected.record.intent;
        confirmed_one(
            sqlx::query(
                "INSERT INTO collaboration_review_delegations
            (delegation_id,owner_id,owner_account_id,reviewer_id,reviewer_account_id,task_id,
            task_revision,revision,not_before,expires_at,issued_at,revoked_at,intent_payload)
            VALUES($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,NULL,$11)",
            )
            .bind(id.as_uuid())
            .bind(intent.owner().principal().principal_id.as_uuid())
            .bind(intent.owner().account_id().as_uuid())
            .bind(intent.reviewer().principal().principal_id.as_uuid())
            .bind(intent.reviewer().account_id().as_uuid())
            .bind(intent.task().task_id.as_uuid())
            .bind(u64::from(intent.task_revision()) as i64)
            .bind(intent.validity().not_before() as i64)
            .bind(intent.validity().expires_at() as i64)
            .bind(issued_at.unix_seconds())
            .bind(self.encode_intent(id, intent, issued_at)?)
            .execute(&mut **tx)
            .await?
            .rows_affected(),
        )?;
        // First physical identities survive every unqualified write, including trigger drift.
        schema.verify(self, tx, true).await?;
        self.insert_change(tx, id, issued_at, &selected.changes[0])
            .await?;
        Ok(PendingReviewDelegationMutation {
            schema,
            #[cfg(unix)]
            appended: self.appended_event(&selected)?,
            selected,
            fingerprint,
            ledger: expected,
            verify_resource_origins: true,
        })
    }

    /// Exact owner/incarnation only. A missing/foreign coordinate reveals no selected body.
    /// Reviewer lifecycle is deliberately not consulted, so old records remain revocable.
    pub(crate) async fn revoke_owned_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        owner: ReviewParticipantRef,
        expected_revision: RevisionNumber,
    ) -> Result<Option<PendingReviewDelegationMutation>> {
        self.check_owner(owner)?;
        let schema = self.check_schema(tx, true).await?;
        let Some(mut selected) = self.read_selected(tx, id, Some(owner)).await? else {
            return Ok(None);
        };
        if u64::from(expected_revision) != 1
            || selected.record.revision != expected_revision
            || selected.record.revoked_at.is_some()
        {
            return Err(ReviewDelegationStoreError::Conflict);
        }
        let mut expected = self.ledger(tx).await?;
        let revoked_at = self.database_now(tx).await?;
        selected.record.revision = records::revision(2)?;
        selected.record.revoked_at = Some(revoked_at);
        selected.changes.push(Change {
            revision: selected.record.revision,
            actor: owner,
            recorded_at: revoked_at,
            intent: selected.record.intent.clone(),
        });
        let fingerprint = selected.fingerprint()?;
        expected.replace(&selected)?;
        confirmed_one(
            sqlx::query(
                "UPDATE collaboration_review_delegations SET revision=2,revoked_at=$2
            WHERE delegation_id=$1 AND revision=1 AND owner_id=$3 AND owner_account_id=$4",
            )
            .bind(id.as_uuid())
            .bind(revoked_at.unix_seconds())
            .bind(owner.principal().principal_id.as_uuid())
            .bind(owner.account_id().as_uuid())
            .execute(&mut **tx)
            .await?
            .rows_affected(),
        )?;
        schema.verify(self, tx, true).await?;
        self.insert_change(tx, id, selected.record.issued_at, &selected.changes[1])
            .await?;
        Ok(Some(PendingReviewDelegationMutation {
            schema,
            #[cfg(unix)]
            appended: self.appended_event(&selected)?,
            selected,
            fingerprint,
            ledger: expected,
            verify_resource_origins: false,
        }))
    }

    pub(crate) async fn verify_mutation_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        pending: &PendingReviewDelegationMutation,
    ) -> Result<()> {
        // Caller already flushed deferred work. Retain ORIGINAL identities and whole ledger.
        pending.schema.verify(self, tx, true).await?;
        if pending.verify_resource_origins {
            self.verify_sql_origins(tx).await?;
            pending.schema.verify(self, tx, true).await?;
        }
        let current = self
            .read_selected(tx, pending.selected.record.id, None)
            .await?
            .ok_or(ReviewDelegationStoreError::InvalidRecord)?;
        if current != pending.selected
            || current.fingerprint()? != pending.fingerprint
            || self.ledger(tx).await? != pending.ledger
        {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        // The same immutable insert feeds the Session outbox. Refuse to commit
        // if its read-back no longer produces the original transition event.
        #[cfg(unix)]
        if let Some(expected) = pending.appended {
            if self.appended_event(&current)? != Some(expected) {
                return Err(ReviewDelegationStoreError::InvalidRecord);
            }
        }
        pending.schema.verify(self, tx, true).await?;
        Ok(())
    }
}

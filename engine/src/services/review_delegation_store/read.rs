//! Borrowed metadata observations. The caller retains the transaction and current-Session guard.
use super::{
    namespace::NamespacePin,
    records::{ReadSelector, Selected},
    schema::SchemaPin,
    *,
};

pub(crate) struct PendingReviewDelegationRead {
    schema: SchemaPin,
    id: ReviewDelegationId,
    selector: ReadSelector,
    selected: Option<Selected>,
    fingerprint: Option<[u8; 32]>,
}

impl PendingReviewDelegationRead {
    /// Internal input to further guarded checks only. Never disclose before verification and commit.
    #[cfg(unix)]
    pub(crate) fn record(&self) -> Option<&StoredReviewDelegation> {
        self.selected.as_ref().map(|selected| &selected.record)
    }

    pub(crate) fn into_record(self) -> Option<StoredReviewDelegation> {
        self.selected.map(|selected| selected.record)
    }
}

impl ReviewDelegationStore {
    pub(crate) async fn read_owned_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        owner: ReviewParticipantRef,
    ) -> Result<PendingReviewDelegationRead> {
        self.read_for(tx, id, ReadSelector::Owner(owner)).await
    }

    #[cfg(unix)]
    pub(crate) async fn read_reviewer_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        reviewer: ReviewParticipantRef,
        expected_revision: RevisionNumber,
    ) -> Result<PendingReviewDelegationRead> {
        self.read_for(tx, id, ReadSelector::Reviewer(reviewer, expected_revision))
            .await
    }

    async fn read_for(
        &self,
        tx: &mut Tx<'_>,
        id: ReviewDelegationId,
        selector: ReadSelector,
    ) -> Result<PendingReviewDelegationRead> {
        selector.validate(self)?;
        self.fence_metadata_read(tx).await?;
        let schema = self.check_schema(tx, false).await?;
        let selected = self.read_filtered(tx, id, Some(selector)).await?;
        let fingerprint = selected.as_ref().map(Selected::fingerprint).transpose()?;
        Ok(PendingReviewDelegationRead {
            schema,
            id,
            selector,
            selected,
            fingerprint,
        })
    }

    pub(crate) async fn verify_read_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        pending: &PendingReviewDelegationRead,
    ) -> Result<()> {
        pending.selector.validate(self)?;
        self.fence_metadata_read(tx).await?;
        pending.schema.verify(self, tx, false).await?;
        let current = self
            .read_filtered(tx, pending.id, Some(pending.selector))
            .await?;
        let fingerprint = current.as_ref().map(Selected::fingerprint).transpose()?;
        if current != pending.selected || fingerprint != pending.fingerprint {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        pending.schema.verify(self, tx, false).await
    }

    pub(super) async fn fence_metadata_read(&self, tx: &mut Tx<'_>) -> Result<()> {
        self.require_sql_origins()?;
        self.require_read_committed(tx).await?;
        let namespace = NamespacePin::capture(self, tx).await?;
        // Fence all metadata writes before reading the marker or selected record/history.
        // A selected row lock alone cannot protect absent/foreign reads or history changes.
        sqlx::query(
            "LOCK TABLE collaboration_review_delegation_schema, collaboration_review_delegations,
            collaboration_review_delegation_changes IN SHARE MODE",
        )
        .execute(&mut **tx)
        .await?;
        if self.session_binding.is_some() {
            sqlx::query("LOCK TABLE collaboration_delegated_reviews, collaboration_task_acceptances IN SHARE MODE")
                .execute(&mut **tx)
                .await?;
        }
        namespace.verify(self, tx).await
    }
}

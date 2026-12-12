//! Borrowed owner metadata only: the caller retains the transaction and current-Session guard.
use super::{namespace::NamespacePin, records::Selected, schema::SchemaPin, *};

pub(crate) struct PendingReviewDelegationRead {
    schema: SchemaPin,
    id: ReviewDelegationId,
    owner: ReviewParticipantRef,
    selected: Option<Selected>,
    fingerprint: Option<[u8; 32]>,
}

impl PendingReviewDelegationRead {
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
        self.check_owner(owner)?;
        self.fence_metadata_read(tx).await?;
        let schema = self.check_schema(tx, false).await?;
        let selected = self.read_selected(tx, id, Some(owner)).await?;
        let fingerprint = selected.as_ref().map(Selected::fingerprint).transpose()?;
        Ok(PendingReviewDelegationRead {
            schema,
            id,
            owner,
            selected,
            fingerprint,
        })
    }

    pub(crate) async fn verify_read_in_transaction(
        &self,
        tx: &mut Tx<'_>,
        pending: &PendingReviewDelegationRead,
    ) -> Result<()> {
        self.check_owner(pending.owner)?;
        self.fence_metadata_read(tx).await?;
        pending.schema.verify(self, tx, false).await?;
        let current = self
            .read_selected(tx, pending.id, Some(pending.owner))
            .await?;
        let fingerprint = current.as_ref().map(Selected::fingerprint).transpose()?;
        if current != pending.selected || fingerprint != pending.fingerprint {
            return Err(ReviewDelegationStoreError::InvalidRecord);
        }
        pending.schema.verify(self, tx, false).await
    }

    async fn fence_metadata_read(&self, tx: &mut Tx<'_>) -> Result<()> {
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
        namespace.verify(self, tx).await
    }
}

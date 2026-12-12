use super::*;

impl ReviewDelegationStore {
    /// Trusted supplied claims only, not authenticated issuance or current shared-read authority.
    /// Reusing an ID always conflicts, including with identical metadata or expired/revoked rows.
    pub async fn issue(
        &self,
        id: ReviewDelegationId,
        intent: TaskReviewDelegationIntent,
    ) -> Result<StoredReviewDelegation> {
        self.require_direct()?;
        self.check_intent(&intent)?;
        bounded(async {
            let mut tx = self.begin(false).await?;
            let pending = self.issue_in_transaction(&mut tx, id, intent).await?;
            self.flush_and_verify_mutation(&mut tx, &pending).await?;
            tx.commit().await?;
            Ok(pending.into_record())
        })
        .await
    }

    /// Exactly one owner-attributed 1/Issued -> 2/Revoked transition. No identity service lookup.
    /// Missing/foreign owner metadata is hidden; stale/repeated transitions conflict.
    pub async fn revoke(
        &self,
        id: ReviewDelegationId,
        owner: ReviewParticipantRef,
        expected_revision: RevisionNumber,
    ) -> Result<Option<StoredReviewDelegation>> {
        self.require_direct()?;
        self.check_owner(owner)?;
        bounded(async {
            let mut tx = self.begin(false).await?;
            let Some(pending) = self
                .revoke_owned_in_transaction(&mut tx, id, owner, expected_revision)
                .await?
            else {
                tx.commit().await?;
                return Ok(None);
            };
            self.flush_and_verify_mutation(&mut tx, &pending).await?;
            tx.commit().await?;
            Ok(Some(pending.into_record()))
        })
        .await
    }

    /// Exact owner/account metadata snapshot, not current authority or foreign-ledger health.
    pub async fn get(
        &self,
        id: ReviewDelegationId,
        owner: ReviewParticipantRef,
    ) -> Result<Option<StoredReviewDelegation>> {
        self.require_direct()?;
        self.check_owner(owner)?;
        bounded(async {
            let mut tx = self.begin(true).await?;
            let schema = self.check_schema(&mut tx, false).await?;
            let selected = self.read_selected(&mut tx, id, Some(owner)).await?;
            schema.verify(self, &mut tx, false).await?;
            if self.read_selected(&mut tx, id, Some(owner)).await? != selected {
                return Err(ReviewDelegationStoreError::InvalidRecord);
            }
            schema.verify(self, &mut tx, false).await?;
            tx.commit().await?;
            Ok(selected.map(|selected| selected.record))
        })
        .await
    }

    async fn flush_and_verify_mutation(
        &self,
        tx: &mut Tx<'_>,
        pending: &PendingReviewDelegationMutation,
    ) -> Result<()> {
        // Trigger work may change sync policy; restore it before flush and after final checks.
        sqlx::query("SET LOCAL synchronous_commit = 'on'")
            .execute(&mut **tx)
            .await?;
        sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
            .execute(&mut **tx)
            .await?;
        self.verify_mutation_in_transaction(tx, pending).await?;
        sqlx::query("SET LOCAL synchronous_commit = 'on'")
            .execute(&mut **tx)
            .await?;
        Ok(())
    }
}

//! Current-Session owner metadata inspection/revocation, never authenticated issuance or sharing.
use super::{
    private_work::{valid_namespace, PrivateWorkContext, PrivateWorkError},
    *,
};
#[cfg(unix)]
use crate::services::review_delegation_store::ReviewDelegationOutbox;
use crate::{
    models::collaboration::{
        ReviewDelegationId, ReviewParticipantRef, RevisionNumber, WorkspaceRef,
    },
    services::review_delegation_store::{
        ReviewDelegationSqlOrigins, ReviewDelegationStore, ReviewDelegationStoreError,
        StoredReviewDelegation,
    },
};

/// Frozen host configuration for a fresh-format ledger. It cannot upgrade old claims to grants.
/// Surviving clones are not invalidated by replacing a host configuration.
#[derive(Clone)]
pub struct SessionReviewDelegationMetadataWorkspace {
    store: ReviewDelegationStore,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SessionReviewDelegationMetadataError {
    #[error(transparent)]
    Session(#[from] SessionCommandError),
    #[error(transparent)]
    Store(#[from] ReviewDelegationStoreError),
    #[error("review delegation metadata requires separate pinned non-system namespaces")]
    InvalidNamespace,
}

type MetadataResult<T> = std::result::Result<T, SessionReviewDelegationMetadataError>;

impl SessionReviewDelegationMetadataWorkspace {
    #[cfg(unix)]
    pub(super) fn for_reviewers(
        mut self,
        owner: ReviewParticipantRef,
        reviewers: &[ReviewParticipantRef],
    ) -> Option<Self> {
        self.store = self.store.for_reviewers(owner, reviewers)?;
        Some(self)
    }

    pub(super) fn for_participants(
        mut self,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
    ) -> Option<Self> {
        self.store = self.store.for_participants(owner, reviewer)?;
        Some(self)
    }

    /// Reopen schema 3 using the host's saved installation binding, without opening resources.
    /// Matching the binding never replaces authentication or grants issuance access.
    #[cfg(unix)]
    pub fn with_session_binding(mut self, binding: [u8; 64]) -> MetadataResult<Self> {
        self.store = self.store.for_session(binding)?;
        Ok(self)
    }

    #[cfg(unix)]
    pub(super) fn retain_ledger(
        &mut self,
        namespace: &str,
        installation: Uuid,
        limit: u32,
        pins: crate::services::review_delegation_store::ReviewLedgerPins,
    ) -> Option<()> {
        self.store
            .retain_ledger(namespace, installation, limit, pins)
    }

    #[cfg(unix)]
    pub(super) fn store(&self) -> &ReviewDelegationStore {
        &self.store
    }

    pub(super) async fn begin_index_for(
        &self,
        authority: AuthorityId,
        tx: &mut Transaction<'_, Postgres>,
        token: &str,
    ) -> MetadataResult<PrivateWorkContext> {
        let store = &self.store;
        #[cfg(unix)]
        if let Some(origin) = store.session_source(tx).await? {
            return PrivateWorkContext::begin_index_for_review(
                authority,
                tx,
                token,
                store.namespace(),
                store.scope(),
                origin,
            )
            .await
            .map_err(Into::into);
        }
        PrivateWorkContext::begin_index_for(authority, tx, token, store.namespace(), store.scope())
            .await
            .map_err(Into::into)
    }
}

impl From<PrivateWorkError> for SessionReviewDelegationMetadataError {
    fn from(error: PrivateWorkError) -> Self {
        match error {
            PrivateWorkError::Session(error) => Self::Session(error),
            PrivateWorkError::InvalidNamespace => Self::InvalidNamespace,
        }
    }
}

impl From<DurableAuthError> for SessionReviewDelegationMetadataError {
    fn from(error: DurableAuthError) -> Self {
        Self::Session(error.into())
    }
}

impl From<sqlx::Error> for SessionReviewDelegationMetadataError {
    fn from(_: sqlx::Error) -> Self {
        DurableAuthError::StorageUnavailable.into()
    }
}

impl DurableAuthSource {
    /// Inert configuration only; all operations later borrow this Source's original transaction.
    pub fn review_delegation_metadata_workspace(
        &self,
        scope: WorkspaceRef,
        installation_id: Uuid,
        namespace: &str,
        max_delegations: u32,
        origins: ReviewDelegationSqlOrigins,
    ) -> MetadataResult<SessionReviewDelegationMetadataWorkspace> {
        if scope.authority_id != self.authority_id {
            return Err(ReviewDelegationStoreError::ScopeMismatch.into());
        }
        if !valid_namespace(namespace) {
            return Err(SessionReviewDelegationMetadataError::InvalidNamespace);
        }
        Ok(SessionReviewDelegationMetadataWorkspace {
            store: ReviewDelegationStore::new_with_sql_origins(
                self.pool.clone(),
                scope,
                installation_id,
                namespace,
                max_delegations,
                origins,
            )?,
        })
    }

    /// Explicit owner pull for schema-3 issuance and revocation events. An empty
    /// acknowledgement set includes previously committed transitions on this ledger.
    /// Consumers persist exact IDs after handling events, including earlier batches.
    /// IDs must be unique and visible within this owner and host configuration,
    /// at most twice the configured delegation quota. The ledger never consumes
    /// rows, starts delivery or interprets a receipt as authority.
    #[cfg(unix)]
    pub async fn read_session_review_delegation_outbox(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationMetadataWorkspace,
        acknowledged: &[[u8; 32]],
    ) -> MetadataResult<ReviewDelegationOutbox> {
        self.check_review_metadata_request(token, workspace)?;
        let store = &workspace.store;
        let confirmed = store.check_event_ids(acknowledged)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let context = workspace
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let owner = ReviewParticipantRef::new(context.owner, context.account_id());
            let pending = store.pending_outbox(&mut tx, owner).await?;
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await?;
            store.verify_outbox(&mut tx, &pending).await?;
            context.finish(self, &mut tx).await?;
            tx.commit().await?;
            Ok(pending.batch(confirmed)?)
        })
        .await
        .map_err(|_| {
            SessionReviewDelegationMetadataError::from(DurableAuthError::StorageUnavailable)
        })?
    }

    /// Selected own metadata, including expired/revoked intents, not a reusable read capability.
    pub async fn get_session_review_delegation_metadata(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationMetadataWorkspace,
        id: ReviewDelegationId,
    ) -> MetadataResult<Option<StoredReviewDelegation>> {
        self.check_review_metadata_request(token, workspace)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let store = &workspace.store;
            let context = workspace
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let owner = ReviewParticipantRef::new(context.owner, context.account_id());
            let pending = store.read_owned_in_transaction(&mut tx, id, owner).await?;
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await?;
            store.verify_read_in_transaction(&mut tx, &pending).await?;
            // Original read fence survives final authority and confirmed COMMIT, including None.
            context.finish(self, &mut tx).await?;
            tx.commit().await?;
            Ok(pending.into_record())
        })
        .await
        .map_err(|_| {
            SessionReviewDelegationMetadataError::from(DurableAuthError::StorageUnavailable)
        })?
    }

    /// Exact owner 1/Issued -> 2/Revoked. Reviewer/content loss must not obstruct revocation.
    pub async fn revoke_session_review_delegation_metadata(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationMetadataWorkspace,
        id: ReviewDelegationId,
        expected_revision: RevisionNumber,
    ) -> MetadataResult<Option<StoredReviewDelegation>> {
        self.check_review_metadata_request(token, workspace)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            sqlx::query("SET LOCAL synchronous_commit = on")
                .execute(&mut *tx)
                .await?;
            let store = &workspace.store;
            let context = workspace
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let owner = ReviewParticipantRef::new(context.owner, context.account_id());
            // Direct writer fence; never first acquire a read fence and then upgrade it.
            let pending = store
                .revoke_owned_in_transaction(&mut tx, id, owner, expected_revision)
                .await?;
            // A missing/foreign selection still needs an original absence/schema observation.
            // The writer fence is already held; this is not a SHARE-to-writer upgrade.
            let absent = if pending.is_none() {
                Some(store.read_owned_in_transaction(&mut tx, id, owner).await?)
            } else {
                None
            };
            sqlx::query("SET LOCAL synchronous_commit = on")
                .execute(&mut *tx)
                .await?;
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await?;
            if let Some(pending) = &pending {
                store
                    .verify_mutation_in_transaction(&mut tx, pending)
                    .await?;
            }
            if let Some(absent) = &absent {
                store.verify_read_in_transaction(&mut tx, absent).await?;
            }
            sqlx::query("SET LOCAL synchronous_commit = on")
                .execute(&mut *tx)
                .await?;
            context.finish(self, &mut tx).await?;
            tx.commit().await?;
            Ok(pending.map(|pending| pending.into_record()))
        })
        .await
        .map_err(|_| {
            SessionReviewDelegationMetadataError::from(DurableAuthError::StorageUnavailable)
        })?
    }

    pub(super) fn check_review_metadata_request(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationMetadataWorkspace,
    ) -> MetadataResult<()> {
        if !valid_token(token) {
            return Err(SessionCommandError::InvalidSession.into());
        }
        if workspace.store.scope().authority_id != self.authority_id {
            return Err(ReviewDelegationStoreError::ScopeMismatch.into());
        }
        Ok(())
    }

    pub(super) async fn review_metadata_transaction(
        &self,
    ) -> MetadataResult<Transaction<'_, Postgres>> {
        let mut tx = self.transaction().await?;
        // Fresh reads after waits without overriding a host's configured READ ONLY policy.
        sqlx::query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }
}

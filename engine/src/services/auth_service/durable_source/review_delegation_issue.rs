//! Source-bound current-owner issuance. Reading alone never grants an opinion write.
use super::{
    namespace::NamespacePin, private_work::PrivateWorkError, source_relations::RelationPin, *,
};
use crate::{
    models::collaboration::{
        ReviewDelegationId, ReviewParticipantRef, TaskReviewDelegationIntent, WorkspaceRef,
    },
    services::{
        collaboration_identity_store::CollaborationIdentityStore as Registry,
        review_delegation_store::{ReviewDelegationStoreError, StoredReviewDelegation},
    },
};
use SessionReviewDelegationIssueError as Error;
use SessionReviewDelegationPreflightError as CheckError;

type IssueResult<T> = std::result::Result<T, Error>;
type Tx<'a> = Transaction<'a, Postgres>;

/// Host-only configuration. Cloning it retains the original root, never a Session or grant.
#[derive(Clone)]
pub struct SessionReviewDelegationIssueWorkspace {
    pub(super) work: SessionReviewDelegationPreflightWorkspace,
    metadata: SessionReviewDelegationMetadataWorkspace,
    binding: [u8; 64],
}

impl SessionReviewDelegationIssueWorkspace {
    pub(crate) fn scope(&self) -> WorkspaceRef {
        self.work.scope
    }

    /// Narrow the same retained ledger for every action, including metadata-only revocation.
    pub(crate) fn for_reviewers(
        mut self,
        source: &DurableAuthSource,
        owner: ReviewParticipantRef,
        reviewers: &[ReviewParticipantRef],
    ) -> Option<Self> {
        if source.authority_id != self.scope().authority_id {
            return None;
        }
        self.metadata = self.metadata.for_reviewers(owner, reviewers)?;
        Some(self)
    }

    pub(crate) fn for_participants(
        mut self,
        source: &DurableAuthSource,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
    ) -> Option<Self> {
        if source.authority_id != self.scope().authority_id {
            return None;
        }
        self.metadata = self.metadata.for_participants(owner, reviewer)?;
        Some(self)
    }

    pub(crate) fn retain_ledger(
        &mut self,
        origins: &crate::services::review_delegation_store::ReviewDelegationSqlOrigins,
        policy: &crate::models::collaboration::VersionedName,
        namespace: &str,
        installation: Uuid,
        limit: u32,
        pins: crate::services::review_delegation_store::ReviewLedgerPins,
    ) -> Option<()> {
        if !self.work.matches_manual_work(origins, policy) {
            return None;
        }
        self.metadata
            .retain_ledger(namespace, installation, limit, pins)
    }

    pub fn metadata(&self) -> &SessionReviewDelegationMetadataWorkspace {
        &self.metadata
    }

    /// Retain with the private installation settings to allow metadata-only reopening even
    /// after resource loss. Neither component is a credential or an authorization decision.
    pub fn binding(&self) -> [u8; 64] {
        self.binding
    }

    pub(super) async fn verify_admission(&self) -> IssueResult<()> {
        if self.work.admission_binding().await? != self.binding[32..] {
            return Err(Error::InvalidConfiguration);
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SessionReviewDelegationIssueError {
    #[error(transparent)]
    Check(CheckError),
    #[error(transparent)]
    Store(#[from] ReviewDelegationStoreError),
    #[error(transparent)]
    Session(#[from] SessionCommandError),
    #[error("incompatible review issuance installation")]
    InvalidConfiguration,
}

impl From<CheckError> for Error {
    fn from(error: CheckError) -> Self {
        match error {
            CheckError::Session(error) => Self::Session(error),
            CheckError::Origin(error) => Self::Store(error),
            CheckError::InvalidConfiguration => Self::InvalidConfiguration,
            other => Self::Check(other),
        }
    }
}
impl From<PrivateWorkError> for Error {
    fn from(error: PrivateWorkError) -> Self {
        match error {
            PrivateWorkError::Session(error) => Self::Session(error),
            PrivateWorkError::InvalidNamespace => Self::InvalidConfiguration,
        }
    }
}
impl From<SessionReviewDelegationMetadataError> for Error {
    fn from(error: SessionReviewDelegationMetadataError) -> Self {
        match error {
            SessionReviewDelegationMetadataError::Session(error) => Self::Session(error),
            SessionReviewDelegationMetadataError::Store(error) => Self::Store(error),
            SessionReviewDelegationMetadataError::InvalidNamespace => Self::InvalidConfiguration,
        }
    }
}
impl From<DurableAuthError> for Error {
    fn from(error: DurableAuthError) -> Self {
        Self::Session(error.into())
    }
}
impl From<sqlx::Error> for Error {
    fn from(_: sqlx::Error) -> Self {
        DurableAuthError::StorageUnavailable.into()
    }
}

async fn bounded<T>(work: impl Future<Output = IssueResult<T>>) -> IssueResult<T> {
    tokio::time::timeout(Duration::from_secs(10), work)
        .await
        .map_err(|_| DurableAuthError::StorageUnavailable)?
}

enum Access {
    ReadOnly,
    InviteReview,
}

impl DurableAuthSource {
    async fn review_issue_transaction(&self) -> IssueResult<Tx<'_>> {
        let mut tx = self.transaction().await?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
            .execute(&mut *tx)
            .await?;
        sqlx::query("SET LOCAL synchronous_commit = on")
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }

    /// Observe only the trusted host's selected Source, Registry and configured resources.
    /// Construction neither consults nor installs a ledger. Every operation must match its marker.
    pub async fn review_delegation_issue_workspace(
        &self,
        installation_id: Uuid,
        namespace: &str,
        max_delegations: u32,
        work: SessionReviewDelegationPreflightWorkspace,
    ) -> IssueResult<SessionReviewDelegationIssueWorkspace> {
        let metadata = self.review_delegation_metadata_workspace(
            work.scope,
            installation_id,
            namespace,
            max_delegations,
            work.origins.clone(),
        )?;
        bounded(async {
            let mut tx = self.review_issue_transaction().await?;
            let source = NamespacePin::capture(&mut tx)
                .await
                .map_err(DurableAuthError::from)?;
            if source.name == namespace
                || source.name == work.origins.task_route().0
                || work.origins.artifact_namespace() == Some(&source.name)
            {
                return Err(Error::InvalidConfiguration);
            }
            let relations = RelationPin::capture_private_index(&mut tx).await?;
            self.lock_source(&mut tx, false).await?;
            Self::verify_schema(&mut tx).await?;
            Registry::lock_session_command_scope(&mut tx, work.scope)
                .await
                .map_err(SessionCommandError::from)?;
            work.origins.verify(&mut tx, work.scope).await?;
            let mut binding = [0; 64];
            binding[32..].copy_from_slice(&work.admission_binding().await?);
            source
                .verify(&mut tx)
                .await
                .map_err(DurableAuthError::from)?;
            relations.verify(&mut tx).await?;
            binding[..32].copy_from_slice(&relations.review_origin(&mut tx).await?);
            let metadata = metadata.with_session_binding(binding)?;
            tx.commit().await?;
            Ok(SessionReviewDelegationIssueWorkspace {
                work,
                metadata,
                binding,
            })
        })
        .await
    }

    /// Explicit administrative setup of an empty, separate namespace. Never called by issuance.
    pub async fn install_session_review_delegation_ledger(
        &self,
        workspace: &SessionReviewDelegationIssueWorkspace,
    ) -> IssueResult<()> {
        let store = workspace.metadata.store();
        if self.authority_id != store.scope().authority_id {
            return Err(Error::InvalidConfiguration);
        }
        bounded(async {
            let mut tx = self.review_issue_transaction().await?;
            let source = NamespacePin::capture(&mut tx)
                .await
                .map_err(DurableAuthError::from)?;
            let expected = store
                .session_source(&mut tx)
                .await?
                .ok_or(Error::InvalidConfiguration)?;
            let relations = RelationPin::capture_review_index(&mut tx, expected).await?;
            self.lock_source(&mut tx, false).await?;
            Self::verify_schema(&mut tx).await?;
            Registry::lock_session_command_scope(&mut tx, store.scope())
                .await
                .map_err(SessionCommandError::from)?;
            workspace.verify_admission().await?;
            source
                .verify(&mut tx)
                .await
                .map_err(DurableAuthError::from)?;
            NamespacePin::select(&mut tx, store.namespace())
                .await
                .map_err(DurableAuthError::from)?;
            store.install_in_transaction(&mut tx).await?;
            NamespacePin::select(&mut tx, &source.name)
                .await
                .map_err(DurableAuthError::from)?;
            source
                .verify(&mut tx)
                .await
                .map_err(DurableAuthError::from)?;
            relations.verify(&mut tx).await?;
            self.lock_source(&mut tx, false).await?;
            Registry::lock_session_command_scope(&mut tx, store.scope())
                .await
                .map_err(SessionCommandError::from)?;
            workspace.verify_admission().await?;
            tx.commit().await?;
            Ok(())
        })
        .await
    }

    /// Share a snapshot with the named reviewer without inviting a written opinion.
    pub async fn issue_session_review_delegation(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        intent: TaskReviewDelegationIntent,
    ) -> IssueResult<StoredReviewDelegation> {
        self.issue_review_access(token, workspace, id, intent, Access::ReadOnly)
            .await
    }

    /// Share the same work and explicitly invite one independent human opinion.
    pub async fn issue_session_review_invitation(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        intent: TaskReviewDelegationIntent,
    ) -> IssueResult<StoredReviewDelegation> {
        self.issue_review_access(token, workspace, id, intent, Access::InviteReview)
            .await
    }

    /// Compare both participants, work and admission before and after the entire write.
    async fn issue_review_access(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        intent: TaskReviewDelegationIntent,
        access: Access,
    ) -> IssueResult<StoredReviewDelegation> {
        let work = &workspace.work;
        work.validate_request(self, token, &intent)?;
        let store = workspace.metadata.store();
        bounded(async {
            let mut tx = self.review_issue_transaction().await?;
            let mut context = workspace
                .metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            if ReviewParticipantRef::new(context.owner, context.account_id()) != intent.owner() {
                return Err(CheckError::OwnerMismatch.into());
            }
            // Take the writer fence directly. Reject a foreign installation before reading work.
            store.lock_session_ledger(&mut tx).await?;
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            let target = work.origins.task_route().0;
            context.select_target(&mut tx, target).await?;
            workspace.verify_admission().await?;
            let original = work.check_work(&mut tx, &mut context, &intent).await?;
            context.select_target(&mut tx, store.namespace()).await?;
            let mut pending = store
                .issue_in_transaction(&mut tx, id, intent.clone())
                .await?;
            if matches!(access, Access::InviteReview) {
                let snapshot = store.review_snapshot(&original.task, original.manifest.as_ref())?;
                store
                    .invite_in_transaction(&mut tx, &mut pending, &snapshot)
                    .await?;
            }
            sqlx::query("SET LOCAL synchronous_commit = on")
                .execute(&mut *tx)
                .await?;
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await?;
            store
                .verify_mutation_in_transaction(&mut tx, &pending)
                .await?;
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            context.select_target(&mut tx, target).await?;
            if work.check_work(&mut tx, &mut context, &intent).await? != original {
                return Err(CheckError::TaskMismatch.into());
            }
            workspace.verify_admission().await?;
            sqlx::query("SET LOCAL synchronous_commit = on")
                .execute(&mut *tx)
                .await?;
            let window = intent.validity();
            if !context
                .finish_in_window(self, &mut tx, window.not_before(), window.expires_at())
                .await?
            {
                return Err(CheckError::OutsideWindow.into());
            }
            tx.commit().await?;
            Ok(pending.into_record())
        })
        .await
    }
}

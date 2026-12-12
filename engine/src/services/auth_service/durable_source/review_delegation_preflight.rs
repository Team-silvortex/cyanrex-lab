//! Owner-only checks for a proposed exact-version delegation. A successful observation expires
//! with this transaction. Issuance must repeat the checks under its own guards.
use super::{
    content_payload::verify_pinned_contents,
    private_work::{valid_namespace, PrivateWorkContext, PrivateWorkError},
    *,
};
use crate::{
    models::collaboration::{
        PrincipalRef, ReviewParticipantRef, TaskContentManifest, TaskRef,
        TaskReviewDelegationIntent, TaskSnapshot, VersionedName, WorkspaceRef,
    },
    services::{
        artifact_store::ArtifactContentReader,
        collaboration_identity_store::IdentityStoreError,
        review_delegation_store::{ReviewDelegationSqlOrigins, ReviewDelegationStoreError},
        task_catalog::TaskDefinitionCatalog,
        task_store::{get_content_in_transaction, TaskStore, TaskStoreError},
    },
};
use SessionReviewDelegationPreflightError as Error;

type Check<T> = std::result::Result<T, Error>;
type Tx<'a> = Transaction<'a, Postgres>;

/// Trusted routing and admission settings. Manual and catalogue modes are mutually exclusive.
#[derive(Clone)]
pub struct SessionReviewDelegationPreflightWorkspace {
    scope: WorkspaceRef,
    origins: ReviewDelegationSqlOrigins,
    artifacts: Option<SessionArtifactWorkspace>,
    policy: VersionedName,
    definitions: Option<TaskDefinitionCatalog>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, thiserror::Error)]
pub enum SessionReviewDelegationPreflightError {
    #[error(transparent)]
    Session(#[from] SessionCommandError),
    #[error(transparent)]
    Origin(#[from] ReviewDelegationStoreError),
    #[error(transparent)]
    Task(#[from] SessionTaskError),
    #[error("incompatible review preflight configuration")]
    InvalidConfiguration,
    #[error("the current account does not match the proposed owner")]
    OwnerMismatch,
    #[error("reviewer unavailable")]
    ReviewerUnavailable,
    #[error("review policy does not match")]
    PolicyMismatch,
    #[error("outside the proposed review window")]
    OutsideWindow,
    #[error("the proposed revision and targets do not match a current owned task")]
    TaskMismatch,
}

impl From<PrivateWorkError> for Error {
    fn from(error: PrivateWorkError) -> Self {
        match error {
            PrivateWorkError::Session(error) => Self::Session(error),
            PrivateWorkError::InvalidNamespace => Self::InvalidConfiguration,
        }
    }
}

impl From<DurableAuthError> for Error {
    fn from(error: DurableAuthError) -> Self {
        Self::Session(error.into())
    }
}

impl DurableAuthSource {
    /// Freeze policy and reuse the host's retained Artifact root without opening any new resource.
    pub fn review_delegation_preflight_workspace(
        &self,
        scope: WorkspaceRef,
        origins: ReviewDelegationSqlOrigins,
        artifacts: Option<SessionArtifactWorkspace>,
        policy: VersionedName,
        definitions: Option<&TaskDefinitionCatalog>,
    ) -> Check<SessionReviewDelegationPreflightWorkspace> {
        let (task, version) = origins.task_route();
        if scope.authority_id != self.authority_id || !valid_namespace(task) {
            return Err(Error::InvalidConfiguration);
        }
        match (origins.artifact_namespace(), &artifacts) {
            (Some(name), Some(handle)) if handle.namespace == name && handle.scope == scope => {}
            // Only a manual schema-2 task with no payload may use a Task-only installation.
            (None, None) if version == 2 && definitions.is_none() => {}
            _ => return Err(Error::InvalidConfiguration),
        }
        Ok(SessionReviewDelegationPreflightWorkspace {
            scope,
            origins,
            artifacts,
            policy,
            definitions: definitions.cloned(),
        })
    }

    /// Checks a proposed intent only. No ledger lookup, grant, resource body or receipt escapes.
    pub async fn preflight_session_review_delegation(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationPreflightWorkspace,
        intent: &TaskReviewDelegationIntent,
    ) -> Check<()> {
        if !valid_token(token) {
            return Err(SessionCommandError::InvalidSession.into());
        }
        if self.authority_id != workspace.scope.authority_id {
            return Err(Error::InvalidConfiguration);
        }
        if intent.task().workspace != workspace.scope {
            return Err(Error::TaskMismatch);
        }
        if intent.policy() != &workspace.policy {
            return Err(Error::PolicyMismatch);
        }
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.transaction().await?;
            sqlx::query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
                .execute(&mut *tx)
                .await
                .map_err(DurableAuthError::from)?;
            let mut context = PrivateWorkContext::begin_index_for(
                self.authority_id,
                &mut tx,
                token,
                workspace.origins.task_route().0,
                workspace.scope,
            )
            .await?;
            if ReviewParticipantRef::new(context.owner, context.account_id()) != intent.owner() {
                return Err(Error::OwnerMismatch);
            }
            let window = intent.validity();
            check_window(&mut tx, intent).await?;
            workspace
                .check_work(self, &mut tx, &mut context, intent)
                .await?;
            // One final clock sample covers both expiries, after all resource and identity waits.
            if !context
                .finish_in_window(self, &mut tx, window.not_before(), window.expires_at())
                .await?
            {
                return Err(Error::OutsideWindow);
            }
            tx.commit().await.map_err(DurableAuthError::from)?;
            Ok(())
        })
        .await
        .map_err(|_| DurableAuthError::StorageUnavailable)?
    }
}

async fn check_window(tx: &mut Tx<'_>, intent: &TaskReviewDelegationIntent) -> Check<()> {
    let now = DurableAuthSource::now(tx).await?.unix_seconds();
    if !u64::try_from(now).is_ok_and(|now| intent.validity().contains(now)) {
        return Err(Error::OutsideWindow);
    }
    Ok(())
}

async fn check_reviewer(
    source: &DurableAuthSource,
    tx: &mut Tx<'_>,
    context: &PrivateWorkContext,
    reviewer: ReviewParticipantRef,
) -> Check<()> {
    match context
        .require_private_subject(source, tx, reviewer.principal(), reviewer.account_id())
        .await
    {
        Ok(()) => Ok(()),
        // Do not distinguish an unknown reviewer, an old account or an inactive membership.
        Err(PrivateWorkError::Session(
            SessionCommandError::AccountMismatch
            | SessionCommandError::Identity(
                IdentityStoreError::StaleIdentity
                | IdentityStoreError::IdentityInactive
                | IdentityStoreError::IdentityRetired
                | IdentityStoreError::AccessDenied,
            ),
        )) => Err(Error::ReviewerUnavailable),
        Err(error) => Err(error.into()),
    }
}

#[derive(PartialEq, Eq)]
struct Work {
    task: TaskSnapshot,
    manifest: Option<TaskContentManifest>,
}

impl SessionReviewDelegationPreflightWorkspace {
    async fn read_work(
        &self,
        source: &DurableAuthSource,
        tx: &mut Tx<'_>,
        reference: TaskRef,
        owner: PrincipalRef,
    ) -> Check<Work> {
        let definitions = self.definitions.as_ref();
        match self.origins.task_route().1 {
            2 => {
                let task = TaskStore::new(source.pool.clone(), self.scope)
                    .get_in_transaction(tx, reference, owner)
                    .await
                    .map_err(SessionTaskError::from)?
                    .ok_or(Error::TaskMismatch)?;
                match (definitions, &task.definition) {
                    (None, None) => {}
                    (Some(catalog), Some(definition))
                        if catalog.get(&definition.reference) == Some(definition) => {}
                    _ => return Err(SessionTaskError::DefinitionMismatch.into()),
                }
                Ok(Work {
                    task,
                    manifest: None,
                })
            }
            3 => {
                let record =
                    get_content_in_transaction(tx, self.scope, definitions, reference, owner)
                        .await
                        .map_err(SessionTaskError::from)?
                        .ok_or(Error::TaskMismatch)?;
                Ok(Work {
                    task: record.task,
                    manifest: Some(record.manifest),
                })
            }
            _ => Err(Error::InvalidConfiguration),
        }
    }

    async fn check_work(
        &self,
        source: &DurableAuthSource,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        intent: &TaskReviewDelegationIntent,
    ) -> Check<()> {
        // Pin both target namespaces before waiting on the Task. Returning from the wait must
        // never adopt a newly installed Artifact namespace under the configured name.
        if let Some(artifacts) = &self.artifacts {
            context.select_target(tx, &artifacts.namespace).await?;
            context
                .select_target(tx, self.origins.task_route().0)
                .await?;
        }
        self.origins.verify(tx, self.scope).await?;
        let work = self
            .read_work(source, tx, intent.task(), context.owner)
            .await?;
        // Compare the full original order before using stable Artifact lock order.
        if !intent.describes_task_snapshot(&work.task) {
            return Err(Error::TaskMismatch);
        }
        if self.artifacts.is_none() && !work.task.input_refs.is_empty() {
            return Err(Error::InvalidConfiguration);
        }
        // Expiry during a Task lock wait must stop the check before looking up a reviewer.
        context
            .recheck_selected_for(source.authority_id, tx)
            .await?;
        check_window(tx, intent).await?;
        check_reviewer(source, tx, context, intent.reviewer()).await?;
        if let Some(artifacts) = &self.artifacts {
            context.select_target(tx, &artifacts.namespace).await?;
            context
                .recheck_selected_for(source.authority_id, tx)
                .await?;
            let reader = ArtifactContentReader::from_store(&artifacts.store);
            reader.verify_root().await.map_err(SessionTaskError::from)?;
            if let Some(manifest) = &work.manifest {
                let checks = manifest
                    .payload()
                    .iter()
                    .cloned()
                    .map(|item| (item, TaskStoreError::InvalidRecord))
                    .collect::<Vec<_>>();
                verify_pinned_contents(tx, &reader, context.owner, &checks, false).await?;
            } else {
                artifacts
                    .verify_inputs(tx, context.owner, &work.task.input_refs, false)
                    .await?;
            }
            context
                .select_target(tx, self.origins.task_route().0)
                .await?;
        }
        if self
            .read_work(source, tx, intent.task(), context.owner)
            .await?
            != work
        {
            return Err(Error::TaskMismatch);
        }
        self.origins.verify(tx, self.scope).await?;
        check_reviewer(source, tx, context, intent.reviewer()).await?;
        if let Some(artifacts) = &self.artifacts {
            ArtifactContentReader::from_store(&artifacts.store)
                .verify_root()
                .await
                .map_err(SessionTaskError::from)?;
        }
        Ok(())
    }
}

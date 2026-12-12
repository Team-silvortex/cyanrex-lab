//! Owner-only checks for a proposed exact-version delegation. A successful observation expires
//! with this transaction. Issuance must repeat the checks under its own guards.
use super::{
    content_payload::verify_pinned_contents,
    private_work::{valid_namespace, PrivateWorkContext, PrivateWorkError},
    *,
};
use crate::{
    models::collaboration::{
        ArtifactContent, PrincipalRef, ReviewParticipantRef, TaskContentManifest, TaskRef,
        TaskReviewDelegationIntent, TaskSnapshot, VersionedName, WorkspaceRef,
    },
    services::{
        artifact_store::ArtifactContentReader,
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
    pub(super) scope: WorkspaceRef,
    pub(super) origins: ReviewDelegationSqlOrigins,
    reader: Option<ArtifactContentReader>,
    legacy: Option<LegacyWork>,
    policy: VersionedName,
    definitions: Option<TaskDefinitionCatalog>,
}

/// Schema 2 alone needs legacy Task and input adapters. A retained platform check has neither.
#[derive(Clone)]
struct LegacyWork {
    tasks: TaskStore,
    artifacts: Option<SessionArtifactWorkspace>,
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
            reader: artifacts
                .as_ref()
                .map(|handle| ArtifactContentReader::from_store(&handle.store)),
            legacy: (version == 2).then(|| LegacyWork {
                tasks: TaskStore::new(self.pool.clone(), scope),
                artifacts,
            }),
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
        workspace.validate_request(self, token, intent)?;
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
            let window = intent.validity();
            workspace.check_work(&mut tx, &mut context, intent).await?;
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

pub(super) async fn in_window(tx: &mut Tx<'_>, intent: &TaskReviewDelegationIntent) -> Check<bool> {
    let now = DurableAuthSource::now(tx).await?.unix_seconds();
    Ok(u64::try_from(now).is_ok_and(|now| intent.validity().contains(now)))
}

async fn check_window(tx: &mut Tx<'_>, intent: &TaskReviewDelegationIntent) -> Check<()> {
    if !in_window(tx, intent).await? {
        return Err(Error::OutsideWindow);
    }
    Ok(())
}

async fn check_reviewer(
    authority_id: AuthorityId,
    tx: &mut Tx<'_>,
    context: &PrivateWorkContext,
    reviewer: ReviewParticipantRef,
) -> Check<()> {
    if !context
        .private_subject_available(
            authority_id,
            tx,
            reviewer.principal(),
            reviewer.account_id(),
        )
        .await?
    {
        return Err(Error::ReviewerUnavailable);
    }
    Ok(())
}

#[derive(PartialEq, Eq)]
pub(super) struct Work {
    pub(super) task: TaskSnapshot,
    pub(super) manifest: Option<TaskContentManifest>,
}

impl SessionReviewDelegationPreflightWorkspace {
    pub(crate) fn retained(
        scope: WorkspaceRef,
        origins: ReviewDelegationSqlOrigins,
        reader: ArtifactContentReader,
        policy: VersionedName,
    ) -> Check<Self> {
        if origins.task_route().1 != 3
            || origins.artifact_namespace().is_none()
            || reader.scope() != scope
        {
            return Err(Error::InvalidConfiguration);
        }
        Ok(Self {
            scope,
            origins,
            reader: Some(reader),
            legacy: None,
            policy,
            definitions: None,
        })
    }

    pub(super) fn matches_manual_work(
        &self,
        origins: &ReviewDelegationSqlOrigins,
        policy: &VersionedName,
    ) -> bool {
        self.definitions.is_none()
            && self.legacy.is_none()
            && self.reader.is_some()
            && &self.origins == origins
            && &self.policy == policy
    }

    pub(super) fn validate_request(
        &self,
        source: &DurableAuthSource,
        token: &str,
        intent: &TaskReviewDelegationIntent,
    ) -> Check<()> {
        if !valid_token(token) {
            return Err(SessionCommandError::InvalidSession.into());
        }
        if source.authority_id != self.scope.authority_id {
            return Err(Error::InvalidConfiguration);
        }
        if intent.task().workspace != self.scope {
            return Err(Error::TaskMismatch);
        }
        if intent.policy() != &self.policy {
            return Err(Error::PolicyMismatch);
        }
        Ok(())
    }

    /// The catalog is frozen ordered metadata. Its implementation and payload bytes are never
    /// persisted here. Only an empty manual schema-2 installation can omit the Artifact root.
    pub(super) async fn admission_binding(&self) -> Check<[u8; 32]> {
        use sha2::{Digest, Sha256};
        let root = match &self.reader {
            Some(reader) => Some(
                reader
                    .review_root_binding()
                    .await
                    .map_err(SessionTaskError::from)?,
            ),
            None => None,
        };
        let definitions = self
            .definitions
            .as_ref()
            .map(TaskDefinitionCatalog::definitions);
        let mut hash = Sha256::new();
        hash.update(b"cyanrex.review.admission.v1\0");
        hash.update(
            serde_json::to_vec(&(&self.policy, definitions, root))
                .map_err(|_| Error::InvalidConfiguration)?,
        );
        Ok(hash.finalize().into())
    }

    async fn read_work(
        &self,
        tx: &mut Tx<'_>,
        reference: TaskRef,
        owner: PrincipalRef,
    ) -> Check<Work> {
        let definitions = self.definitions.as_ref();
        match self.origins.task_route().1 {
            2 => {
                let task = self
                    .legacy
                    .as_ref()
                    .ok_or(Error::InvalidConfiguration)?
                    .tasks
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

    pub(super) async fn check_work(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        intent: &TaskReviewDelegationIntent,
    ) -> Check<Work> {
        if ReviewParticipantRef::new(context.owner, context.account_id()) != intent.owner() {
            return Err(Error::OwnerMismatch);
        }
        check_window(tx, intent).await?;
        let work = self.pin_work(tx, context, intent).await?;
        // Expiry during a Task lock wait must stop the check before looking up a reviewer.
        context
            .recheck_selected_for(self.scope.authority_id, tx)
            .await?;
        check_window(tx, intent).await?;
        check_reviewer(self.scope.authority_id, tx, context, intent.reviewer()).await?;
        self.verify_work_contents(tx, context, &work, false).await?;
        check_reviewer(self.scope.authority_id, tx, context, intent.reviewer()).await?;
        if let Some(reader) = &self.reader {
            reader.verify_root().await.map_err(SessionTaskError::from)?;
        }
        Ok(work)
    }

    /// The caller has established the exact owner by Session or a fenced reviewer selection.
    /// The acting Session remains unchanged, even when the Task belongs to the other human.
    pub(super) async fn pin_work(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        intent: &TaskReviewDelegationIntent,
    ) -> Check<Work> {
        // Pin both target namespaces before waiting on the Task. Returning from the wait must
        // never adopt a newly installed Artifact namespace under the configured name.
        if let Some(namespace) = self.origins.artifact_namespace() {
            context.select_target(tx, namespace).await?;
            context
                .select_target(tx, self.origins.task_route().0)
                .await?;
        }
        self.origins.verify(tx, self.scope).await?;
        let work = self
            .read_work(tx, intent.task(), intent.owner().principal())
            .await?;
        // Compare the full original order before using stable Artifact lock order.
        if !intent.describes_task_snapshot(&work.task) {
            return Err(Error::TaskMismatch);
        }
        if self.reader.is_none() && !work.task.input_refs.is_empty() {
            return Err(Error::InvalidConfiguration);
        }
        Ok(work)
    }

    /// Read only the pins of the exact locked Task. Restore the original Task namespace and
    /// verify the entire snapshot and manifest again before returning any pending bytes.
    pub(super) async fn verify_work_contents(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        work: &Work,
        retain: bool,
    ) -> Check<Vec<ArtifactContent>> {
        let owner = work.task.owner;
        let contents = if let Some(reader) = &self.reader {
            let namespace = self
                .origins
                .artifact_namespace()
                .ok_or(Error::InvalidConfiguration)?;
            context.select_target(tx, namespace).await?;
            context
                .recheck_selected_for(self.scope.authority_id, tx)
                .await?;
            reader.verify_root().await.map_err(SessionTaskError::from)?;
            let contents = if let Some(manifest) = &work.manifest {
                let checks = manifest
                    .payload()
                    .iter()
                    .cloned()
                    .map(|item| (item, TaskStoreError::InvalidRecord))
                    .collect::<Vec<_>>();
                verify_pinned_contents(tx, reader, owner, &checks, retain).await?
            } else {
                self.legacy
                    .as_ref()
                    .and_then(|legacy| legacy.artifacts.as_ref())
                    .ok_or(Error::InvalidConfiguration)?
                    .verify_inputs(tx, owner, &work.task.input_refs, retain)
                    .await?
            };
            context
                .select_target(tx, self.origins.task_route().0)
                .await?;
            contents
        } else {
            Vec::new()
        };
        if &self.read_work(tx, work.task.reference, owner).await? != work {
            return Err(Error::TaskMismatch);
        }
        self.origins.verify(tx, self.scope).await?;
        Ok(contents)
    }
}

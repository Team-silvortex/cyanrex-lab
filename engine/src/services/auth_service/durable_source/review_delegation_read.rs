//! Exact reviewer access under the original Source, ledger and work guards. No Review writes.
use super::{
    private_work::{PrivateWorkContext, PrivateWorkError},
    review_delegation_preflight::in_window,
    *,
};
use crate::models::collaboration::{
    ReviewDelegationId, ReviewParticipantRef, RevisionNumber, TaskContentManifest,
    TaskReviewDelegationIntent, TaskSnapshot, VersionedName,
};
use crate::services::review_delegation_store::{
    ReviewDelegationStore, ReviewInvitation, StoredReviewDelegation,
};
use SessionReviewDelegationPreflightError as CheckError;
use SessionReviewReadError as Error;

type ReadResult<T> = std::result::Result<T, Error>;
type Tx<'a> = Transaction<'a, Postgres>;

#[derive(Clone, Copy)]
pub(super) enum ReviewWorkUse {
    ReadInputs,
    Inbox,
    SubmitOpinion,
    InspectOpinion,
}

/// Presentation hint from the same locked work snapshot. Never authorize a write from this.
pub(crate) enum SessionReviewAccess {
    ReadOnly,
    Invited(VersionedName),
    Submitted(VersionedName),
}

/// One committed snapshot only. No credentials, delegation history, Artifact parent references
/// or later authorization. Deliberately omit Debug and automatic serialization of private bytes.
#[derive(PartialEq, Eq)]
pub struct SessionReviewWork {
    task: TaskSnapshot,
    manifest: Option<TaskContentManifest>,
    inputs: Vec<Vec<u8>>,
}

impl SessionReviewWork {
    pub fn task(&self) -> &TaskSnapshot {
        &self.task
    }

    /// Present only for content Tasks. A manual Task can also have zero or more inputs.
    pub fn manifest(&self) -> Option<&TaskContentManifest> {
        self.manifest.as_ref()
    }

    /// One verified body per task.input_refs entry, in the same order.
    pub fn inputs(&self) -> &[Vec<u8>] {
        &self.inputs
    }

    /// Inbox, outbox and opening all inspect the same locked snapshot.
    pub(super) async fn invitation(
        &self,
        tx: &mut Tx<'_>,
        store: &ReviewDelegationStore,
        record: &StoredReviewDelegation,
    ) -> ReadResult<Option<ReviewInvitation>> {
        let snapshot = store
            .review_snapshot(self.task(), self.manifest())
            .map_err(|_| Error::Unavailable)?;
        store
            .review_invitation(tx, record, &snapshot)
            .await
            .map_err(|_| Error::Unavailable)
    }

    /// The reviewer sees submission status without an opinion ID or comment.
    pub(super) async fn access(
        &self,
        tx: &mut Tx<'_>,
        store: &ReviewDelegationStore,
        record: &StoredReviewDelegation,
    ) -> ReadResult<SessionReviewAccess> {
        let invitation = self.invitation(tx, store, record).await?;
        Ok(match invitation {
            None => SessionReviewAccess::ReadOnly,
            Some(ReviewInvitation::Open) => {
                SessionReviewAccess::Invited(record.intent().policy().clone())
            }
            Some(ReviewInvitation::Submitted(_)) => {
                SessionReviewAccess::Submitted(record.intent().policy().clone())
            }
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SessionReviewReadError {
    #[error(transparent)]
    Session(#[from] SessionCommandError),
    #[error("shared review work could not be confirmed")]
    Unavailable,
}

impl From<PrivateWorkError> for Error {
    fn from(error: PrivateWorkError) -> Self {
        match error {
            PrivateWorkError::Session(error) => Self::Session(error),
            PrivateWorkError::InvalidNamespace => Self::Unavailable,
        }
    }
}

impl From<SessionReviewDelegationMetadataError> for Error {
    fn from(error: SessionReviewDelegationMetadataError) -> Self {
        match error {
            SessionReviewDelegationMetadataError::Session(error) => Self::Session(error),
            _ => Self::Unavailable,
        }
    }
}

impl From<CheckError> for Error {
    fn from(error: CheckError) -> Self {
        match error {
            CheckError::Session(error) => Self::Session(error),
            _ => Self::Unavailable,
        }
    }
}

impl DurableAuthSource {
    /// The caller selects a delegation and its revision only. The current Session identifies
    /// the reviewer. Only a matching, locked schema-3 record can select the owner and work.
    pub async fn read_session_review_delegation(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        expected_revision: RevisionNumber,
    ) -> ReadResult<Option<SessionReviewWork>> {
        self.open_session_review_delegation(token, workspace, id, expected_revision)
            .await
            .map(|opening| opening.map(|(work, _)| work))
    }

    pub(crate) async fn open_session_review_delegation(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        expected_revision: RevisionNumber,
    ) -> ReadResult<Option<(SessionReviewWork, SessionReviewAccess)>> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let mut context = metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let reviewer = ReviewParticipantRef::new(context.owner, context.account_id());
            let store = metadata.store();
            let pending = store
                .read_reviewer_in_transaction(&mut tx, id, reviewer, expected_revision)
                .await
                .map_err(|_| Error::Unavailable)?;
            // The SHARE fence can wait behind a revoke. Check the actor again after that wait.
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            let mut result = None;
            if let Some(record) = pending.record() {
                let intent = record.intent();
                workspace.work.validate_request(self, token, intent)?;
                let work = self
                    .review_work(
                        &mut tx,
                        &mut context,
                        workspace,
                        intent,
                        ReviewWorkUse::ReadInputs,
                    )
                    .await?;
                context.select_target(&mut tx, store.namespace()).await?;
                if let Some(work) = work {
                    let access = work.access(&mut tx, store, record).await?;
                    result = Some((work, access));
                }
            }
            // Keep even absence tied to this exact installation and selector until commit.
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await
                .map_err(|_| Error::Unavailable)?;
            store
                .verify_read_in_transaction(&mut tx, &pending)
                .await
                .map_err(|_| Error::Unavailable)?;
            if result.is_some() {
                workspace
                    .verify_admission()
                    .await
                    .map_err(|_| Error::Unavailable)?;
            }
            if let Some(record) = pending.record() {
                let window = record.intent().validity();
                if !context
                    .finish_in_window(self, &mut tx, window.not_before(), window.expires_at())
                    .await?
                {
                    result = None;
                }
            } else {
                context.finish(self, &mut tx).await?;
            }
            tx.commit().await.map_err(|_| Error::Unavailable)?;
            Ok(result)
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }

    /// Only after actor-filtered selection. The original Session stays the actor regardless
    /// of who owns the Task. Opinion commands verify each body without retaining any bytes.
    pub(super) async fn review_work(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        workspace: &SessionReviewDelegationIssueWorkspace,
        intent: &TaskReviewDelegationIntent,
        usage: ReviewWorkUse,
    ) -> ReadResult<Option<SessionReviewWork>> {
        let actor = ReviewParticipantRef::new(context.owner, context.account_id());
        let other = match usage {
            ReviewWorkUse::ReadInputs | ReviewWorkUse::Inbox | ReviewWorkUse::SubmitOpinion
                if actor == intent.reviewer() =>
            {
                intent.owner()
            }
            ReviewWorkUse::InspectOpinion if actor == intent.owner() => intent.reviewer(),
            _ => return Ok(None),
        };
        let retain = matches!(usage, ReviewWorkUse::ReadInputs);
        if !in_window(tx, intent).await?
            || !context
                .private_subject_available(
                    self.authority_id,
                    tx,
                    other.principal(),
                    other.account_id(),
                )
                .await?
        {
            return Ok(None);
        }
        let work = &workspace.work;
        workspace
            .verify_admission()
            .await
            .map_err(|_| Error::Unavailable)?;
        context
            .select_target(tx, work.origins.task_route().0)
            .await?;
        let snapshot = match work.pin_work(tx, context, intent).await {
            Ok(snapshot) => snapshot,
            Err(CheckError::TaskMismatch) => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        // Never substitute the new Task or fetch its inputs if a concurrent edit won.
        context.recheck_selected_for(self.authority_id, tx).await?;
        if !in_window(tx, intent).await? {
            return Ok(None);
        }
        let contents = work
            .verify_work_contents(tx, context, &snapshot, retain)
            .await?;
        if !context
            .private_subject_available(self.authority_id, tx, other.principal(), other.account_id())
            .await?
        {
            return Ok(None);
        }
        // Task references identify just the shared revisions. ArtifactRevision also carries a
        // parent and history metadata, so move only the corresponding bytes out of each input.
        Ok(Some(SessionReviewWork {
            task: snapshot.task,
            manifest: snapshot.manifest,
            inputs: contents.into_iter().map(|content| content.bytes).collect(),
        }))
    }
}

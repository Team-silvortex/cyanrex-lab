//! Human responses to explicit invitations. No opinion is an acceptance or a reusable grant.
use super::{
    private_work::{PrivateWorkContext, PrivateWorkError},
    review_delegation_read::ReviewWorkUse,
    *,
};
use crate::{
    models::collaboration::{
        ReviewDelegationId, ReviewParticipantRef, ReviewRecord, RevisionNumber, TaskRef,
    },
    services::{
        review_delegation_store::{
            ReviewDelegationStoreError, ReviewInvitation, StoredReviewDelegation,
        },
        review_store::HumanReviewEdit,
    },
};
mod acceptance;
use acceptance::AcceptanceMode;
pub use acceptance::{
    SessionTaskAcceptance, SessionTaskAcceptanceError, SessionTaskAcceptanceRequest,
};
use SessionDelegatedReviewError as Error;

type Result<T> = std::result::Result<T, Error>;
type Tx<'a> = Transaction<'a, Postgres>;

/// A committed opinion about an exact Task revision, including a Task without any inputs.
/// Keep the Task binding with the opinion. Never include account incarnations or Session data.
pub struct SessionDelegatedReview {
    delegation: ReviewDelegationId,
    delegation_revision: RevisionNumber,
    task: TaskRef,
    task_revision: RevisionNumber,
    review: ReviewRecord,
}

impl SessionDelegatedReview {
    pub fn delegation_id(&self) -> ReviewDelegationId {
        self.delegation
    }
    pub fn task(&self) -> TaskRef {
        self.task
    }
    pub fn task_revision(&self) -> RevisionNumber {
        self.task_revision
    }
    pub fn review(&self) -> &ReviewRecord {
        &self.review
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SessionDelegatedReviewError {
    #[error(transparent)]
    Session(#[from] SessionCommandError),
    #[error("the review invitation has already been answered")]
    AlreadySubmitted,
    #[error("the delegated review operation could not be confirmed")]
    Unavailable,
}

impl From<SessionReviewReadError> for Error {
    fn from(error: SessionReviewReadError) -> Self {
        match error {
            SessionReviewReadError::Session(error) => Self::Session(error),
            SessionReviewReadError::Unavailable => Self::Unavailable,
        }
    }
}

impl From<PrivateWorkError> for Error {
    fn from(error: PrivateWorkError) -> Self {
        SessionReviewReadError::from(error).into()
    }
}
impl From<SessionReviewDelegationMetadataError> for Error {
    fn from(error: SessionReviewDelegationMetadataError) -> Self {
        SessionReviewReadError::from(error).into()
    }
}
impl From<ReviewDelegationStoreError> for Error {
    fn from(_: ReviewDelegationStoreError) -> Self {
        Self::Unavailable
    }
}
impl From<sqlx::Error> for Error {
    fn from(_: sqlx::Error) -> Self {
        Self::Unavailable
    }
}

enum Action<'a> {
    Submit(HumanReviewEdit),
    Inspect,
    Acceptance(&'a SessionTaskAcceptanceRequest, AcceptanceMode),
}

// Even a duplicate notice is private and must survive the final authorization checks.
enum Observation {
    Absent,
    Duplicate,
    Opinion(Box<SessionDelegatedReview>),
    Acceptance(Box<SessionTaskAcceptance>),
}

impl Observation {
    fn into_opinion(self) -> Result<Option<SessionDelegatedReview>> {
        match self {
            Self::Absent => Ok(None),
            Self::Duplicate => Err(Error::AlreadySubmitted),
            Self::Opinion(item) => Ok(Some(*item)),
            Self::Acceptance(_) => Err(Error::Unavailable),
        }
    }
}

impl DurableAuthSource {
    /// Only the invited reviewer can answer once. The host supplies no author, targets,
    /// policy, timestamps or Review identifier. Never recover an earlier receipt by replay.
    pub async fn submit_session_delegated_review(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        expected_revision: RevisionNumber,
        edit: HumanReviewEdit,
    ) -> Result<Option<SessionDelegatedReview>> {
        self.delegated_review(
            token,
            workspace,
            id,
            expected_revision,
            Action::Submit(edit),
        )
        .await?
        .into_opinion()
    }

    /// Only the original owner can inspect a current opinion while the invitation remains valid.
    pub async fn read_session_delegated_review(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        expected_revision: RevisionNumber,
    ) -> Result<Option<SessionDelegatedReview>> {
        self.delegated_review(token, workspace, id, expected_revision, Action::Inspect)
            .await?
            .into_opinion()
    }

    async fn delegated_review(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        id: ReviewDelegationId,
        expected_revision: RevisionNumber,
        action: Action<'_>,
    ) -> Result<Observation> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let writing = matches!(
                action,
                Action::Submit(_) | Action::Acceptance(_, AcceptanceMode::Accept)
            );
            if writing {
                sqlx::query("SET LOCAL synchronous_commit = on")
                    .execute(&mut *tx)
                    .await?;
            }
            let mut context = metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let actor = ReviewParticipantRef::new(context.owner, context.account_id());
            let store = metadata.store();
            if writing {
                // Direct writer fence before any SHARE or work locks, including on a miss.
                store.lock_session_ledger(&mut tx).await?;
            }
            // Only submission selects by reviewer. Acceptance always selects by owner.
            let pending = if matches!(action, Action::Submit(_)) {
                store
                    .read_reviewer_in_transaction(&mut tx, id, actor, expected_revision)
                    .await?
            } else {
                store.read_owned_in_transaction(&mut tx, id, actor).await?
            };
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            let grant = pending.record().filter(|record| {
                record.revision() == expected_revision && record.revoked_at().is_none()
            });
            let mut result = Observation::Absent;
            if let Some(grant) = grant {
                workspace
                    .work
                    .validate_request(self, token, grant.intent())
                    .map_err(SessionReviewReadError::from)?;
                result = self
                    .answer_or_inspect(&mut tx, &mut context, workspace, grant, action)
                    .await?;
                context.select_target(&mut tx, store.namespace()).await?;
            }
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await?;
            store.verify_read_in_transaction(&mut tx, &pending).await?;
            if !matches!(result, Observation::Absent) {
                workspace
                    .verify_admission()
                    .await
                    .map_err(|_| Error::Unavailable)?;
            }
            if writing {
                sqlx::query("SET LOCAL synchronous_commit = on")
                    .execute(&mut *tx)
                    .await?;
            }
            if let Some(grant) = grant {
                let window = grant.intent().validity();
                if !context
                    .finish_in_window(self, &mut tx, window.not_before(), window.expires_at())
                    .await?
                {
                    if writing
                        && matches!(result, Observation::Opinion(_) | Observation::Acceptance(_))
                    {
                        return Err(Error::Unavailable);
                    }
                    result = Observation::Absent;
                }
            } else {
                context.finish(self, &mut tx).await?;
            }
            tx.commit().await?;
            Ok(result)
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }

    async fn answer_or_inspect(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        workspace: &SessionReviewDelegationIssueWorkspace,
        grant: &StoredReviewDelegation,
        action: Action<'_>,
    ) -> Result<Observation> {
        let store = workspace.metadata().store();
        let intent = grant.intent();
        if !store.has_review_invitation(tx, grant).await? {
            return Ok(Observation::Absent);
        }
        let usage = match action {
            Action::Submit(_) => ReviewWorkUse::SubmitOpinion,
            Action::Inspect => ReviewWorkUse::InspectOpinion,
            Action::Acceptance(request, _) => {
                if !request.matches_grant(grant) {
                    return Ok(Observation::Absent);
                }
                ReviewWorkUse::InspectOpinion
            }
        };
        let Some(original) = self
            .review_work(tx, context, workspace, intent, usage)
            .await?
        else {
            return Ok(Observation::Absent);
        };
        context.select_target(tx, store.namespace()).await?;
        let snapshot = store.review_snapshot(original.task(), original.manifest())?;
        let invitation = store.review_invitation(tx, grant, &snapshot).await?;
        let review = match (action, invitation) {
            (_, None) => return Err(Error::Unavailable),
            (Action::Inspect | Action::Acceptance(..), Some(ReviewInvitation::Open)) => {
                return Ok(Observation::Absent)
            }
            (Action::Inspect, Some(ReviewInvitation::Submitted(review))) => *review,
            (Action::Acceptance(request, mode), Some(ReviewInvitation::Submitted(review))) => {
                if request.review != review.reference {
                    return Ok(Observation::Absent);
                }
                return acceptance::Decision {
                    request,
                    mode,
                    grant,
                    review: &review,
                    work: &original,
                }
                .apply(self, tx, context, workspace)
                .await;
            }
            (Action::Submit(_), Some(ReviewInvitation::Submitted(_))) => {
                return Ok(Observation::Duplicate);
            }
            (Action::Submit(edit), Some(ReviewInvitation::Open)) => {
                context.recheck_selected_for(self.authority_id, tx).await?;
                let (review, mutation) = store.submit_opinion(tx, grant, &snapshot, edit).await?;
                sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                    .execute(&mut **tx)
                    .await?;
                store.verify_mutation_in_transaction(tx, &mutation).await?;
                if !matches!(store.review_invitation(tx, grant, &snapshot).await?,
                    Some(ReviewInvitation::Submitted(current)) if *current == review)
                {
                    return Err(Error::Unavailable);
                }
                context.recheck_selected_for(self.authority_id, tx).await?;
                if self
                    .review_work(tx, context, workspace, intent, usage)
                    .await?
                    != Some(original)
                {
                    return Err(Error::Unavailable);
                }
                review
            }
        };
        Ok(Observation::Opinion(Box::new(SessionDelegatedReview {
            delegation: grant.id(),
            delegation_revision: grant.revision(),
            task: intent.task(),
            task_revision: intent.task_revision(),
            review,
        })))
    }
}

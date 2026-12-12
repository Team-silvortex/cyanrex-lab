//! An explicit owner decision applies to one exact Task version and one reviewed opinion.
use super::*;
use crate::{
    models::collaboration::{
        HumanReviewVerdict, PrincipalRef, ReviewJudgment, ReviewRef, VersionedName,
    },
    services::review_delegation_store::AcceptanceState,
};

/// All selectors are required. A request is a comparison against current storage, never proof
/// that the caller can act or that the work has been accepted.
#[derive(Clone, PartialEq, Eq)]
pub struct SessionTaskAcceptanceRequest {
    pub delegation_id: ReviewDelegationId,
    pub delegation_revision: RevisionNumber,
    pub task: TaskRef,
    pub task_revision: RevisionNumber,
    pub policy: VersionedName,
    pub review: ReviewRef,
}

impl SessionDelegatedReview {
    /// Copy the exact selectors of the displayed approval. Never select a later review by ID.
    pub fn acceptance_request(&self) -> Option<SessionTaskAcceptanceRequest> {
        let ReviewJudgment::Human {
            policy,
            verdict: HumanReviewVerdict::Approved,
            ..
        } = &self.review.judgment
        else {
            return None;
        };
        Some(SessionTaskAcceptanceRequest {
            delegation_id: self.delegation,
            delegation_revision: self.delegation_revision,
            task: self.task,
            task_revision: self.task_revision,
            policy: policy.clone(),
            review: self.review.reference,
        })
    }
}

impl SessionTaskAcceptanceRequest {
    pub(super) fn matches_grant(&self, grant: &StoredReviewDelegation) -> bool {
        let intent = grant.intent();
        self.delegation_id == grant.id()
            && self.delegation_revision == grant.revision()
            && self.task == intent.task()
            && self.task_revision == intent.task_revision()
            && self.review.workspace == self.task.workspace
            && &self.policy == intent.policy()
    }
}

/// No comment, body, account incarnation or credential is part of this observation.
pub struct SessionTaskAcceptance {
    request: SessionTaskAcceptanceRequest,
    owner: PrincipalRef,
    reviewer: PrincipalRef,
    accepted_at: UtcTimestamp,
}

impl SessionTaskAcceptance {
    pub fn request(&self) -> &SessionTaskAcceptanceRequest {
        &self.request
    }
    pub fn owner(&self) -> PrincipalRef {
        self.owner
    }
    pub fn reviewer(&self) -> PrincipalRef {
        self.reviewer
    }
    pub fn accepted_at(&self) -> UtcTimestamp {
        self.accepted_at
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum SessionTaskAcceptanceError {
    #[error(transparent)]
    Session(#[from] SessionCommandError),
    #[error("the task revision has already been accepted")]
    AlreadyAccepted,
    #[error("the task acceptance operation could not be confirmed")]
    Unavailable,
}

impl From<SessionDelegatedReviewError> for SessionTaskAcceptanceError {
    fn from(error: SessionDelegatedReviewError) -> Self {
        match error {
            Error::Session(error) => Self::Session(error),
            _ => Self::Unavailable,
        }
    }
}

type Outcome = std::result::Result<Option<SessionTaskAcceptance>, SessionTaskAcceptanceError>;

#[derive(Clone, Copy)]
pub(super) enum AcceptanceMode {
    Accept,
    Inspect,
}

impl DurableAuthSource {
    /// Accept once per Task revision in this ledger. Never advance the Task or modify Review.
    pub async fn accept_session_task_revision(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        request: &SessionTaskAcceptanceRequest,
    ) -> Outcome {
        self.task_acceptance(token, workspace, request, AcceptanceMode::Accept)
            .await
    }

    /// Owner-only observation while the original approval, participants and work are current.
    /// Historical decisions remain stored. This cannot recover a prior commit acknowledgement.
    pub async fn read_session_task_acceptance(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        request: &SessionTaskAcceptanceRequest,
    ) -> Outcome {
        self.task_acceptance(token, workspace, request, AcceptanceMode::Inspect)
            .await
    }

    async fn task_acceptance(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        request: &SessionTaskAcceptanceRequest,
        mode: AcceptanceMode,
    ) -> Outcome {
        match self
            .delegated_review(
                token,
                workspace,
                request.delegation_id,
                request.delegation_revision,
                Action::Acceptance(request, mode),
            )
            .await?
        {
            Observation::Absent => Ok(None),
            Observation::Duplicate => Err(SessionTaskAcceptanceError::AlreadyAccepted),
            Observation::Acceptance(value) => Ok(Some(*value)),
            Observation::Opinion(_) => Err(SessionTaskAcceptanceError::Unavailable),
        }
    }
}

pub(super) struct Decision<'a> {
    pub request: &'a SessionTaskAcceptanceRequest,
    pub mode: AcceptanceMode,
    pub grant: &'a StoredReviewDelegation,
    pub review: &'a ReviewRecord,
    pub work: &'a SessionReviewWork,
}

impl Decision<'_> {
    /// The enclosing command retains the actor Session, original ledger and work locks.
    pub(super) async fn apply(
        self,
        source: &DurableAuthSource,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        workspace: &SessionReviewDelegationIssueWorkspace,
    ) -> Result<Observation> {
        let store = workspace.metadata().store();
        let intent = self.grant.intent();
        let Some(basis) = store.acceptance_basis(
            self.grant,
            self.work.task(),
            self.work.manifest(),
            self.review,
        )?
        else {
            return Ok(Observation::Absent);
        };
        let state = store.acceptance_state(tx, &basis).await?;
        let accepted_at = match (self.mode, state) {
            (AcceptanceMode::Inspect, AcceptanceState::Recorded(at)) => at,
            (AcceptanceMode::Inspect, _) => return Ok(Observation::Absent),
            (AcceptanceMode::Accept, AcceptanceState::Vacant) => {
                context
                    .recheck_selected_for(source.authority_id, tx)
                    .await?;
                let (at, pending) = store.insert_acceptance(tx, self.grant, &basis).await?;
                sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                    .execute(&mut **tx)
                    .await?;
                store.verify_mutation_in_transaction(tx, &pending).await?;
                let snapshot = store.review_snapshot(self.work.task(), self.work.manifest())?;
                if !matches!(store.acceptance_state(tx, &basis).await?,
                    AcceptanceState::Recorded(current) if current == at)
                    || !matches!(store.review_invitation(tx, self.grant, &snapshot).await?,
                        Some(ReviewInvitation::Submitted(current)) if current.as_ref() == self.review)
                {
                    return Err(Error::Unavailable);
                }
                context
                    .recheck_selected_for(source.authority_id, tx)
                    .await?;
                let current = source
                    .review_work(
                        tx,
                        context,
                        workspace,
                        intent,
                        ReviewWorkUse::InspectOpinion,
                    )
                    .await?;
                if current.as_ref() != Some(self.work) {
                    return Err(Error::Unavailable);
                }
                at
            }
            (AcceptanceMode::Accept, _) => return Ok(Observation::Duplicate),
        };
        Ok(Observation::Acceptance(Box::new(SessionTaskAcceptance {
            request: self.request.clone(),
            owner: intent.owner().principal(),
            reviewer: self.review.reviewer,
            accepted_at,
        })))
    }
}

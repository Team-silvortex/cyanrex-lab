//! Discover current shares for either side of one configured pair. No stored mailbox,
//! arbitrary participant selector, or reusable permission to read or submit.
use super::{review_delegation_read::ReviewWorkUse, *};
use crate::models::collaboration::{
    HumanReviewVerdict, PrincipalId, ReviewDelegationId, ReviewJudgment, ReviewParticipantRef,
    RevisionNumber, TaskId,
};
use crate::services::review_delegation_store::{
    AcceptanceState, ReviewDelegationStore, ReviewInvitation, StoredReviewDelegation,
};
pub(crate) use crate::services::review_delegation_store::{
    ReviewPageSide as SessionReviewSide, REVIEW_PAGE_SIZE,
};
use SessionReviewReadError as Error;

pub(crate) struct SessionReviewPage {
    pub(crate) next_offset: Option<u32>,
    pub(crate) items: Vec<SessionReviewPageItem>,
}

pub(crate) struct SessionReviewPageItem {
    pub(crate) delegation_id: ReviewDelegationId,
    pub(crate) delegation_revision: RevisionNumber,
    pub(crate) task_id: TaskId,
    pub(crate) task_revision: RevisionNumber,
    pub(crate) title: String,
    pub(crate) summary: SessionReviewSummary,
}

pub(crate) enum SessionReviewSummary {
    Received {
        owner_id: PrincipalId,
        review_state: SessionReviewAccess,
    },
    Sent {
        reviewer_id: PrincipalId,
        progress: SessionReviewProgress,
    },
}

pub(crate) enum SessionReviewProgress {
    ReadOnly,
    Invited,
    Commented,
    ChangesRequested,
    Approved,
    Accepted,
}

impl SessionReviewWork {
    /// The owner may see the verdict. Discard its text and private identifiers here.
    /// An approval only becomes Accepted when this very opinion backed the decision.
    async fn progress(
        &self,
        tx: &mut Transaction<'_, Postgres>,
        store: &ReviewDelegationStore,
        record: &StoredReviewDelegation,
    ) -> std::result::Result<SessionReviewProgress, Error> {
        use SessionReviewProgress as Progress;
        let review = match self.invitation(tx, store, record).await? {
            None => return Ok(Progress::ReadOnly),
            Some(ReviewInvitation::Open) => return Ok(Progress::Invited),
            Some(ReviewInvitation::Submitted(review)) => review,
        };
        let ReviewJudgment::Human { verdict, .. } = &review.judgment else {
            return Err(Error::Unavailable);
        };
        match verdict {
            HumanReviewVerdict::Commented => return Ok(Progress::Commented),
            HumanReviewVerdict::ChangesRequested => return Ok(Progress::ChangesRequested),
            HumanReviewVerdict::Approved => {}
        }
        let basis = store
            .acceptance_basis(record, self.task(), self.manifest(), &review)
            .map_err(|_| Error::Unavailable)?;
        let Some(basis) = basis else {
            // An approval is still an opinion even if the Task cannot be accepted.
            return Ok(Progress::Approved);
        };
        match store
            .acceptance_state(tx, &basis)
            .await
            .map_err(|_| Error::Unavailable)?
        {
            AcceptanceState::Recorded(_) => Ok(Progress::Accepted),
            AcceptanceState::Vacant | AcceptanceState::OtherOpinion => Ok(Progress::Approved),
        }
    }
}

impl DurableAuthSource {
    /// An unknown named recipient cannot form an intent. Use the same actor check as
    /// a private negative index lookup, without issuing a command or reading any grants.
    pub(crate) async fn check_missing_review_session(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
    ) -> std::result::Result<(), Error> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let context = metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            context.finish(self, &mut tx).await?;
            tx.commit().await.map_err(|_| Error::Unavailable)
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }

    /// The configuration is an upper bound. Check each pinned incarnation against the
    /// current workspace in the same bounded transaction as the owner's Session.
    pub(crate) async fn session_reviewers(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
    ) -> std::result::Result<Option<Vec<ReviewParticipantRef>>, Error> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let context = metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let actor = ReviewParticipantRef::new(context.owner, context.account_id());
            let store = metadata.store();
            let Some(reviewers) = store.reviewers_for(actor) else {
                context.finish(self, &mut tx).await?;
                tx.commit().await.map_err(|_| Error::Unavailable)?;
                return Ok(None);
            };
            store
                .verify_review_roster(&mut tx)
                .await
                .map_err(|_| Error::Unavailable)?;
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            let mut active = Vec::new();
            for &candidate in reviewers {
                if context
                    .private_subject_available(
                        self.authority_id,
                        &mut tx,
                        candidate.principal(),
                        candidate.account_id(),
                    )
                    .await?
                {
                    active.push(candidate);
                }
            }
            store
                .verify_review_roster(&mut tx)
                .await
                .map_err(|_| Error::Unavailable)?;
            workspace
                .verify_admission()
                .await
                .map_err(|_| Error::Unavailable)?;
            context.finish(self, &mut tx).await?;
            tx.commit().await.map_err(|_| Error::Unavailable)?;
            Ok(Some(active))
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }

    pub(crate) async fn session_review_page(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        offset: u32,
        side: SessionReviewSide,
        reviewer_id: Option<PrincipalId>,
    ) -> std::result::Result<Option<SessionReviewPage>, Error> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let mut context = metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let actor = ReviewParticipantRef::new(context.owner, context.account_id());
            let store = metadata.store();
            let Some(page) = store
                .pending_review_page(&mut tx, side, actor, offset, reviewer_id)
                .await
                .map_err(|_| Error::Unavailable)?
            else {
                context.finish(self, &mut tx).await?;
                tx.commit().await.map_err(|_| Error::Unavailable)?;
                return Ok(None);
            };
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            let mut pending = Vec::new();
            let usage = match side {
                SessionReviewSide::Inbox => ReviewWorkUse::Inbox,
                SessionReviewSide::Outbox => ReviewWorkUse::InspectOpinion,
            };
            let peer_id = page.peer.principal().principal_id;
            for record in page.records() {
                let intent = record.intent();
                workspace.work.validate_request(self, token, intent)?;
                let work = self
                    .review_work(&mut tx, &mut context, workspace, intent, usage)
                    .await?;
                context.select_target(&mut tx, store.namespace()).await?;
                let Some(work) = work else { continue };
                let summary = match side {
                    SessionReviewSide::Inbox => SessionReviewSummary::Received {
                        owner_id: peer_id,
                        review_state: work.access(&mut tx, store, record).await?,
                    },
                    SessionReviewSide::Outbox => SessionReviewSummary::Sent {
                        reviewer_id: peer_id,
                        progress: work.progress(&mut tx, store, record).await?,
                    },
                };
                pending.push((
                    intent.validity(),
                    SessionReviewPageItem {
                        delegation_id: record.id(),
                        delegation_revision: record.revision(),
                        task_id: work.task().reference.task_id,
                        task_revision: work.task().revision,
                        title: work.task().title.clone(),
                        summary,
                    },
                ));
            }

            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await
                .map_err(|_| Error::Unavailable)?;
            store
                .verify_review_page(&mut tx, &page)
                .await
                .map_err(|_| Error::Unavailable)?;
            workspace
                .verify_admission()
                .await
                .map_err(|_| Error::Unavailable)?;
            let available = context
                .private_subject_available(
                    self.authority_id,
                    &mut tx,
                    page.peer.principal(),
                    page.peer.account_id(),
                )
                .await?;
            let now = context.finish_review_page(self, &mut tx).await?;
            tx.commit().await.map_err(|_| Error::Unavailable)?;

            // Never backfill expired or stale rows by scanning beyond the requested window.
            let items = pending
                .into_iter()
                .filter_map(|(window, item)| (available && window.contains(now)).then_some(item))
                .collect();
            Ok(Some(SessionReviewPage {
                next_offset: if available { page.next_offset() } else { None },
                items,
            }))
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }
}

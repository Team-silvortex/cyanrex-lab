//! Discover shares, activity and conversations for either side of one configured pair.
//! No stored mailbox, arbitrary participant selector, or reusable permission to read or submit.
use super::{review_delegation_read::ReviewWorkUse, *};
use crate::models::collaboration::{
    HumanReviewVerdict, PrincipalId, ReviewDelegationId, ReviewJudgment, ReviewParticipantRef,
    RevisionNumber, TaskId,
};
use crate::services::review_delegation_store::{
    AcceptanceState, ReviewDelegationStore, ReviewInvitation, ReviewPageView,
    StoredReviewDelegation,
};
pub(crate) use crate::services::review_delegation_store::{
    ReviewPageSide as SessionReviewSide, REVIEW_PAGE_SIZE,
};
use SessionReviewReadError as Error;

enum PageProjection {
    Mailbox,
    Activity { threads: Option<ReviewThreadTables> },
    Conversations { threads: ReviewThreadTables },
}

pub(crate) struct SessionReviewPage {
    pub(crate) next_offset: Option<u32>,
    pub(crate) items: Vec<SessionReviewPageItem>,
}

pub(crate) struct SessionReviewActivityPage {
    pub(crate) next_offset: Option<u32>,
    pub(crate) items: Vec<SessionReviewActivityItem>,
}

pub(crate) enum SessionReviewActivityItem {
    Active {
        entry: SessionReviewPageItem,
        issued_at: UtcTimestamp,
        reviewed_at: Option<UtcTimestamp>,
        accepted_at: Option<UtcTimestamp>,
        unread: Option<bool>,
        text_unread: Option<bool>,
        last_message_at: Option<UtcTimestamp>,
    },
    Revoked {
        delegation_id: ReviewDelegationId,
        delegation_revision: RevisionNumber,
        reviewer_id: PrincipalId,
        issued_at: UtcTimestamp,
        revoked_at: UtcTimestamp,
    },
}

impl SessionReviewActivityItem {
    // SQL only proposes positions. Confirm each using the authorized work and
    // checked history, and expose text times only on the conversation list.
    fn check_position(
        &mut self,
        view: ReviewPageView,
        sort_at: i64,
        texts: Option<(bool, Option<UtcTimestamp>)>,
    ) -> std::result::Result<(), Error> {
        let Self::Active {
            issued_at,
            reviewed_at,
            accepted_at,
            text_unread,
            last_message_at,
            ..
        } = self
        else {
            return Err(Error::Unavailable);
        };
        let latest = match view {
            ReviewPageView::Mailbox => None,
            ReviewPageView::Activity => accepted_at.or(*reviewed_at),
            ReviewPageView::Conversations { .. } => texts.ok_or(Error::Unavailable)?.1,
        };
        if latest.unwrap_or(*issued_at).unix_seconds() != sort_at {
            return Err(Error::Unavailable);
        }
        *text_unread = texts.map(|(unread, _)| unread);
        *last_message_at = match view {
            ReviewPageView::Conversations { .. } => latest,
            _ => None,
        };
        Ok(())
    }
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
        invitation: Option<ReviewInvitation>,
    ) -> std::result::Result<(SessionReviewProgress, Option<UtcTimestamp>), Error> {
        use SessionReviewProgress as Progress;
        let review = match invitation {
            None => return Ok((Progress::ReadOnly, None)),
            Some(ReviewInvitation::Open) => return Ok((Progress::Invited, None)),
            Some(ReviewInvitation::Submitted(review)) => review,
        };
        let ReviewJudgment::Human { verdict, .. } = &review.judgment else {
            return Err(Error::Unavailable);
        };
        match verdict {
            HumanReviewVerdict::Commented => return Ok((Progress::Commented, None)),
            HumanReviewVerdict::ChangesRequested => return Ok((Progress::ChangesRequested, None)),
            HumanReviewVerdict::Approved => {}
        }
        let basis = store
            .acceptance_basis(record, self.task(), self.manifest(), &review)
            .map_err(|_| Error::Unavailable)?;
        let Some(basis) = basis else {
            // An approval is still an opinion even if the Task cannot be accepted.
            return Ok((Progress::Approved, None));
        };
        match store
            .acceptance_state(tx, &basis)
            .await
            .map_err(|_| Error::Unavailable)?
        {
            AcceptanceState::Recorded(at) => Ok((Progress::Accepted, Some(at))),
            AcceptanceState::Vacant | AcceptanceState::OtherOpinion => {
                Ok((Progress::Approved, None))
            }
        }
    }

    pub(super) async fn active_item(
        &self,
        tx: &mut Transaction<'_, Postgres>,
        store: &ReviewDelegationStore,
        record: &StoredReviewDelegation,
        side: SessionReviewSide,
        read_table: Option<u32>,
    ) -> std::result::Result<SessionReviewActivityItem, Error> {
        let issued_at = record.issued_at();
        let invitation = self.invitation(tx, store, record).await?;
        let reviewed_at = match &invitation {
            Some(ReviewInvitation::Submitted(review)) => Some(review.created_at),
            _ => None,
        };
        let (summary, accepted_at) = match side {
            SessionReviewSide::Inbox => (
                SessionReviewSummary::Received {
                    owner_id: record.intent().owner().principal().principal_id,
                    review_state: SessionReviewAccess::from_invitation(record, invitation),
                },
                None,
            ),
            SessionReviewSide::Outbox => {
                let (progress, accepted_at) = self.progress(tx, store, record, invitation).await?;
                (
                    SessionReviewSummary::Sent {
                        reviewer_id: record.intent().reviewer().principal().principal_id,
                        progress,
                    },
                    accepted_at,
                )
            }
        };
        let unread = if let Some(table) = read_table {
            let actor = match side {
                SessionReviewSide::Inbox => record.intent().reviewer(),
                SessionReviewSide::Outbox => record.intent().owner(),
            };
            let seen = store
                .thread_seen(tx, table, record, actor)
                .await
                .map_err(|_| Error::Unavailable)?;
            let incoming = side == SessionReviewSide::Inbox || reviewed_at.is_some();
            if seen && !incoming {
                return Err(Error::Unavailable);
            }
            Some(incoming && !seen)
        } else {
            None
        };
        Ok(SessionReviewActivityItem::Active {
            entry: SessionReviewPageItem {
                delegation_id: record.id(),
                delegation_revision: record.revision(),
                task_id: self.task().reference.task_id,
                task_revision: self.task().revision,
                title: self.task().title.clone(),
                summary,
            },
            issued_at,
            reviewed_at,
            accepted_at,
            unread,
            text_unread: None,
            last_message_at: None,
        })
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
        let Some(page) = self
            .project_review_page(
                token,
                workspace,
                offset,
                side,
                reviewer_id,
                PageProjection::Mailbox,
            )
            .await?
        else {
            return Ok(None);
        };
        let items = page
            .items
            .into_iter()
            .map(|item| match item {
                SessionReviewActivityItem::Active { entry, .. } => Ok(entry),
                SessionReviewActivityItem::Revoked { .. } => Err(Error::Unavailable),
            })
            .collect::<std::result::Result<_, _>>()?;
        Ok(Some(SessionReviewPage {
            next_offset: page.next_offset,
            items,
        }))
    }

    pub(crate) async fn session_review_activity(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        offset: u32,
        side: SessionReviewSide,
        reviewer_id: Option<PrincipalId>,
        threads: Option<ReviewThreadTables>,
    ) -> std::result::Result<Option<SessionReviewActivityPage>, Error> {
        self.project_review_page(
            token,
            workspace,
            offset,
            side,
            reviewer_id,
            PageProjection::Activity { threads },
        )
        .await
    }

    pub(crate) async fn session_review_conversations(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        offset: u32,
        side: SessionReviewSide,
        reviewer_id: Option<PrincipalId>,
        threads: ReviewThreadTables,
    ) -> std::result::Result<Option<SessionReviewActivityPage>, Error> {
        self.project_review_page(
            token,
            workspace,
            offset,
            side,
            reviewer_id,
            PageProjection::Conversations { threads },
        )
        .await
    }

    async fn project_review_page(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        offset: u32,
        side: SessionReviewSide,
        reviewer_id: Option<PrincipalId>,
        projection: PageProjection,
    ) -> std::result::Result<Option<SessionReviewActivityPage>, Error> {
        let (view, threads) = match projection {
            PageProjection::Mailbox => (ReviewPageView::Mailbox, None),
            PageProjection::Activity { threads } => (ReviewPageView::Activity, threads),
            PageProjection::Conversations { threads } => (
                ReviewPageView::Conversations {
                    reads: threads.reads,
                    messages: threads.messages.ok_or(Error::Unavailable)?,
                },
                Some(threads),
            ),
        };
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
                .pending_review_page(&mut tx, side, actor, offset, reviewer_id, view)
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
            for (record, sort_at) in page.records() {
                let intent = record.intent();
                workspace.work.validate_request(self, token, intent)?;
                if let Some(revoked_at) = record.revoked_at() {
                    // The original validity window controls access to work. Owner
                    // metadata survives closure but still requires both accounts.
                    if view != ReviewPageView::Activity
                        || side != SessionReviewSide::Outbox
                        || intent.owner() != actor
                        || intent.reviewer() != page.peer
                        || revoked_at.unix_seconds() != sort_at
                        || revoked_at < record.issued_at()
                    {
                        return Err(Error::Unavailable);
                    }
                    pending.push((
                        None,
                        SessionReviewActivityItem::Revoked {
                            delegation_id: record.id(),
                            delegation_revision: record.revision(),
                            reviewer_id: page.peer.principal().principal_id,
                            issued_at: record.issued_at(),
                            revoked_at,
                        },
                    ));
                    continue;
                }
                let work = self
                    .review_work(&mut tx, &mut context, workspace, intent, usage)
                    .await?;
                context.select_target(&mut tx, store.namespace()).await?;
                let Some(work) = work else { continue };
                let mut activity = work
                    .active_item(
                        &mut tx,
                        store,
                        record,
                        side,
                        threads.map(|tables| tables.reads),
                    )
                    .await?;
                // A list may inspect message digests but never fetches text bodies.
                let texts = match threads.and_then(|t| t.messages) {
                    Some(tables) => Some(
                        store
                            .thread_text_summary(&mut tx, tables, record, actor)
                            .await
                            .map_err(|_| Error::Unavailable)?,
                    ),
                    None => None,
                };
                activity.check_position(view, sort_at, texts)?;
                pending.push((Some(intent.validity()), activity));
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
                .filter_map(|(window, item)| {
                    (available && window.is_none_or(|w| w.contains(now))).then_some(item)
                })
                .collect();
            Ok(Some(SessionReviewActivityPage {
                next_offset: if available { page.next_offset() } else { None },
                items,
            }))
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::review_delegation_store::ThreadMessageTables;

    #[test]
    fn conversations_order_by_checked_text_time_or_issuance_only() {
        let view = ReviewPageView::Conversations {
            reads: 1,
            messages: ThreadMessageTables {
                messages: 2,
                receipts: 3,
            },
        };
        let at = |seconds| UtcTimestamp::from_unix_parts(seconds, 0).unwrap();
        let project = |view, sort_at, summary| {
            let mut item = SessionReviewActivityItem::Active {
                entry: SessionReviewPageItem {
                    delegation_id: Uuid::new_v4().try_into().unwrap(),
                    delegation_revision: 1.try_into().unwrap(),
                    task_id: Uuid::new_v4().try_into().unwrap(),
                    task_revision: 1.try_into().unwrap(),
                    title: "Share".into(),
                    summary: SessionReviewSummary::Sent {
                        reviewer_id: Uuid::new_v4().try_into().unwrap(),
                        progress: SessionReviewProgress::Accepted,
                    },
                },
                issued_at: at(100),
                reviewed_at: Some(at(120)),
                accepted_at: Some(at(130)),
                unread: Some(false),
                text_unread: None,
                last_message_at: None,
            };
            item.check_position(view, sort_at, summary)?;
            let SessionReviewActivityItem::Active {
                last_message_at,
                text_unread,
                ..
            } = item
            else {
                unreachable!()
            };
            Ok::<_, Error>((last_message_at, text_unread))
        };
        let text = Some((true, Some(at(110))));
        let empty = Some((false, None));
        assert_eq!(
            project(view, 110, text).unwrap(),
            (Some(at(110)), Some(true))
        );
        assert_eq!(project(view, 100, empty).unwrap(), (None, Some(false)));
        assert_eq!(
            project(view, 100, Some((false, Some(at(100))))).unwrap(),
            (Some(at(100)), Some(false))
        );
        assert!(project(view, 100, None).is_err());
        assert!(project(view, 110, empty).is_err());
        for wrong in [100, 120, 130] {
            assert!(project(view, wrong, text).is_err());
        }
        assert_eq!(
            project(ReviewPageView::Activity, 130, text).unwrap(),
            (None, Some(true))
        );
        assert_eq!(
            project(ReviewPageView::Mailbox, 100, None).unwrap(),
            (None, None)
        );
    }
}

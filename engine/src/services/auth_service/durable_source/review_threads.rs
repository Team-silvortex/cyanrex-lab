//! One conversation per active delegation. Discussion and its acknowledgements
//! share the work authorization transaction but never issue a formal opinion.
use super::{review_delegation_read::ReviewWorkUse, *};
use crate::models::collaboration::{ReviewDelegationId, ReviewParticipantRef, RevisionNumber};
use crate::services::review_delegation_store::{
    MessagePage, MessageWindow, ReviewDelegationStoreError as StoreError, ThreadMessage,
    ThreadMessageAction, ThreadMessageTables,
};
use SessionReviewActivityItem::Active;
use SessionReviewReadError as Error;

#[derive(Clone, Copy)]
pub(crate) struct ReviewThreadTables {
    pub reads: u32,
    pub messages: Option<ThreadMessageTables>,
}

pub(crate) enum ReviewThreadAction {
    Inspect,
    Page(MessageWindow),
    MarkSystemRead,
    Send {
        message_id: uuid::Uuid,
        text: String,
    },
    MarkTextsRead {
        through: u32,
    },
}

pub(crate) struct ReviewThreadRequest {
    pub side: SessionReviewSide,
    pub id: ReviewDelegationId,
    pub revision: RevisionNumber,
    pub action: ReviewThreadAction,
}

pub(crate) enum ReviewThreadReply {
    Ready {
        item: Box<SessionReviewActivityItem>,
        messages: Option<Vec<ThreadMessage>>,
    },
    Page {
        item: Box<SessionReviewActivityItem>,
        page: MessagePage,
    },
    Conflict,
}

impl DurableAuthSource {
    pub(crate) async fn session_review_thread(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        tables: ReviewThreadTables,
        request: ReviewThreadRequest,
    ) -> std::result::Result<Option<ReviewThreadReply>, Error> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        let ReviewThreadRequest {
            side,
            id,
            revision,
            action,
        } = request;
        let writing = !matches!(
            action,
            ReviewThreadAction::Inspect | ReviewThreadAction::Page(_)
        );
        let mark = matches!(action, ReviewThreadAction::MarkSystemRead);
        let table = tables.reads;
        tokio::time::timeout(Duration::from_secs(10), async {
            let mut tx = self.review_metadata_transaction().await?;
            let mut context = metadata
                .begin_index_for(self.authority_id, &mut tx, token)
                .await?;
            let actor = ReviewParticipantRef::new(context.owner, context.account_id());
            let store = metadata.store();
            if writing {
                sqlx::query("SET LOCAL synchronous_commit = on")
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| Error::Unavailable)?;
                // Always take the writer fence before the grant and Task read locks.
                store
                    .lock_session_ledger(&mut tx)
                    .await
                    .map_err(|_| Error::Unavailable)?;
            }
            let (pending, usage) = match side {
                SessionReviewSide::Inbox => (
                    store
                        .read_reviewer_in_transaction(&mut tx, id, actor, revision)
                        .await,
                    ReviewWorkUse::Inbox,
                ),
                SessionReviewSide::Outbox => (
                    store.read_owned_in_transaction(&mut tx, id, actor).await,
                    ReviewWorkUse::InspectOpinion,
                ),
            };
            let pending = pending.map_err(|_| Error::Unavailable)?;
            context
                .recheck_selected_for(self.authority_id, &mut tx)
                .await?;
            let Some(grant) = pending
                .record()
                .filter(|r| r.revision() == revision && r.revoked_at().is_none())
            else {
                context.finish(self, &mut tx).await?;
                return Ok(None);
            };
            let intent = grant.intent();
            workspace.work.validate_request(self, token, intent)?;
            let Some(work) = self
                .review_work(&mut tx, &mut context, workspace, intent, usage)
                .await?
            else {
                return Ok(None);
            };
            context.select_target(&mut tx, store.namespace()).await?;
            let mut item = work
                .active_item(&mut tx, store, grant, side, Some(table))
                .await?;
            if mark {
                // The owner's own issuance and acceptance are never incoming messages.
                if side == SessionReviewSide::Outbox
                    && !matches!(
                        item,
                        Active {
                            reviewed_at: Some(_),
                            ..
                        }
                    )
                {
                    return Ok(None);
                }
                store
                    .mark_thread_seen(&mut tx, table, grant, actor)
                    .await
                    .map_err(|_| Error::Unavailable)?;
            }
            let operation = match &action {
                ReviewThreadAction::Inspect | ReviewThreadAction::MarkSystemRead => {
                    ThreadMessageAction::Read
                }
                ReviewThreadAction::Page(window) => ThreadMessageAction::Page(*window),
                ReviewThreadAction::Send { message_id, text } => ThreadMessageAction::Send {
                    message_id: *message_id,
                    text,
                },
                ReviewThreadAction::MarkTextsRead { through } => {
                    ThreadMessageAction::Acknowledge { through: *through }
                }
            };
            // Do not expose conflicts to a participant whose access expired during the command.
            let history = match tables.messages {
                Some(pins) => store
                    .thread_messages(&mut tx, pins, grant, actor, operation)
                    .await
                    .map(Some),
                None if matches!(operation, ThreadMessageAction::Read) => Ok(None),
                None => return Ok(None),
            };
            sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
                .execute(&mut *tx)
                .await
                .map_err(|_| Error::Unavailable)?;
            store
                .verify_read_in_transaction(&mut tx, &pending)
                .await
                .map_err(|_| Error::Unavailable)?;
            workspace
                .verify_admission()
                .await
                .map_err(|_| Error::Unavailable)?;
            if mark {
                item = work
                    .active_item(&mut tx, store, grant, side, Some(table))
                    .await?;
                if !matches!(
                    item,
                    Active {
                        unread: Some(false),
                        ..
                    }
                ) {
                    return Err(Error::Unavailable);
                }
            }
            if writing {
                sqlx::query("SET LOCAL synchronous_commit = on")
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| Error::Unavailable)?;
            }
            let peer = match side {
                SessionReviewSide::Inbox => intent.owner(),
                SessionReviewSide::Outbox => intent.reviewer(),
            };
            if !context
                .private_subject_available(
                    self.authority_id,
                    &mut tx,
                    peer.principal(),
                    peer.account_id(),
                )
                .await?
            {
                return Ok(None);
            }
            let window = intent.validity();
            if !context
                .finish_in_window(self, &mut tx, window.not_before(), window.expires_at())
                .await?
            {
                // Drop the transaction, including any provisional message or marker.
                return Ok(None);
            }
            let history = match history {
                Ok(history) => history,
                Err(StoreError::Conflict | StoreError::QuotaExceeded) => {
                    return Ok(Some(ReviewThreadReply::Conflict))
                }
                Err(_) => return Err(Error::Unavailable),
            };
            if let Active { text_unread, .. } = &mut item {
                *text_unread = history.as_ref().map(|page| page.first_unread.is_some());
            } else {
                return Err(Error::Unavailable);
            }
            let item = Box::new(item);
            let reply = if matches!(action, ReviewThreadAction::Page(_)) {
                ReviewThreadReply::Page {
                    item,
                    page: history.ok_or(Error::Unavailable)?,
                }
            } else {
                ReviewThreadReply::Ready {
                    item,
                    messages: history.map(|page| page.messages),
                }
            };
            tx.commit().await.map_err(|_| Error::Unavailable)?;
            Ok(Some(reply))
        })
        .await
        .map_err(|_| Error::Unavailable)?
    }
}

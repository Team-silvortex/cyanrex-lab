//! One conversation per active delegation. Discussion and its acknowledgements
//! share the work authorization transaction but never issue a formal opinion.
use super::{review_delegation_read::ReviewWorkUse, *};
use crate::models::collaboration::{ReviewDelegationId, ReviewParticipantRef, RevisionNumber};
#[cfg(target_os = "linux")]
use crate::models::collaboration::{TaskRef, TaskReviewDelegationIntent};
#[cfg(target_os = "linux")]
use crate::services::review_delegation_store::MAX_THREAD_MESSAGES;
use crate::services::review_delegation_store::{
    MessagePage, MessageWindow, ReviewDelegationStoreError as StoreError, StoredReviewDelegation,
    ThreadMessage, ThreadMessageAction, ThreadMessageTables,
};
use SessionReviewActivityItem::Active;
use SessionReviewReadError as Error;

#[derive(Clone, Copy)]
pub(crate) struct ReviewThreadTables {
    pub reads: u32,
    pub messages: Option<ThreadMessageTables>,
}

pub(crate) enum ReviewThreadAction {
    Files(Box<review_files::Operation>),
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

/// Additional restrictions from a local sync binding. These never confer access.
#[cfg(target_os = "linux")]
#[derive(Clone, Copy)]
pub(crate) struct ReviewSyncPins {
    pub owner: ReviewParticipantRef,
    pub reviewer: ReviewParticipantRef,
    pub task: TaskRef,
    pub task_revision: RevisionNumber,
}

#[cfg(target_os = "linux")]
impl ReviewSyncPins {
    fn matches(self, intent: &TaskReviewDelegationIntent) -> bool {
        self.owner == intent.owner()
            && self.reviewer == intent.reviewer()
            && self.task == intent.task()
            && self.task_revision == intent.task_revision()
    }
}

#[cfg(target_os = "linux")]
impl ReviewThreadAction {
    fn is_sync_page(&self) -> bool {
        matches!(
            self,
            Self::Page(MessageWindow::After(0..=MAX_THREAD_MESSAGES))
        )
    }
}

enum ThreadScope {
    Local,
    #[cfg(target_os = "linux")]
    Sync(ReviewSyncPins),
}

impl ThreadScope {
    fn accepts(&self, grant: &StoredReviewDelegation, revision: RevisionNumber) -> bool {
        grant.revision() == revision
            && grant.revoked_at().is_none()
            && match self {
                Self::Local => true,
                #[cfg(target_os = "linux")]
                Self::Sync(pins) => pins.matches(grant.intent()),
            }
    }
}

pub(crate) enum ReviewThreadReply {
    Files(review_files::Output),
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
        self.review_thread_in_scope(token, workspace, tables, request, ThreadScope::Local)
            .await
    }

    /// Read one forward window under the same Session and grant checks as the local
    /// thread. The caller must keep this participant's private read markers local.
    #[cfg(target_os = "linux")]
    pub(crate) async fn session_review_sync_page(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        tables: ReviewThreadTables,
        request: ReviewThreadRequest,
        pins: ReviewSyncPins,
    ) -> std::result::Result<Option<MessagePage>, Error> {
        if tables.messages.is_none() || !request.action.is_sync_page() {
            return Err(Error::Unavailable);
        }
        match self
            .review_thread_in_scope(token, workspace, tables, request, ThreadScope::Sync(pins))
            .await?
        {
            Some(ReviewThreadReply::Page { page, .. }) => Ok(Some(page)),
            None => Ok(None),
            Some(
                ReviewThreadReply::Files(_)
                | ReviewThreadReply::Conflict
                | ReviewThreadReply::Ready { .. },
            ) => Err(Error::Unavailable),
        }
    }

    async fn review_thread_in_scope(
        &self,
        token: &str,
        workspace: &SessionReviewDelegationIssueWorkspace,
        tables: ReviewThreadTables,
        request: ReviewThreadRequest,
        scope: ThreadScope,
    ) -> std::result::Result<Option<ReviewThreadReply>, Error> {
        let metadata = workspace.metadata();
        self.check_review_metadata_request(token, metadata)?;
        let ReviewThreadRequest {
            side,
            id,
            revision,
            action,
        } = request;
        let writing = match &action {
            ReviewThreadAction::Inspect | ReviewThreadAction::Page(_) => false,
            ReviewThreadAction::Files(operation) => operation.writing(),
            _ => true,
        };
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
            let Some(grant) = pending.record().filter(|r| scope.accepts(r, revision)) else {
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
            let mut window = (
                intent.validity().not_before(),
                intent.validity().expires_at(),
            );
            let mut files = None;
            let operation = match &action {
                ReviewThreadAction::Files(command) => {
                    if tables.messages.is_none() || !matches!(&item, Active { .. }) {
                        return Ok(None);
                    }
                    files = Some(
                        command
                            .execute(&mut tx, &mut context, store, grant, side, &mut window)
                            .await?,
                    );
                    context.select_target(&mut tx, store.namespace()).await?;
                    ThreadMessageAction::Read
                }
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
                _ if files.is_some() => Ok(None),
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
            if !context
                .finish_in_window(self, &mut tx, window.0, window.1)
                .await?
            {
                // Drop the transaction, including any provisional message or marker.
                return Ok(None);
            }
            if let Some(result) = files {
                use review_files::Outcome;
                let output = match result {
                    Outcome::Missing => return Ok(None),
                    Outcome::Conflict => return Ok(Some(ReviewThreadReply::Conflict)),
                    Outcome::Ready(value) => value,
                };
                tx.commit().await.map_err(|_| Error::Unavailable)?;
                return Ok(Some(ReviewThreadReply::Files(output)));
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

#[cfg(all(test, target_os = "linux"))]
mod sync_tests {
    use super::*;
    use crate::models::collaboration::{
        PrincipalRef, ReviewDelegationValidity, VersionedName, WorkspaceRef,
    };

    #[test]
    fn sync_only_permits_bounded_forward_reads() {
        use ReviewThreadAction::*;
        for after in [0, 1, MAX_THREAD_MESSAGES] {
            assert!(Page(MessageWindow::After(after)).is_sync_page());
        }
        for action in [
            Inspect,
            Page(MessageWindow::Latest),
            Page(MessageWindow::Before(2)),
            Page(MessageWindow::After(MAX_THREAD_MESSAGES + 1)),
            MarkSystemRead,
            MarkTextsRead { through: 1 },
            Send {
                message_id: Uuid::new_v4(),
                text: "hello".into(),
            },
        ] {
            assert!(!action.is_sync_page());
        }
    }

    #[test]
    fn sync_requires_the_exact_pair_and_workspace_task_revision() {
        let task = TaskRef {
            workspace: WorkspaceRef {
                authority_id: Uuid::new_v4().try_into().unwrap(),
                workspace_id: Uuid::new_v4().try_into().unwrap(),
            },
            task_id: Uuid::new_v4().try_into().unwrap(),
        };
        let person = || {
            ReviewParticipantRef::new(
                PrincipalRef {
                    authority_id: task.workspace.authority_id,
                    principal_id: Uuid::new_v4().try_into().unwrap(),
                },
                Uuid::new_v4().try_into().unwrap(),
            )
        };
        let (owner, reviewer) = (person(), person());
        let task_revision = 4.try_into().unwrap();
        let intent = TaskReviewDelegationIntent::new(
            task,
            task_revision,
            owner,
            reviewer,
            vec![],
            VersionedName {
                name: "test.review".parse().unwrap(),
                version: 1.try_into().unwrap(),
            },
            ReviewDelegationValidity::new(100, 200).unwrap(),
        )
        .unwrap();
        let pins = ReviewSyncPins {
            owner,
            reviewer,
            task,
            task_revision,
        };
        assert!(pins.matches(&intent));
        for actor in [owner, reviewer] {
            for changed in [
                ReviewParticipantRef::new(actor.principal(), person().account_id()),
                ReviewParticipantRef::new(person().principal(), actor.account_id()),
            ] {
                let mut wrong = pins;
                if actor == owner {
                    wrong.owner = changed;
                } else {
                    wrong.reviewer = changed;
                }
                assert!(!wrong.matches(&intent));
            }
        }
        let mut wrong = pins;
        std::mem::swap(&mut wrong.owner, &mut wrong.reviewer);
        assert!(!wrong.matches(&intent));
        wrong = pins;
        wrong.task.workspace.workspace_id = Uuid::new_v4().try_into().unwrap();
        assert!(!wrong.matches(&intent));
        wrong = pins;
        wrong.task.task_id = Uuid::new_v4().try_into().unwrap();
        assert!(!wrong.matches(&intent));
        wrong = pins;
        wrong.task_revision = 5.try_into().unwrap();
        assert!(!wrong.matches(&intent));
    }
}

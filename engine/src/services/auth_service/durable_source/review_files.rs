//! Bind a single selected library reference to an active review pair. File
//! publication and recipient grants have their own, additional permission checks.
use super::*;
use crate::{
    models::collaboration::*,
    services::{
        file_upload_chunk_journal::FileUploadChunkJournal,
        file_upload_publication::FileUploadPublicationStore,
        file_upload_staging::{FileUploadPublisher, JournaledFileUploadStaging},
        file_upload_store::FileUploadStore,
    },
};

pub(crate) struct FileWorkspace {
    pub table_oid: u32,
    pub hash_slots: Arc<tokio::sync::Semaphore>,
    pub publisher_id: FileGrantId,
    pub publishers: SessionFilePublisherGrantWorkspace,
    pub recipients: SessionFileRecipientGrantWorkspace,
    pub uploads: FileUploadStore,
    pub journal: FileUploadChunkJournal,
    pub publication: FileUploadPublicationStore,
    pub stage: JournaledFileUploadStaging,
    pub publisher: FileUploadPublisher,
    pub publishing: SessionFilePublishingWorkspace,
    pub downloads: SessionFileDownloadWorkspace,
    pub download_chunks: SessionFileChunkReadWorkspace,
}

use super::private_work::PrivateWorkContext;
use crate::services::review_delegation_store::{
    ReviewDelegationStore, ReviewDelegationStoreError as LedgerError, StoredReviewDelegation,
    StoredSnapshot,
};
use SessionReviewReadError as Error;
use SessionReviewSide::{Inbox, Outbox};

type Tx<'a> = Transaction<'a, Postgres>;
type Result<T> = std::result::Result<T, Error>;

/// Every file operation repeats the task, edition and counterpart visible in
/// the selected thread. The authenticated participant is never a client field.
#[derive(Clone, Copy)]
pub(crate) struct Selection {
    pub task_id: TaskId,
    pub task_revision: RevisionNumber,
    pub peer_id: PrincipalId,
}

pub(crate) enum Action {
    List,
    Send(ThreadSnapshot),
    Status,
    Reserve(Sha256Digest, Vec<Sha256Digest>),
    Stage(Sha256Digest),
    Publish(Sha256Digest),
    Allow(Sha256Digest),
    Revoke(Sha256Digest),
    Receive(Sha256Digest),
}

pub(crate) struct Operation {
    pub workspace: Arc<FileWorkspace>,
    pub selection: Selection,
    pub id: Option<Uuid>,
    pub action: Action,
}

pub(crate) enum Output {
    Cards(Vec<StoredSnapshot>),
    Original(Box<Original>),
}

#[derive(PartialEq, Eq, Clone, Copy, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum State {
    Snapshot,
    Reserved,
    Published,
    Available,
    Revoked,
}

/// Returned only inside the host. The wire layer projects a much narrower view.
pub(crate) struct Original {
    pub row: StoredSnapshot,
    pub owner: FileAccountRef,
    pub grant: FileGrantId,
    pub state: State,
    pub manifest: Option<FileTransferManifest>,
    pub expires_at: u64,
}

pub(super) enum Outcome {
    Missing,
    Conflict,
    Ready(Output),
}

type Checked = Result<Outcome>;

impl Operation {
    pub(super) fn writing(&self) -> bool {
        matches!(
            self.action,
            Action::Send(_) | Action::Reserve(..) | Action::Allow(_) | Action::Revoke(_)
        )
    }

    fn accepts(&self, intent: &TaskReviewDelegationIntent, side: SessionReviewSide) -> bool {
        let peer = match side {
            Inbox => intent.owner(),
            Outbox => intent.reviewer(),
        };
        self.selection.task_id == intent.task().task_id
            && self.selection.task_revision == intent.task_revision()
            && self.selection.peer_id == peer.principal().principal_id
            && match self.action {
                Action::List | Action::Status => true,
                Action::Receive(_) => side == Inbox,
                _ => side == Outbox,
            }
    }

    /// No filesystem I/O while the review locks are held. A successful result
    /// still requires the original Session, both accounts and the final clock
    /// sample in review_threads, then a confirmed commit before it may escape.
    pub(super) async fn execute(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        store: &ReviewDelegationStore,
        record: &StoredReviewDelegation,
        side: SessionReviewSide,
        window: &mut (u64, u64),
    ) -> Checked {
        let intent = record.intent();
        if !self.accepts(intent, side) {
            return Ok(Outcome::Missing);
        }
        let actor = ReviewParticipantRef::new(context.owner, context.account_id());
        let add = match (&self.action, self.id) {
            (Action::Send(doc), Some(id)) => Some((id, doc)),
            (Action::Send(_), None) => return Ok(Outcome::Missing),
            _ => None,
        };
        let rows = match store
            .thread_files(tx, self.workspace.table_oid, record, actor, add)
            .await
        {
            Ok(rows) => rows,
            Err(LedgerError::Conflict | LedgerError::QuotaExceeded) => {
                return Ok(Outcome::Conflict)
            }
            Err(_) => return Err(Error::Unavailable),
        };
        if matches!(self.action, Action::List | Action::Send(_)) {
            return Ok(Outcome::Ready(Output::Cards(rows)));
        }
        let Some(row) = rows.into_iter().find(|r| Some(r.id) == self.id) else {
            return Ok(Outcome::Missing);
        };
        let account = |p: ReviewParticipantRef| FileAccountRef::new(p.principal(), p.account_id());
        let owner = account(intent.owner());
        let recipient = account(intent.reviewer());
        // One server-generated upload belongs to one exact pair. Its private
        // UUID also indexes this channel's single recipient grant in a separate
        // store. No grant exists until an authorized Allow commits.
        let grant = row.upload.as_uuid().try_into().map_err(unavailable)?;
        let selection = Original {
            row,
            owner,
            grant,
            state: State::Snapshot,
            manifest: None,
            expires_at: window.1,
        };
        let files = &self.workspace;
        let publishers = &files.publishers.store;
        let permission = if matches!(
            self.action,
            Action::Reserve(..) | Action::Stage(_) | Action::Publish(_) | Action::Allow(_)
        ) {
            context.select_target(tx, publishers.namespace()).await?;
            let grant = publishers
                .get_in_transaction(tx, files.publisher_id, owner)
                .await
                .map_err(unavailable)?;
            if !publishers
                .permits_pending_in_transaction(tx, &grant)
                .await
                .map_err(unavailable)?
            {
                return Ok(Outcome::Missing);
            }
            let Some(validity) = grant.active_validity() else {
                return Ok(Outcome::Missing);
            };
            window.0 = window.0.max(validity.not_before());
            window.1 = window.1.min(validity.expires_at());
            Some(grant)
        } else {
            None
        };
        let result = self
            .resolve(tx, context, selection, recipient, intent, side)
            .await?;
        if let Some(grant) = permission {
            context.select_target(tx, publishers.namespace()).await?;
            publishers
                .verify_pending_in_transaction(tx, &grant)
                .await
                .map_err(unavailable)?;
        }
        Ok(result)
    }

    async fn resolve(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        mut selected: Original,
        recipient: FileAccountRef,
        intent: &TaskReviewDelegationIntent,
        side: SessionReviewSide,
    ) -> Checked {
        let publication = &self.workspace.publication;
        let owner = selected.owner;
        let upload = selected.row.upload;
        context.select_target(tx, publication.namespace()).await?;
        let pending = publication
            .get_in_transaction(tx, upload, owner.principal(), owner.account_id())
            .await
            .map_err(unavailable)?;
        let validity = FileGrantValidity::new(
            intent.validity().not_before(),
            intent.validity().expires_at(),
        )
        .map_err(unavailable)?;
        let result = if let Some(published) = pending.record() {
            let manifest = published.manifest();
            if published.owner() != owner.principal()
                || published.account_id() != owner.account_id()
                || manifest.workspace() != intent.task().workspace
                || !selected.row.matches(manifest)
            {
                return Err(Error::Unavailable);
            }
            match &self.action {
                Action::Status => (),
                Action::Receive(hash) | Action::Allow(hash) | Action::Revoke(hash)
                    if hash == manifest.sha256() =>
                {
                    ()
                }
                Action::Publish(_) | Action::Reserve(..) | Action::Stage(_) => {
                    return Ok(Outcome::Conflict)
                }
                _ => return Ok(Outcome::Missing),
            }
            let reference = FileVersionRef::from_manifest(manifest);
            selected.state = match self
                .grant(tx, context, &selected, recipient, reference, validity)
                .await?
            {
                Some(state) => state,
                None => return Ok(Outcome::Missing),
            };
            if matches!(self.action, Action::Receive(_)) && selected.state != State::Available {
                return Ok(Outcome::Missing);
            }
            if side == Outbox || selected.state == State::Available {
                selected.manifest = Some(manifest.clone());
            } else if selected.state == State::Published {
                selected.state = State::Snapshot;
            }
            Outcome::Ready(Output::Original(Box::new(selected)))
        } else if side == Outbox {
            self.unpublished(tx, context, selected, intent.task().workspace)
                .await?
        } else if matches!(self.action, Action::Status) {
            Outcome::Ready(Output::Original(Box::new(selected)))
        } else {
            Outcome::Missing
        };
        context.select_target(tx, publication.namespace()).await?;
        publication
            .verify_pending_in_transaction(tx, &pending)
            .await
            .map_err(unavailable)?;
        Ok(result)
    }

    async fn unpublished(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        mut selected: Original,
        scope: WorkspaceRef,
    ) -> Checked {
        use crate::services::file_upload_store::FileUploadStoreError as Upload;
        let store = &self.workspace.uploads;
        let owner = selected.owner;
        let row = &selected.row;
        context.select_target(tx, store.namespace()).await?;
        let pending = match &self.action {
            Action::Reserve(hash, parts) => {
                let Ok(manifest) = FileTransferManifest::new(
                    scope,
                    row.file,
                    row.version,
                    row.snapshot.name(),
                    row.snapshot.byte_length(),
                    parts.clone(),
                    hash.clone(),
                ) else {
                    return Ok(Outcome::Conflict);
                };
                if !row.matches(&manifest) {
                    return Ok(Outcome::Conflict);
                }
                match store
                    .reserve_in_transaction(
                        tx,
                        row.upload,
                        owner.principal(),
                        owner.account_id(),
                        &manifest,
                    )
                    .await
                {
                    Ok(pending) => pending,
                    Err(Upload::Conflict | Upload::QuotaExceeded) => return Ok(Outcome::Conflict),
                    Err(_) => return Err(Error::Unavailable),
                }
            }
            Action::Status | Action::Stage(_) | Action::Publish(_) => store
                .get_in_transaction(tx, row.upload, owner.principal(), owner.account_id())
                .await
                .map_err(unavailable)?,
            _ => return Ok(Outcome::Missing),
        };
        if self.writing() {
            flush(tx).await?
        }
        store
            .verify_pending_in_transaction(tx, &pending)
            .await
            .map_err(unavailable)?;
        if let Some(reservation) = pending.into_record() {
            let manifest = reservation.manifest();
            if reservation.owner() != owner.principal()
                || reservation.account_id() != owner.account_id()
                || manifest.workspace() != scope
                || !row.matches(manifest)
            {
                return Err(Error::Unavailable);
            }
            if let Action::Stage(hash) | Action::Publish(hash) = &self.action {
                if hash != manifest.sha256() {
                    return Ok(Outcome::Missing);
                }
            }
            selected.state = State::Reserved;
            selected.manifest = Some(manifest.clone());
        } else if !matches!(self.action, Action::Status) {
            return Ok(Outcome::Missing);
        }
        Ok(Outcome::Ready(Output::Original(Box::new(selected))))
    }

    async fn grant(
        &self,
        tx: &mut Tx<'_>,
        context: &mut PrivateWorkContext,
        selected: &Original,
        recipient: FileAccountRef,
        file: FileVersionRef,
        validity: FileGrantValidity,
    ) -> Result<Option<State>> {
        let store = &self.workspace.recipients.store;
        let owner = selected.owner;
        let id = selected.grant;
        context.select_target(tx, store.namespace()).await?;
        let grant = match &self.action {
            Action::Allow(_) | Action::Revoke(_) => {
                let mutation = if matches!(self.action, Action::Allow(_)) {
                    store
                        .issue_in_transaction(
                            tx,
                            id,
                            owner,
                            file.clone(),
                            owner,
                            recipient,
                            validity,
                        )
                        .await
                        .map_err(unavailable)?
                } else {
                    let revision = 1.try_into().map_err(unavailable)?;
                    let Some(pending) = store
                        .revoke_owned_in_transaction(tx, id, owner, revision)
                        .await
                        .map_err(unavailable)?
                    else {
                        return Ok(None);
                    };
                    pending
                };
                flush(tx).await?;
                store
                    .verify_mutation_in_transaction(tx, &mutation)
                    .await
                    .map_err(unavailable)?;
                mutation.into_record()
            }
            _ => {
                let pending = store
                    .get_in_transaction(tx, id, recipient)
                    .await
                    .map_err(unavailable)?;
                store
                    .verify_pending_in_transaction(tx, &pending)
                    .await
                    .map_err(unavailable)?;
                let Some(item) = pending.into_record() else {
                    return Ok(Some(State::Published));
                };
                item
            }
        };
        let bound = grant.grant();
        if grant.issuer() != owner
            || bound.publisher() != owner
            || bound.recipient() != recipient
            || bound.file() != &file
            || bound.id() != id
            || bound.validity() != validity
        {
            return Err(Error::Unavailable);
        }
        Ok(Some(match bound.state() {
            FileGrantState::Active => State::Available,
            FileGrantState::Revoked => State::Revoked,
        }))
    }
}

fn unavailable<T>(_: T) -> Error {
    Error::Unavailable
}
async fn flush(tx: &mut Tx<'_>) -> Result<()> {
    sqlx::query("SET CONSTRAINTS ALL IMMEDIATE")
        .execute(&mut **tx)
        .await
        .map_err(unavailable)?;
    Ok(())
}

pub(crate) enum StageError {
    Invalid,
    Busy,
    Unconfirmed,
}

impl FileWorkspace {
    pub(crate) async fn stage_bytes<D: AsRef<[u8]> + Send + 'static>(
        &self,
        selected: &Original,
        manifest: &FileTransferManifest,
        index: u32,
        data: D,
    ) -> std::result::Result<(), StageError> {
        use crate::services::file_transfer::verify_chunk;
        use StageError::*;
        // Reject bad input before the journal can enter its irreversible Unknown state.
        // The validation worker retains its slot even if the HTTP future is dropped.
        let permit = Arc::clone(&self.hash_slots)
            .try_acquire_owned()
            .map_err(|_| Busy)?;
        let copy = manifest.clone();
        let bytes = tokio::task::spawn_blocking(move || {
            let _permit = permit;
            verify_chunk(&copy, index, &mut data.as_ref())
                .map(|()| data)
                .map_err(|_| Invalid)
        })
        .await
        .map_err(|_| Unconfirmed)??;
        let owner = selected.owner;
        let mut attempt = self
            .stage
            .prepare(
                selected.row.upload,
                owner.principal(),
                owner.account_id(),
                index,
            )
            .await
            .map_err(|_| Unconfirmed)?;
        if attempt.manifest() != manifest || attempt.chunk_index() != index {
            return Err(Unconfirmed);
        }
        let receipt = self
            .stage
            .stage_chunk(&mut attempt, std::io::Cursor::new(bytes))
            .await
            .map_err(|_| Unconfirmed)?;
        if receipt.manifest() != manifest || receipt.chunk_index() != index {
            return Err(Unconfirmed);
        }
        Ok(())
    }
}

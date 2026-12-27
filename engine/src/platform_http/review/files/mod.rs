//! Manual file handoff in one retained two-person conversation. No attachment
//! body in chat, ambient URL, standalone chunk route or implicit delivery.
mod wire;
use super::{
    errors::{absent, conflict, unavailable},
    response::json,
    ReviewHttpState,
};
use crate::{
    models::collaboration::*,
    platform_http::{admission, errors::HttpError, file_chunk_read, security},
    services::{
        auth_service::durable_source::{
            review_files::{
                Action, FileWorkspace, Operation, Original, Output, Selection, StageError,
                State as FileState,
            },
            ReviewThreadAction, ReviewThreadReply, ReviewThreadRequest,
            SessionFileChunkReadRequest, SessionFileDownloadRequest, SessionReviewSide,
        },
        file_upload_chunk_journal::PersistentChunkState,
    },
};
use axum::{
    body::Bytes,
    extract::{Request, State},
    http::{HeaderValue, Method, StatusCode},
    response::{IntoResponse, Response},
};
use serde::Serialize;
use std::{sync::Arc, time::Duration};
use uuid::Uuid;
use wire::{Command, Step, Thread};

type Result<T> = std::result::Result<T, HttpError>;
fn invalid() -> HttpError {
    HttpError::invalid_request()
}

pub(super) async fn dispatch(
    State(state): State<Arc<ReviewHttpState>>,
    request: Request,
) -> Result<Response> {
    if request.method() != Method::POST {
        return Err(HttpError::method_not_allowed("POST"));
    }
    let files = state.files.as_ref().ok_or_else(absent)?;
    let token = security::credentials(request.headers(), request.method(), &state.origin)?;
    let permit = admission::acquire(&state.admission)?;
    let session = Session {
        state: &state,
        files,
        token: &token,
    };
    let result = async {
        let (command, bytes) = receive(request).await?;
        session.handle(command, bytes).await
    }
    .await;
    Ok(match result {
        Err(error) => admission::response(error.into_response(), permit),
        Ok(Reply::Json(response)) => admission::response(response, permit),
        Ok(Reply::Binary(delivery)) => delivery.response(permit),
    })
}

async fn receive(request: Request) -> Result<(Command, Option<Bytes>)> {
    let headers = request.headers();
    if request.uri().query().is_some()
        || headers.keys().any(|key| {
            key.as_str().starts_with("if-")
                || matches!(
                    key.as_str(),
                    "range" | "content-range" | "content-encoding" | "trailer"
                )
        })
    {
        return Err(invalid());
    }
    let path = request
        .uri()
        .path()
        .strip_prefix("/platform/v1/reviews/files/")
        .ok_or_else(absent)?;
    const SELECTOR: &str = "x-cyanrex-transfer";
    if path == "upload" {
        if security::single(headers, "content-type").map(HeaderValue::as_bytes)
            != Some(b"application/octet-stream")
        {
            return Err(invalid());
        }
        let meta = security::single(headers, SELECTOR)
            .filter(|v| v.len() <= 1024)
            .ok_or_else(invalid)?;
        let command = wire::decode(path, meta.as_bytes())?;
        let data = tokio::time::timeout(
            Duration::from_secs(20),
            security::collect_body(request.into_body(), FILE_TRANSFER_CHUNK_BYTES as usize),
        )
        .await
        .map_err(|_| HttpError::new(StatusCode::REQUEST_TIMEOUT, "request_timeout"))??;
        if data.is_empty() {
            return Err(invalid());
        }
        return Ok((command, Some(data)));
    }
    if headers.contains_key(SELECTOR) {
        return Err(invalid());
    }
    let budget = match path {
        "reserve" => 1152 * 1024,
        "send" => MAX_THREAD_SNAPSHOT_BYTES * 2 + 1024,
        "list" | "status" | "progress" | "manifest" | "chunk" | "publish" | "allow" | "revoke" => {
            2048
        }
        _ => return Err(absent()),
    };
    let route = path.to_owned();
    let bytes = security::bounded_request_bytes(request, false, budget).await?;
    Ok((wire::decode(&route, &bytes)?, None))
}

enum Reply {
    Json(Response),
    Binary(Box<file_chunk_read::PendingDelivery>),
}
struct Session<'a> {
    state: &'a ReviewHttpState,
    files: &'a Arc<FileWorkspace>,
    token: &'a str,
}
#[derive(Serialize)]
struct Card {
    snapshot_id: Uuid,
    snapshot: String,
}
#[derive(Serialize)]
struct Cards {
    thread: Thread,
    cards: Vec<Card>,
}
#[derive(Serialize)]
struct Summary<'a> {
    thread: Thread,
    snapshot_id: Uuid,
    state: FileState,
    expires_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    sha256: Option<&'a Sha256Digest>,
}
#[derive(Serialize)]
struct Manifest<'a> {
    thread: Thread,
    snapshot_id: Uuid,
    file_id: Uuid,
    version_id: Uuid,
    expires_at: u64,
    sha256: &'a Sha256Digest,
    chunk_sha256: &'a [Sha256Digest],
}
#[derive(Serialize)]
struct Progress<'a> {
    thread: Thread,
    snapshot_id: Uuid,
    sha256: &'a Sha256Digest,
    index: u32,
    progress: &'static str,
}

fn ok(body: impl Serialize) -> Result<Reply> {
    json(StatusCode::OK, body).map(Reply::Json)
}
fn summary(thread: Thread, selected: &Original) -> Result<Reply> {
    ok(Summary {
        thread,
        snapshot_id: selected.row.id,
        state: selected.state,
        expires_at: selected.expires_at,
        sha256: selected.manifest.as_ref().map(|m| m.sha256()),
    })
}

impl Session<'_> {
    async fn check(&self, thread: Thread, id: Option<Uuid>, action: Action) -> Result<Output> {
        let tables = self.state.threads.ok_or_else(absent)?;
        let command = thread.operation(self.files, id, action);
        let result = self
            .state
            .source
            .session_review_thread(self.token, &self.state.workspace, tables, command)
            .await?;
        match result {
            Some(ReviewThreadReply::Files(output)) => Ok(output),
            Some(ReviewThreadReply::Conflict) => Err(conflict()),
            None => Err(absent()),
            _ => Err(unavailable()),
        }
    }

    // Re-check the active invitation and both incarnations after the filesystem
    // gap. Never substitute a different snapshot, account, digest or file grant.
    async fn recheck(
        &self,
        thread: Thread,
        old: &Original,
        expected: FileState,
    ) -> Result<Box<Original>> {
        let Output::Original(current) =
            self.check(thread, Some(old.row.id), Action::Status).await?
        else {
            return Err(unavailable());
        };
        if current.state != expected
            || current.row != old.row
            || current.owner != old.owner
            || current.manifest != old.manifest
            || current.expires_at != old.expires_at
        {
            return Err(absent());
        }
        Ok(current)
    }

    async fn handle(&self, command: Command, data: Option<Bytes>) -> Result<Reply> {
        let Command {
            thread,
            id,
            action,
            step,
        } = command;
        let selected = match self.check(thread, id, action).await? {
            Output::Cards(rows) => {
                let cards = rows
                    .into_iter()
                    .map(|item| {
                        Ok(Card {
                            snapshot_id: item.id,
                            snapshot: serde_json::to_string(&item.snapshot)
                                .map_err(|_| unavailable())?,
                        })
                    })
                    .collect::<Result<Vec<_>>>()?;
                return ok(Cards { thread, cards });
            }
            Output::Original(selected) => selected,
        };
        if matches!(step, Step::Reply) {
            return summary(thread, &selected);
        }
        let manifest = selected.manifest.as_ref().ok_or_else(absent)?;
        let upload = selected.row.upload;
        let owner = selected.owner;
        match step {
            Step::Reply => Err(unavailable()),
            Step::Upload(index) | Step::Progress(index) => {
                let chunk = manifest.chunk(index).map_err(|_| invalid())?;
                let previous = self
                    .files
                    .journal
                    .get(upload, owner.principal(), owner.account_id(), index)
                    .await
                    .map_err(|_| unavailable())?;
                let progress = if let Some(prior) = previous {
                    if prior.byte_length() != chunk.byte_length || prior.sha256() != &chunk.sha256 {
                        return Err(unavailable());
                    }
                    if data.is_some() {
                        return Err(conflict());
                    }
                    match prior.state() {
                        PersistentChunkState::Unknown => "unknown",
                        PersistentChunkState::Confirmed => "confirmed",
                    }
                } else if let Some(bytes) = data {
                    if bytes.len() as u64 != chunk.byte_length {
                        return Err(invalid());
                    }
                    self.files
                        .stage_bytes(&selected, manifest, index, bytes)
                        .await
                        .map_err(|e| match e {
                            StageError::Invalid => invalid(),
                            StageError::Busy => HttpError::new(
                                StatusCode::SERVICE_UNAVAILABLE,
                                "capacity_exhausted",
                            ),
                            StageError::Unconfirmed => unavailable(),
                        })?;
                    "confirmed"
                } else {
                    "missing"
                };
                self.recheck(thread, &selected, FileState::Reserved).await?;
                ok(Progress {
                    thread,
                    snapshot_id: selected.row.id,
                    sha256: manifest.sha256(),
                    index,
                    progress,
                })
            }
            Step::Publish => {
                let mut attempt = self
                    .files
                    .publisher
                    .prepare(upload, owner.principal(), owner.account_id())
                    .await
                    .map_err(|_| unavailable())?;
                if attempt.manifest() != manifest {
                    return Err(unavailable());
                }
                let receipt = self
                    .state
                    .source
                    .publish_session_file_upload(
                        self.token,
                        &self.files.publishing,
                        self.files.publisher_id,
                        &mut attempt,
                    )
                    .await
                    .map_err(|_| unavailable())?;
                if receipt.manifest() != manifest || receipt.upload_id() != upload {
                    return Err(unavailable());
                }
                let current = self
                    .recheck(thread, &selected, FileState::Published)
                    .await?;
                summary(thread, &current)
            }
            Step::Manifest | Step::Chunk(_) => {
                let download = SessionFileDownloadRequest {
                    grant_id: selected.grant,
                    upload_id: upload,
                    expected_file: FileVersionRef::from_manifest(manifest),
                };
                if let Step::Chunk(index) = step {
                    let spec = manifest.chunk(index).map_err(|_| invalid())?;
                    let request = SessionFileChunkReadRequest {
                        download,
                        chunk_index: index,
                    };
                    let committed = self
                        .state
                        .source
                        .read_session_file_chunk(self.token, &self.files.download_chunks, &request)
                        .await;
                    let delivery =
                        file_chunk_read::PendingDelivery::checked(committed, &request, &spec)?;
                    self.recheck(thread, &selected, FileState::Available)
                        .await?;
                    Ok(Reply::Binary(Box::new(delivery)))
                } else {
                    let current = self
                        .state
                        .source
                        .get_session_file_download_manifest(
                            self.token,
                            &self.files.downloads,
                            &download,
                        )
                        .await?;
                    if &current != manifest {
                        return Err(unavailable());
                    }
                    self.recheck(thread, &selected, FileState::Available)
                        .await?;
                    ok(Manifest {
                        thread,
                        snapshot_id: selected.row.id,
                        file_id: manifest.file_id().as_uuid(),
                        version_id: manifest.version_id().as_uuid(),
                        expires_at: selected.expires_at,
                        sha256: manifest.sha256(),
                        chunk_sha256: manifest.chunk_sha256(),
                    })
                }
            }
        }
    }
}

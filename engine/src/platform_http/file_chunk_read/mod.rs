//! Standalone unmounted current-recipient binary transport, never a durable delivery receipt.
mod body;
mod contract;
mod errors;
mod handlers;

use super::{config, security, TaskContentHttpConfigError};
use crate::services::auth_service::durable_source::{
    DurableAuthSource, SessionFileChunkReadWorkspace,
};
use axum::{middleware, routing::any, Router};
use std::sync::Arc;
use tokio::sync::Semaphore;

/// Trusted host composition only. Clients cannot supply scopes, storage roots or owners.
#[derive(Clone)]
pub struct FileChunkReadHttpState {
    source: DurableAuthSource,
    workspace: SessionFileChunkReadWorkspace,
    origin: String,
    admission: Arc<Semaphore>,
}

impl FileChunkReadHttpState {
    pub fn new(
        source: DurableAuthSource,
        workspace: SessionFileChunkReadWorkspace,
        origin: &str,
    ) -> Result<Self, TaskContentHttpConfigError> {
        Self::with_capacity(source, workspace, origin, 4)
    }

    /// Clones share HTTP admission; independent states and source workspaces remain additive.
    pub fn with_capacity(
        source: DurableAuthSource,
        workspace: SessionFileChunkReadWorkspace,
        origin: &str,
        capacity: usize,
    ) -> Result<Self, TaskContentHttpConfigError> {
        config::validate(origin, &[capacity])?;
        Ok(Self {
            source,
            workspace,
            origin: origin.to_owned(),
            admission: Arc::new(Semaphore::new(capacity)),
        })
    }
}

/// Explicit router construction only; no application merge, listener or Session issuance.
pub fn build_file_chunk_read_router(state: FileChunkReadHttpState) -> Router {
    routes()
        .fallback(handlers::dispatch)
        .layer(middleware::from_fn(security::response_headers))
        .with_state(state)
}

/// Only the private exact route; callers cannot inject a router or replace its authoritative state.
pub(super) fn routes() -> Router<FileChunkReadHttpState> {
    Router::new().route("/platform/v1/file-chunks", any(handlers::dispatch))
}

/// Hold a verified chunk while a second, more restrictive conversation guard
/// finishes. Time spent waiting counts against the original first-frame budget.
pub(super) struct PendingDelivery {
    chunk: crate::services::auth_service::durable_source::SessionFileChunkRead,
    deadline: std::time::Instant,
}

impl PendingDelivery {
    pub(super) fn checked(
        result: std::result::Result<
            crate::services::auth_service::durable_source::SessionFileChunkRead,
            crate::services::auth_service::durable_source::SessionFileChunkReadError,
        >,
        request: &crate::services::auth_service::durable_source::SessionFileChunkReadRequest,
        expected: &crate::models::collaboration::FileChunkSpec,
    ) -> std::result::Result<Self, super::errors::HttpError> {
        let deadline = body::first_frame_deadline();
        let chunk = result.map_err(errors::source)?;
        if chunk.file() != &request.download.expected_file
            || chunk.chunk_index() != request.chunk_index
            || chunk.chunk_index() != expected.index
            || chunk.chunk_sha256() != &expected.sha256
            || chunk.bytes().len() as u64 != expected.byte_length
        {
            return Err(super::errors::HttpError::dispatched(
                axum::http::StatusCode::SERVICE_UNAVAILABLE,
                "service_unavailable",
            ));
        }
        Ok(Self { chunk, deadline })
    }

    pub(super) fn response(
        self,
        permit: tokio::sync::OwnedSemaphorePermit,
    ) -> axum::response::Response {
        use axum::response::{IntoResponse, Response};
        let headers = match contract::response_headers(&self.chunk) {
            Ok(headers) => headers,
            Err(error) => return super::admission::response(error.into_response(), permit),
        };
        let mut response = Response::new(body::response(self.chunk, permit, self.deadline));
        *response.headers_mut() = headers;
        response
    }
}

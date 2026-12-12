//! Explicit same-origin adapter for one ordered pair. No listener, discovery, installation,
//! identity directory or automatic mounting on the platform host or teaching application.
use super::{config, errors::HttpError, security, TaskContentHttpConfigError};
use crate::{
    models::collaboration::ReviewParticipantRef,
    platform_host::{
        PlatformReviewBinding, PlatformReviewPreflightConnector, PlatformStorageConnectionError,
        PlatformStorageConnector,
    },
    services::auth_service::durable_source::{
        DurableAuthSource, SessionReviewDelegationIssueWorkspace,
    },
};
use axum::{http::StatusCode, middleware, routing::any, Router};
use std::sync::Arc;
use tokio::sync::Semaphore;

mod errors;
mod handlers;
mod preflight;
mod response;
mod ui;
mod wire;

pub use preflight::build_platform_review_preflight_router;

#[cfg(test)]
mod page_tests;
#[cfg(test)]
mod tests;

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum ReviewHttpConfigError {
    #[error(transparent)]
    Platform(#[from] TaskContentHttpConfigError),
    #[error("review HTTP requires two distinct participants in the configured authority")]
    InvalidParticipants,
}

#[derive(Clone)]
pub struct ReviewHttpState {
    source: DurableAuthSource,
    workspace: SessionReviewDelegationIssueWorkspace,
    owner: ReviewParticipantRef,
    reviewer: ReviewParticipantRef,
    origin: String,
    admission: Arc<Semaphore>,
}

impl ReviewHttpState {
    pub fn new(
        source: DurableAuthSource,
        workspace: SessionReviewDelegationIssueWorkspace,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
        origin: &str,
    ) -> Result<Self, ReviewHttpConfigError> {
        Self::with_capacity(source, workspace, owner, reviewer, origin, 4)
    }

    /// The caller supplies trusted participants, never request data. Construction does
    /// no IO and authenticates nobody. The original Source checks each operation.
    pub fn with_capacity(
        source: DurableAuthSource,
        workspace: SessionReviewDelegationIssueWorkspace,
        owner: ReviewParticipantRef,
        reviewer: ReviewParticipantRef,
        origin: &str,
        max_in_flight: usize,
    ) -> Result<Self, ReviewHttpConfigError> {
        config::validate(origin, &[max_in_flight])?;
        let workspace = workspace
            .for_participants(&source, owner, reviewer)
            .ok_or(ReviewHttpConfigError::InvalidParticipants)?;
        Ok(Self {
            source,
            workspace,
            owner,
            reviewer,
            origin: origin.to_owned(),
            admission: Arc::new(Semaphore::new(max_in_flight)),
        })
    }
}

pub fn build_review_router(state: ReviewHttpState) -> Router {
    commands(state).layer(middleware::from_fn(security::response_headers))
}

/// Explicit same-origin composition for one previously provisioned pair. No new connection,
/// installation or listener. The read-only preflight and the independent Session commands
/// share admission slots, never an authorization decision or database credentials.
pub fn build_platform_review_router(
    storage: PlatformStorageConnector,
    binding: PlatformReviewBinding,
    mut state: ReviewHttpState,
) -> Result<Router, PlatformStorageConnectionError> {
    let connector = PlatformReviewPreflightConnector::new(storage, binding)?;
    if connector.origin() != state.origin
        || connector.owner() != state.owner
        || connector.reviewer() != state.reviewer
    {
        return Err(PlatformStorageConnectionError::InvalidConfig);
    }
    connector.bind_commands(&mut state.workspace)?;
    let page = ui::routes(&state.origin);
    let checks = preflight::routes(connector, Arc::clone(&state.admission));
    Ok(commands(state)
        .merge(checks)
        .merge(page)
        .layer(middleware::from_fn(security::response_headers)))
}

fn commands(state: ReviewHttpState) -> Router {
    Router::new()
        .route("/platform/v1/reviews/{action}", any(handlers::dispatch))
        .fallback(|| async { HttpError::new(StatusCode::NOT_FOUND, "not_found") })
        .with_state(Arc::new(state))
}

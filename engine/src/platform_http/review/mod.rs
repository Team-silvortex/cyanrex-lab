//! Explicit same-origin adapter for independently bound review pairs. No listener, discovery, installation,
//! identity directory or automatic mounting on the platform host or teaching application.
use super::{config, errors::HttpError, security, TaskContentHttpConfigError};
use crate::{
    models::collaboration::ReviewParticipantRef,
    platform_host::{
        PlatformReviewBinding, PlatformReviewPreflightConnector, PlatformReviewRoster,
        PlatformStorageConnectionError, PlatformStorageConnector,
    },
    services::{
        auth_service::durable_source::{
            DurableAuthSource, ReviewThreadTables, SessionReviewDelegationIssueWorkspace,
        },
        review_delegation_store::ThreadMessageTables,
    },
};
use axum::{http::StatusCode, middleware, routing::any, Router};
use std::sync::Arc;
use tokio::sync::Semaphore;

mod errors;
mod handlers;
mod preflight;
mod response;
#[cfg(target_os = "linux")]
pub mod sync;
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
    #[error("review HTTP requires distinct participants in the configured authority")]
    InvalidParticipants,
    #[error("review threads require one original table identifier")]
    InvalidThreadTable,
    #[error("text messages require active threads and two distinct original table identifiers")]
    InvalidMessageTables,
}

#[derive(Clone)]
pub struct ReviewHttpState {
    source: DurableAuthSource,
    workspace: SessionReviewDelegationIssueWorkspace,
    roster: PlatformReviewRoster,
    origin: String,
    admission: Arc<Semaphore>,
    threads: Option<ReviewThreadTables>,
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
        let roster = PlatformReviewRoster::pair(owner, reviewer)
            .map_err(|_| ReviewHttpConfigError::InvalidParticipants)?;
        Self::with_reviewers(source, workspace, roster, origin, max_in_flight)
    }

    /// Provision named pairs for use with build_platform_review_router only.
    pub fn with_reviewers(
        source: DurableAuthSource,
        workspace: SessionReviewDelegationIssueWorkspace,
        roster: PlatformReviewRoster,
        origin: &str,
        max_in_flight: usize,
    ) -> Result<Self, ReviewHttpConfigError> {
        config::validate(origin, &[max_in_flight])?;
        let workspace = if roster.is_listed() {
            workspace.for_reviewers(&source, roster.owner(), roster.reviewers())
        } else {
            workspace.for_participants(&source, roster.owner(), roster.reviewers()[0])
        }
        .ok_or(ReviewHttpConfigError::InvalidParticipants)?;
        Ok(Self {
            source,
            workspace,
            roster,
            origin: origin.to_owned(),
            admission: Arc::new(Semaphore::new(max_in_flight)),
            threads: None,
        })
    }

    /// Opt in on the combined router only. Supply the original OID of the separately
    /// provisioned read-marker table in this ledger. Never discover or adopt it on use.
    pub fn with_activity_threads(mut self, table_oid: u32) -> Result<Self, ReviewHttpConfigError> {
        if table_oid == 0 || self.threads.is_some() {
            return Err(ReviewHttpConfigError::InvalidThreadTable);
        }
        self.threads = Some(ReviewThreadTables {
            reads: table_oid,
            messages: None,
        });
        Ok(self)
    }

    /// Permit personal text replies only on an explicitly enabled thread host.
    /// Both table identities come from the schema owner at provisioning time.
    pub fn with_thread_messages(
        mut self,
        messages: u32,
        receipts: u32,
    ) -> Result<Self, ReviewHttpConfigError> {
        let tables = self
            .threads
            .as_mut()
            .ok_or(ReviewHttpConfigError::InvalidMessageTables)?;
        if tables.messages.is_some()
            || messages == receipts
            || [messages, receipts]
                .iter()
                .any(|&oid| oid == 0 || oid == tables.reads)
        {
            return Err(ReviewHttpConfigError::InvalidMessageTables);
        }
        tables.messages = Some(ThreadMessageTables { messages, receipts });
        Ok(self)
    }
}

pub fn build_review_router(state: ReviewHttpState) -> Router {
    // A named roster requires the independent host binding and its physical pins.
    if state.roster.is_listed() {
        return Router::new()
            .fallback(|| async { HttpError::new(StatusCode::NOT_FOUND, "not_found") })
            .layer(middleware::from_fn(security::response_headers));
    }
    commands()
        .with_state(Arc::new(state))
        .layer(middleware::from_fn(security::response_headers))
}

fn retain_binding(
    storage: PlatformStorageConnector,
    binding: PlatformReviewBinding,
    state: &mut ReviewHttpState,
) -> Result<PlatformReviewPreflightConnector, PlatformStorageConnectionError> {
    let connector = PlatformReviewPreflightConnector::new(storage, binding)?;
    if connector.origin() != state.origin || connector.roster() != &state.roster {
        return Err(PlatformStorageConnectionError::InvalidConfig);
    }
    connector.bind_commands(&mut state.workspace)?;
    Ok(connector)
}

/// Explicit same-origin composition for previously provisioned pairs. No new connection,
/// installation or listener. The read-only preflight and the independent Session commands
/// share admission slots, never an authorization decision or database credentials.
pub fn build_platform_review_router(
    storage: PlatformStorageConnector,
    binding: PlatformReviewBinding,
    mut state: ReviewHttpState,
) -> Result<Router, PlatformStorageConnectionError> {
    let connector = retain_binding(storage, binding, &mut state)?;
    let messages = state
        .threads
        .is_some_and(|tables| tables.messages.is_some());
    let page = ui::routes(
        &state.origin,
        state.roster.is_listed(),
        state.threads.is_some(),
        messages,
    );
    let mut app = commands();
    if state.threads.is_some() {
        app = app
            .route("/platform/v1/reviews/thread", any(handlers::thread))
            .route("/platform/v1/reviews/mark-read", any(handlers::thread));
    }
    if messages {
        app = app
            .route(
                "/platform/v1/reviews/conversations",
                any(handlers::activity),
            )
            .route("/platform/v1/reviews/message-page", any(handlers::thread))
            .route("/platform/v1/reviews/send-message", any(handlers::thread))
            .route(
                "/platform/v1/reviews/mark-messages-read",
                any(handlers::thread),
            );
    }
    if state.roster.is_listed() {
        app = app.route("/platform/v1/reviews/reviewers", any(handlers::reviewers));
    }
    let checks = preflight::routes(connector, Arc::clone(&state.admission));
    // Only the retained, fully bound pair can enumerate incoming or outgoing shares. The independent
    // command router continues to require an explicit selector for each existing grant.
    Ok(app
        .route("/platform/v1/reviews/inbox", any(handlers::inbox))
        .route("/platform/v1/reviews/outbox", any(handlers::outbox))
        .route("/platform/v1/reviews/activity", any(handlers::activity))
        .with_state(Arc::new(state))
        .merge(checks)
        .merge(page)
        .layer(middleware::from_fn(security::response_headers)))
}

fn commands() -> Router<Arc<ReviewHttpState>> {
    Router::new()
        .route("/platform/v1/reviews/{action}", any(handlers::dispatch))
        .fallback(|| async { HttpError::new(StatusCode::NOT_FOUND, "not_found") })
}

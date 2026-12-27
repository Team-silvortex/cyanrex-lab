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
mod files;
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
    files: Option<Arc<crate::services::auth_service::durable_source::review_files::FileWorkspace>>,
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
            files: None,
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
        .fallback(not_found)
        .with_state(Arc::new(state))
        .layer(middleware::from_fn(security::response_headers))
}

fn retain_binding(
    storage: impl Into<Arc<PlatformStorageConnector>>,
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
    Ok(review_routes(connector, state, false)
        .fallback(not_found)
        .layer(middleware::from_fn(security::response_headers)))
}

/// Native composition. No privileged initialization or dynamic roster selection is available.
pub async fn build_hosted_collaboration_router(
    storage: PlatformStorageConnector,
    plan: crate::platform_host::PlatformReviewCommandPlan,
) -> Result<Router, PlatformStorageConnectionError> {
    let commands = plan.open(&storage).await?;
    let [reads, messages, receipts] = commands.threads;
    let mut state = ReviewHttpState::with_reviewers(
        commands.source,
        commands.workspace,
        commands.roster,
        storage.origin(),
        4,
    )
    .and_then(|s| s.with_activity_threads(reads))
    .and_then(|s| s.with_thread_messages(messages, receipts))
    .map_err(|_| PlatformStorageConnectionError::InvalidConfig)?;
    state.files = commands.files;
    build_platform_collaboration_router(storage, commands.binding, state)
}

/// One explicit workspace for private delivery and named, independently authorized review.
/// The private lanes and read-only preflight share the original storage, never command rights.
/// The caller must separately provision the ledger, commands and all three discussion tables.
pub fn build_platform_collaboration_router(
    storage: PlatformStorageConnector,
    binding: PlatformReviewBinding,
    mut state: ReviewHttpState,
) -> Result<Router, PlatformStorageConnectionError> {
    use super::{build_platform_workspace_router, PlatformWorkspaceHttpState};
    if !state.roster.is_listed() || state.threads.and_then(|t| t.messages).is_none() {
        return Err(PlatformStorageConnectionError::InvalidConfig);
    }
    let storage = Arc::new(storage);
    let connector = retain_binding(Arc::clone(&storage), binding, &mut state)?;
    let workspace = PlatformWorkspaceHttpState::with_shared_publication(storage, [4; 8])
        .map_err(|_| PlatformStorageConnectionError::InvalidConfig)?;
    Ok(build_platform_workspace_router(workspace).merge(
        review_routes(connector, state, true)
            .layer(middleware::from_fn(security::response_headers)),
    ))
}

fn review_routes(
    connector: PlatformReviewPreflightConnector,
    state: ReviewHttpState,
    collaboration: bool,
) -> Router {
    let messages = state
        .threads
        .is_some_and(|tables| tables.messages.is_some());
    let page = ui::workspace_routes(
        &state.origin,
        ui::PageFeatures {
            listed: state.roster.is_listed(),
            threads: state.threads.is_some(),
            messages,
            collaboration,
            files: state.files.is_some(),
        },
    );
    let mut app = commands();
    if collaboration && state.files.is_some() {
        app = app.route("/platform/v1/reviews/files/{action}", any(files::dispatch));
    }
    if collaboration {
        app = app.route(
            "/platform/v1/reviews/audience",
            any(handlers::audience).layer(axum::Extension(connector.policy().clone())),
        );
    }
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
    app.route("/platform/v1/reviews/inbox", any(handlers::inbox))
        .route("/platform/v1/reviews/outbox", any(handlers::outbox))
        .route("/platform/v1/reviews/activity", any(handlers::activity))
        .with_state(Arc::new(state))
        .merge(checks)
        .merge(page)
}

fn commands() -> Router<Arc<ReviewHttpState>> {
    Router::new().route("/platform/v1/reviews/{action}", any(handlers::dispatch))
}

async fn not_found() -> HttpError {
    HttpError::new(StatusCode::NOT_FOUND, "not_found")
}

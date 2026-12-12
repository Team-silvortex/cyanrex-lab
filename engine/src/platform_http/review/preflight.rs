//! Standalone eligibility check on the retained platform storage. No issuance commands.
use super::{handlers, response, wire};
use crate::{
    platform_host::{
        PlatformReviewBinding, PlatformReviewPreflightConnector, PlatformStorageConnectionError,
        PlatformStorageConnector,
    },
    platform_http::{errors::HttpError, security},
    services::auth_service::durable_source::SessionReviewDelegationIssueError,
};
use axum::{
    extract::{Request, State},
    http::StatusCode,
    middleware,
    response::Response,
    routing::any,
    Router,
};
use std::sync::Arc;
use tokio::sync::Semaphore;

struct Preflight {
    connector: PlatformReviewPreflightConnector,
    admission: Arc<Semaphore>,
}

/// Trusted setup supplies the storage, ledger and ordered participants. A successful
/// check only describes the selected revision at check time and never grants access.
pub fn build_platform_review_preflight_router(
    storage: PlatformStorageConnector,
    binding: PlatformReviewBinding,
) -> Result<Router, PlatformStorageConnectionError> {
    let state = Preflight {
        connector: PlatformReviewPreflightConnector::new(storage, binding)?,
        admission: Arc::new(Semaphore::new(4)),
    };
    Ok(Router::new()
        .route("/platform/v1/reviews/preflight", any(check))
        .fallback(|| async { HttpError::new(StatusCode::NOT_FOUND, "not_found") })
        .layer(middleware::from_fn(security::response_headers))
        .with_state(Arc::new(state)))
}

async fn check(
    State(state): State<Arc<Preflight>>,
    request: Request,
) -> Result<Response, HttpError> {
    if request.uri().query().is_some() {
        return Err(HttpError::invalid_request());
    }
    let connector = &state.connector;
    handlers::admitted(
        request,
        connector.origin(),
        &state.admission,
        |token, bytes| async move {
            let intent = wire::preflight(
                &bytes,
                connector.scope(),
                connector.owner(),
                connector.reviewer(),
            )?;
            connector
                .preflight(&token, &intent)
                .await
                .map_err(SessionReviewDelegationIssueError::Check)?;
            response::eligible(&intent)
        },
    )
    .await
}

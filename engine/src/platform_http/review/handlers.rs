use super::{
    errors::absent,
    response,
    wire::{self, Mode},
    ReviewHttpState,
};
use crate::{
    models::collaboration::MAX_REVIEW_DELEGATION_JSON_BYTES,
    platform_http::{admission, errors::HttpError, security},
    services::auth_service::durable_source::SessionReviewSide,
};
use axum::{
    body::Bytes,
    extract::{Request, State},
    http::{Method, StatusCode as S},
    response::{IntoResponse, Response},
};
use std::{future::Future, sync::Arc};
use tokio::sync::Semaphore;

#[derive(Clone, Copy)]
enum Action {
    Share,
    Invite,
    Open,
    Submit,
    Opinion,
    Accept,
    Acceptance,
    Revoke,
}

fn endpoint(request: &Request) -> Result<Action, HttpError> {
    if request.uri().query().is_some() {
        return Err(HttpError::invalid_request());
    }
    // Match the original path. No normalized, decoded or path-carried identifiers.
    let action = match request.uri().path() {
        "/platform/v1/reviews/share" => Action::Share,
        "/platform/v1/reviews/invite" => Action::Invite,
        "/platform/v1/reviews/open" => Action::Open,
        "/platform/v1/reviews/submit" => Action::Submit,
        "/platform/v1/reviews/opinion" => Action::Opinion,
        "/platform/v1/reviews/accept" => Action::Accept,
        "/platform/v1/reviews/acceptance" => Action::Acceptance,
        "/platform/v1/reviews/revoke" => Action::Revoke,
        _ => return Err(HttpError::new(S::NOT_FOUND, "not_found")),
    };
    Ok(action)
}

pub(super) async fn dispatch(
    State(state): State<Arc<ReviewHttpState>>,
    request: Request,
) -> Result<Response, HttpError> {
    let action = endpoint(&request)?;
    let state = state.as_ref();
    admitted(
        request,
        &state.origin,
        &state.admission,
        |token, bytes| async move { handle(state, &token, action, &bytes).await },
    )
    .await
}

pub(super) async fn reviewers(
    State(state): State<Arc<ReviewHttpState>>,
    request: Request,
) -> Result<Response, HttpError> {
    if request.uri().query().is_some() {
        return Err(HttpError::invalid_request());
    }
    let state = state.as_ref();
    admitted(
        request,
        &state.origin,
        &state.admission,
        |token, bytes| async move {
            wire::reviewers(&bytes)?;
            let active = state
                .source
                .session_reviewers(&token, &state.workspace)
                .await?
                .ok_or_else(absent)?;
            response::reviewers(&state.roster, &active)
        },
    )
    .await
}

pub(super) async fn inbox(
    State(state): State<Arc<ReviewHttpState>>,
    request: Request,
) -> Result<Response, HttpError> {
    page(&state, request, SessionReviewSide::Inbox).await
}

pub(super) async fn outbox(
    State(state): State<Arc<ReviewHttpState>>,
    request: Request,
) -> Result<Response, HttpError> {
    page(&state, request, SessionReviewSide::Outbox).await
}

async fn page(
    state: &ReviewHttpState,
    request: Request,
    side: SessionReviewSide,
) -> Result<Response, HttpError> {
    if request.uri().query().is_some() {
        return Err(HttpError::invalid_request());
    }
    admitted(
        request,
        &state.origin,
        &state.admission,
        |token, bytes| async move {
            let (offset, reviewer_id) =
                if matches!(side, SessionReviewSide::Outbox) && state.roster.is_listed() {
                    let (offset, id) = wire::reviewer_page(&bytes)?;
                    (offset, Some(id))
                } else {
                    (wire::page_offset(&bytes)?, None)
                };
            let page = state
                .source
                .session_review_page(&token, &state.workspace, offset, side, reviewer_id)
                .await?
                .ok_or_else(absent)?;
            response::page(side, offset, page)
        },
    )
    .await
}

// Keep the same request budget and hold a slot through the last response frame on both routers.
pub(super) async fn admitted<F>(
    request: Request,
    origin: &str,
    slots: &Arc<Semaphore>,
    command: impl FnOnce(String, Bytes) -> F,
) -> Result<Response, HttpError>
where
    F: Future<Output = Result<Response, HttpError>>,
{
    if request.method() != Method::POST {
        return Err(HttpError::method_not_allowed("POST"));
    }
    let token = security::credentials(request.headers(), request.method(), origin)?;
    let permit = admission::acquire(slots)?;
    let result =
        match security::bounded_request_bytes(request, false, MAX_REVIEW_DELEGATION_JSON_BYTES)
            .await
        {
            Ok(bytes) => command(token, bytes).await,
            Err(e) => Err(e),
        };
    Ok(admission::response(result.into_response(), permit))
}

// Exactly one Session command, with no detached preflight, redispatch or recovery read.
async fn handle(
    state: &ReviewHttpState,
    token: &str,
    action: Action,
    bytes: &[u8],
) -> Result<Response, HttpError> {
    let source = &state.source;
    let workspace = &state.workspace;
    match action {
        Action::Share | Action::Invite => {
            let (id, intent) = wire::issue(bytes, workspace.scope(), &state.roster)?;
            let Some(intent) = intent else {
                source
                    .check_missing_review_session(token, workspace)
                    .await?;
                return Err(absent());
            };
            let grant = if matches!(action, Action::Invite) {
                source
                    .issue_session_review_invitation(token, workspace, id, intent)
                    .await?
            } else {
                source
                    .issue_session_review_delegation(token, workspace, id, intent)
                    .await?
            };
            response::grant(S::CREATED, grant)
        }
        Action::Open => {
            let (id, revision) = wire::selection(bytes, Mode::Inspect)?;
            let (work, access) = source
                .open_session_review_delegation(token, workspace, id, revision)
                .await?
                .ok_or_else(absent)?;
            response::open(id, revision, work, access)
        }
        Action::Submit => {
            let (id, revision, edit) = wire::submission(bytes)?;
            let review = source
                .submit_session_delegated_review(token, workspace, id, revision, edit)
                .await?
                .ok_or_else(absent)?;
            response::opinion(revision, review)
        }
        Action::Opinion => {
            let (id, revision) = wire::selection(bytes, Mode::Inspect)?;
            let review = source
                .read_session_delegated_review(token, workspace, id, revision)
                .await?
                .ok_or_else(absent)?;
            response::opinion(revision, review)
        }
        Action::Accept => {
            let request = wire::decision(bytes, workspace.scope(), Mode::Confirm)?;
            let acceptance = source
                .accept_session_task_revision(token, workspace, &request)
                .await?
                .ok_or_else(absent)?;
            response::acceptance(acceptance)
        }
        Action::Acceptance => {
            let request = wire::decision(bytes, workspace.scope(), Mode::Inspect)?;
            let acceptance = source
                .read_session_task_acceptance(token, workspace, &request)
                .await?
                .ok_or_else(absent)?;
            response::acceptance(acceptance)
        }
        Action::Revoke => {
            let (id, revision) = wire::selection(bytes, Mode::Confirm)?;
            let grant = source
                .revoke_session_review_delegation_metadata(
                    token,
                    workspace.metadata(),
                    id,
                    revision,
                )
                .await?
                .ok_or_else(absent)?;
            response::grant(S::OK, grant)
        }
    }
}

//! Delayed confirmation on the original private workspace only. No file is uploaded.
use super::{Backend, TaskTextArtifactPublishHttpState};
use crate::{
    models::collaboration::{RevisionNumber, TaskId},
    platform_http::{admission, errors::HttpError, security},
};
use axum::{
    extract::{Request, State},
    http::{Method, StatusCode},
    response::{IntoResponse, Response},
    Json,
};

fn endpoint(request: &Request) -> Result<(TaskId, RevisionNumber), HttpError> {
    if request.uri().query().is_some() {
        return Err(HttpError::invalid_request());
    }
    let (task, number) = request
        .uri()
        .path()
        .strip_prefix("/platform/v1/tasks/")
        .and_then(|tail| tail.split_once("/delivery-receipts/"))
        .ok_or_else(HttpError::invalid_request)?;
    let id = task.parse().map_err(|_| HttpError::invalid_request())?;
    let value = number
        .parse::<u64>()
        .map_err(|_| HttpError::invalid_request())?;
    if value < 2 || value.to_string() != number {
        return Err(HttpError::invalid_request());
    }
    let revision = value.try_into().map_err(|_| HttpError::invalid_request())?;
    if *request.method() != Method::GET {
        return Err(HttpError::method_not_allowed("GET"));
    }
    Ok((id, revision))
}

pub(super) async fn dispatch(
    State(state): State<TaskTextArtifactPublishHttpState>,
    request: Request,
) -> Response {
    let (id, revision) = match endpoint(&request) {
        Ok(id) => id,
        Err(error) => return error.into_response(),
    };
    let token = match security::credentials(request.headers(), request.method(), &state.origin) {
        Ok(token) => token,
        Err(error) => return error.into_response(),
    };
    let permit = match admission::acquire(&state.admission) {
        Ok(permit) => permit,
        Err(error) => return error.into_response(),
    };
    let response = match handle(state, id, revision, token, request).await {
        Ok(response) => response,
        Err(error) => error.into_response(),
    };
    admission::response(response, permit)
}

async fn handle(
    state: TaskTextArtifactPublishHttpState,
    id: TaskId,
    revision: RevisionNumber,
    token: String,
    request: Request,
) -> Result<Response, HttpError> {
    security::request_bytes(request, true).await?;
    let receipt = match state.backend {
        Backend::Platform(connector) => connector.delivery_receipt(&token, id, revision).await?,
        #[cfg(test)]
        Backend::Test(_) => None,
    }
    .ok_or_else(|| HttpError::dispatched(StatusCode::NOT_FOUND, "not_found"))?;
    Ok(Json(receipt).into_response())
}

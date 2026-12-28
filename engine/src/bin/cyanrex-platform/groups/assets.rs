//! Fixed same-origin assets only, reachable exclusively in explicit group mode.
use crate::session_ui::{empty_body, preflight, response_headers};
use axum::{
    extract::{Request, State},
    http::{header, Method, StatusCode},
    middleware,
    response::{IntoResponse, Response},
    routing::any,
    Router,
};
use std::{sync::Arc, time::Duration};

const JS: &str = "text/javascript; charset=utf-8";

// Group the entry point's private dependencies at compile time. The browser
// loads one module per group, while the source modules stay testable in Node.
macro_rules! asset {
    ($path:literal, $first:literal $(, $file:literal)* $(,)?) => {
        (
            concat!("/platform/groups/", $path),
            JS,
            concat!(include_str!(concat!("../session_ui/", $first)) $(, "\n", include_str!(concat!("../session_ui/", $file)))*),
            "script",
        )
    };
}

const UI: &[(&str, &str, &str, &str)] = &[
    (
        "/platform/",
        "text/html; charset=utf-8",
        include_str!("../session_ui/groups/index.html"),
        "document",
    ),
    (
        "/platform/groups/style.css",
        "text/css; charset=utf-8",
        include_str!("../session_ui/groups/style.css"),
        "style",
    ),
    asset!(
        "identity.js",
        "groups/credential.js",
        "groups/identity-labels.js",
        "groups/identity-panel.js",
    ),
    asset!(
        "session.js",
        "groups/client.js",
        "groups/updates.js",
        "groups/drafts.js",
        "groups/handoff.js",
        "groups/labels.js",
    ),
    // Retain the original standalone module paths for already open pages.
    asset!("credential.js", "groups/credential.js"),
    asset!("identity-labels.js", "groups/identity-labels.js"),
    asset!("identity-panel.js", "groups/identity-panel.js"),
    asset!("app.js", "groups/app.js"),
    asset!("client.js", "groups/client.js"),
    asset!("projection.js", "groups/projection.js"),
    asset!("updates.js", "groups/updates.js"),
    asset!("labels.js", "groups/labels.js"),
    asset!("controls.js", "groups/controls.js"),
    asset!("lobby.js", "groups/lobby.js"),
    asset!("discussion.js", "groups/discussion.js"),
    asset!("exchange.js", "groups/exchange.js"),
    asset!("members.js", "groups/members.js"),
    asset!("view.js", "groups/view.js"),
    asset!("archive.js", "groups/archive.js"),
    asset!(
        "task-save/taskTextHandoff.js",
        "task-save/taskTextHandoff.js"
    ),
    asset!("task-save/taskDraft.js", "task-save/taskDraft.js"),
    asset!(
        "task-save/taskPayloadLanguage.js",
        "task-save/taskPayloadLanguage.js"
    ),
];

pub(super) fn routes(origin: &str) -> Router {
    UI.iter()
        .fold(Router::new(), |r, (path, ..)| r.route(path, any(dispatch)))
        .layer(middleware::from_fn(response_headers))
        .with_state(Arc::<str>::from(origin))
}

async fn dispatch(State(origin): State<Arc<str>>, request: Request) -> Response {
    let Some(&(_, mime, body, dest)) = UI.iter().find(|a| a.0 == request.uri().path()) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if request.method() != Method::GET
        || request.uri().query().is_some()
        || request.headers().contains_key(header::CONTENT_ENCODING)
        || request.headers().contains_key(header::CONTENT_TYPE)
    {
        return StatusCode::BAD_REQUEST.into_response();
    }
    if preflight(request.headers(), &origin, dest).is_err() {
        return StatusCode::FORBIDDEN.into_response();
    }
    match tokio::time::timeout(Duration::from_secs(2), empty_body(request.into_body())).await {
        Ok(Ok(())) => ([(header::CONTENT_TYPE, mime)], body).into_response(),
        _ => StatusCode::BAD_REQUEST.into_response(),
    }
}

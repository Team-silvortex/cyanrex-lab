//! Compile-time review pages. GET serves no account details, receipts or request-derived data.
//! Session checks and all authorization stay on the POST endpoints.
use super::{security, HttpError};
use axum::{
    extract::{Request, State},
    http::{header, HeaderMap, HeaderValue, Method, StatusCode},
    middleware,
    response::{IntoResponse, Response},
    routing::any,
    Router,
};
use std::sync::Arc;

const POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'";

const HTML: &str = "text/html; charset=utf-8";
const JS: &str = "text/javascript; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";
const RECEIPT: &str = include_str!("ui/receipt.html");
const CENTER: &str = "/platform/reviews/messages";
const CENTER_STYLE: &str = r#"<link rel="stylesheet" href="/platform/reviews/receipt-center.css">"#;

// Use the same explicit inventory for routing and serving. No filesystem lookups.
type Asset = (&'static str, &'static str, &'static str, &'static str);
const ASSETS: &[Asset] = &[
    (
        "/platform/reviews/reviewers.js",
        JS,
        "script",
        include_str!("ui/reviewers.js"),
    ),
    (
        "/platform/reviews",
        HTML,
        "document",
        include_str!("ui/index.html"),
    ),
    (
        "/platform/reviews/review.css",
        CSS,
        "style",
        include_str!("ui/review.css"),
    ),
    (
        "/platform/reviews/review.js",
        JS,
        "script",
        include_str!("ui/review.js"),
    ),
    ("/platform/reviews/receipt", HTML, "document", RECEIPT),
    (
        "/platform/reviews/receipt.css",
        CSS,
        "style",
        include_str!("ui/receipt.css"),
    ),
    (
        "/platform/reviews/receipt.js",
        JS,
        "script",
        include_str!("ui/receipt.js"),
    ),
    (
        "/platform/reviews/receipt-api.js",
        JS,
        "script",
        include_str!("ui/receipt-api.js"),
    ),
    (
        "/platform/reviews/receipt-flow.js",
        JS,
        "script",
        include_str!("ui/receipt-flow.js"),
    ),
    (
        "/platform/reviews/receipt-live.js",
        JS,
        "script",
        include_str!("ui/receipt-live.js"),
    ),
    (
        "/platform/reviews/receipt-labels.js",
        JS,
        "script",
        include_str!("ui/receipt-labels.js"),
    ),
];

const CENTER_ASSETS: &[Asset] = &[
    (CENTER, HTML, "document", RECEIPT),
    (
        "/platform/reviews/receipt-center.css",
        CSS,
        "style",
        include_str!("ui/receipt-center.css"),
    ),
    (
        "/platform/reviews/receipt-center.js",
        JS,
        "script",
        include_str!("ui/receipt-center.js"),
    ),
];

fn assets(messages: bool) -> impl Iterator<Item = &'static Asset> {
    ASSETS
        .iter()
        .chain(if messages { CENTER_ASSETS } else { &[] })
}

#[cfg(test)]
pub(super) fn routes(origin: &str, listed: bool, threads: bool, messages: bool) -> Router {
    workspace_routes(origin, listed, threads, messages, false)
}

pub(super) fn workspace_routes(
    origin: &str,
    listed: bool,
    threads: bool,
    messages: bool,
    collaboration: bool,
) -> Router {
    let messages = threads && messages;
    assets(messages)
        .fold(Router::new(), |app, (path, ..)| app.route(path, any(serve)))
        .route_layer(middleware::map_response(page_headers))
        .with_state((
            Arc::<str>::from(origin),
            listed,
            threads,
            messages,
            collaboration,
        ))
}

async fn page_headers(mut response: Response) -> Response {
    for (key, value) in [
        ("content-security-policy", POLICY),
        ("cross-origin-resource-policy", "same-origin"),
        ("cross-origin-opener-policy", "same-origin"),
        ("referrer-policy", "no-referrer"),
        ("x-frame-options", "DENY"),
    ] {
        response
            .headers_mut()
            .insert(key, HeaderValue::from_static(value));
    }
    response
}

// Missing fetch metadata is permitted for native clients. If supplied it must be
// unambiguous, same-origin and compatible with the particular resource being loaded.
fn optional(headers: &HeaderMap, name: &str, allowed: &[&str]) -> bool {
    let mut fields = headers.get_all(name).iter();
    match fields.next() {
        None => true,
        Some(value) => {
            fields.next().is_none()
                && allowed
                    .iter()
                    .any(|item| item.as_bytes() == value.as_bytes())
        }
    }
}

async fn serve(
    State((origin, listed, threads, messages, collaboration)): State<(
        Arc<str>,
        bool,
        bool,
        bool,
        bool,
    )>,
    request: Request,
) -> Result<Response, HttpError> {
    let &(path, mime, dest, body) = assets(messages)
        .find(|(path, ..)| *path == request.uri().path())
        .ok_or_else(|| HttpError::new(StatusCode::NOT_FOUND, "not_found"))?;
    if request.method() != Method::GET {
        return Err(HttpError::method_not_allowed("GET"));
    }
    let headers = request.headers();
    if request.uri().query().is_some() || headers.contains_key(header::CONTENT_TYPE) {
        return Err(HttpError::invalid_request());
    }
    let (sites, modes): (&[&str], &[&str]) = if dest == "document" {
        (&["none", "same-origin"], &["navigate"])
    } else {
        (&["same-origin"], &["cors", "no-cors"])
    };
    if headers.contains_key(header::AUTHORIZATION)
        || !optional(headers, "origin", &[&origin])
        || !optional(headers, "sec-fetch-site", sites)
        || !optional(headers, "sec-fetch-mode", modes)
        || !optional(headers, "sec-fetch-dest", &[dest])
    {
        return Err(HttpError::new(StatusCode::FORBIDDEN, "request_forbidden"));
    }
    security::request_bytes(request, true).await?;
    // Publish the contract flag only. No participant data enters a static response.
    let body = if dest == "document" {
        let roster = if listed { " data-reviewers" } else { "" };
        let flags = match (threads, messages) {
            (true, true) => " data-threads data-messages data-live",
            (true, false) => " data-threads",
            _ => "",
        };
        let (center, style) = if path == CENTER {
            (" data-center", CENTER_STYLE)
        } else {
            ("", "")
        };
        let workspace = if collaboration { " data-workspace" } else { "" };
        let tag = format!(r#"<html lang="en"{roster}{flags}{center}{workspace}>"#);
        let html = body.replacen(r#"<html lang="en">"#, &tag, 1);
        std::borrow::Cow::Owned(html.replacen("<!--center-assets-->", style, 1))
    } else {
        std::borrow::Cow::Borrowed(body)
    };
    Ok(([(header::CONTENT_TYPE, mime)], body).into_response())
}

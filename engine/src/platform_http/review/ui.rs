//! Compile-time owner page. GET serves no account details, receipts or request-derived data.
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

const PAGE: &str = "/platform/reviews";
const SCRIPT: &str = "/platform/reviews/review.js";
const STYLE: &str = "/platform/reviews/review.css";
const POLICY: &str = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'; worker-src 'none'";

pub(super) fn routes(origin: &str) -> Router {
    Router::new()
        .route(PAGE, any(serve))
        .route(SCRIPT, any(serve))
        .route(STYLE, any(serve))
        .route_layer(middleware::map_response(page_headers))
        .with_state(Arc::<str>::from(origin))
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

async fn serve(State(origin): State<Arc<str>>, request: Request) -> Result<Response, HttpError> {
    let (mime, body, dest) = match request.uri().path() {
        PAGE => (
            "text/html; charset=utf-8",
            include_str!("ui/index.html"),
            "document",
        ),
        SCRIPT => (
            "text/javascript; charset=utf-8",
            include_str!("ui/review.js"),
            "script",
        ),
        STYLE => (
            "text/css; charset=utf-8",
            include_str!("ui/review.css"),
            "style",
        ),
        _ => return Err(HttpError::new(StatusCode::NOT_FOUND, "not_found")),
    };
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
    Ok(([(header::CONTENT_TYPE, mime)], body).into_response())
}

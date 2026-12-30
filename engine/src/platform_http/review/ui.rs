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
// Each part is an independent ES module with distinct bindings. Concatenate
// the fixed sources at compile time without a JS toolchain or runtime rewriting.
// The corresponding JS re-export files provide the same names for Node.
macro_rules! script {
    ($file:literal) => {
        script!($file, $file)
    };
    ($path:literal, $first:literal $(, $file:literal)* $(,)?) => {
        (
            concat!("/platform/reviews/", $path),
            JS,
            "script",
            concat!(include_str!(concat!("ui/", $first)) $(, "\n", include_str!(concat!("ui/", $file)))*),
        )
    };
}

macro_rules! style {
    ($file:literal) => {
        (
            concat!("/platform/reviews/", $file),
            CSS,
            "style",
            include_str!(concat!("ui/", $file)),
        )
    };
}

const ASSETS: &[Asset] = &[
    (
        "/platform/reviews",
        HTML,
        "document",
        include_str!("ui/index.html"),
    ),
    style!("review.css"),
    script!("review.js"),
    script!("reviewers.js"),
    ("/platform/reviews/receipt", HTML, "document", RECEIPT),
    style!("receipt.css"),
    script!("receipt.js"),
    script!("receipt-api.js"),
    script!(
        "receipt-contracts.js",
        "receipt-work.js",
        "receipt-activity.js",
        "receipt-thread.js",
    ),
    script!("receipt-flow.js"),
    script!("receipt-live.js"),
    script!("receipt-labels.js"),
    script!(
        "receipt-views.js",
        "receipt-labels.js",
        "receipt-live.js",
        "receipt-dom.js",
        "receipt-mailboxes.js",
        "receipt-dates.js",
        "receipt-context.js",
        "receipt-comparison.js",
        "receipt-thread-view.js",
        "receipt-decision-view.js",
    ),
];

const CENTER_ASSETS: &[Asset] = &[
    (CENTER, HTML, "document", RECEIPT),
    style!("receipt-center.css"),
    script!("receipt-center.js"),
];

const HANDOFF_ASSETS: &[Asset] = &[
    script!("receipt-files.js"),
    script!("file-api.js"),
    script!(
        "file-panel.js",
        "file-card.js",
        "file-jobs.js",
        "file-labels.js",
    ),
    script!("file-reference.js"),
    script!("file-labels.js"),
    script!("file-checkpoint.js"),
    script!("file-output.js"),
    script!("vendor/sha256.js"),
    style!("files.css"),
];

// The same resolved flags govern both the routes and their HTML markers.
// No account or session data belongs in this configuration.
#[derive(Clone, Copy, Default)]
pub(super) struct PageFeatures {
    pub(super) listed: bool,
    pub(super) threads: bool,
    pub(super) messages: bool,
    pub(super) collaboration: bool,
    pub(super) files: bool,
}

impl PageFeatures {
    fn assets(self) -> impl Iterator<Item = &'static Asset> {
        ASSETS
            .iter()
            .chain(if self.messages { CENTER_ASSETS } else { &[] })
            .chain(if self.files { HANDOFF_ASSETS } else { &[] })
    }
}

#[cfg(test)]
pub(super) fn base_scripts() -> impl Iterator<Item = &'static str> {
    ASSETS
        .iter()
        .filter(|asset| asset.2 == "script")
        .map(|asset| asset.0)
}

#[cfg(test)]
pub(super) fn routes(origin: &str, listed: bool, threads: bool, messages: bool) -> Router {
    workspace_routes(
        origin,
        PageFeatures {
            listed,
            threads,
            messages,
            ..PageFeatures::default()
        },
    )
}

pub(super) fn workspace_routes(origin: &str, mut features: PageFeatures) -> Router {
    features.messages &= features.threads;
    features.files &= features.collaboration && features.messages;
    features
        .assets()
        .fold(Router::new(), |app, (path, ..)| app.route(path, any(serve)))
        .route_layer(middleware::map_response(page_headers))
        .with_state((Arc::<str>::from(origin), features))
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
    State((origin, features)): State<(Arc<str>, PageFeatures)>,
    request: Request,
) -> Result<Response, HttpError> {
    let &(path, mime, dest, body) = features
        .assets()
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
        let PageFeatures {
            listed,
            threads,
            messages,
            collaboration,
            files,
        } = features;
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
        let handoff = files && (path == CENTER || path == "/platform/reviews/receipt");
        let channel = if handoff { " data-files" } else { "" };
        let tag = format!(r#"<html lang="en"{roster}{flags}{center}{workspace}{channel}>"#);
        let mut html = body.replacen(r#"<html lang="en">"#, &tag, 1);
        if handoff {
            html = html
                .replacen(
                    "</head>",
                    r#"<link rel="stylesheet" href="/platform/reviews/files.css"></head>"#,
                    1,
                )
                .replacen(
                    "</body>",
                    concat!(include_str!("ui/files.html"), "</body>"),
                    1,
                );
        }
        std::borrow::Cow::Owned(html.replacen("<!--center-assets-->", style, 1))
    } else {
        std::borrow::Cow::Borrowed(body)
    };
    Ok(([(header::CONTENT_TYPE, mime)], body).into_response())
}

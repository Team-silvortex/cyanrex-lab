use super::*;
use axum::{
    body::{to_bytes, Body},
    http::{header, Method, Request, StatusCode as S},
};
use tower::ServiceExt;

const ORIGIN: &str = "https://review.example";
const PAGE: &str = "/platform/reviews";
const RECEIPT: &str = "/platform/reviews/receipt";
const CENTER: &str = "/platform/reviews/messages";
const CENTER_JS: &str = "/platform/reviews/receipt-center.js";
const CENTER_CSS: &str = "/platform/reviews/receipt-center.css";

fn page(messages: bool) -> Router {
    ui::routes(ORIGIN, false, messages, messages)
        .layer(middleware::from_fn(security::response_headers))
}

#[tokio::test]
async fn thread_capability_is_opt_in_and_independent_of_roster_mode() {
    for listed in [false, true] {
        for (threads, messages) in [(false, false), (false, true), (true, false), (true, true)] {
            let app = ui::routes(ORIGIN, listed, threads, messages);
            let reply = app
                .clone()
                .oneshot(Request::get(RECEIPT).body(Body::empty()).unwrap())
                .await
                .unwrap();
            let page = to_bytes(reply.into_body(), 128 * 1024).await.unwrap();
            let html = std::str::from_utf8(&page).unwrap();
            assert_eq!(html.contains(" data-threads"), threads);
            assert_eq!(html.contains(" data-messages"), threads && messages);
            assert_eq!(html.contains(" data-live"), threads && messages);
            assert_eq!(html.contains(" data-reviewers"), listed);
            assert!(!html.contains(" data-center>"));
            assert!(!html.contains("<!--center-assets-->"));
            assert!(!html.contains(CENTER_JS) && !html.contains(CENTER_CSS));
            if !(threads && messages) {
                for path in [CENTER, CENTER_JS, CENTER_CSS] {
                    let request = Request::get(path).body(Body::empty()).unwrap();
                    assert_eq!(
                        app.clone().oneshot(request).await.unwrap().status(),
                        S::NOT_FOUND
                    );
                }
            }
        }
    }
}

#[tokio::test]
async fn receipt_file_assets_and_markers_require_the_same_complete_feature_set() {
    for mask in 0..16 {
        let features = ui::PageFeatures {
            threads: mask & 1 != 0,
            messages: mask & 2 != 0,
            collaboration: mask & 4 != 0,
            files: mask & 8 != 0,
            ..ui::PageFeatures::default()
        };
        let app = ui::workspace_routes(ORIGIN, features);
        let enabled = mask == 15;
        for name in [
            "receipt-files.js",
            "file-api.js",
            "file-panel.js",
            "file-reference.js",
            "file-labels.js",
            "file-checkpoint.js",
            "file-output.js",
            "vendor/sha256.js",
            "files.css",
        ] {
            let request = Request::get(format!("{PAGE}/{name}"))
                .body(Body::empty())
                .unwrap();
            let response = app.clone().oneshot(request).await.unwrap();
            assert_eq!(
                response.status(),
                if enabled { S::OK } else { S::NOT_FOUND },
                "{mask}: {name}"
            );
        }
        for path in [PAGE, RECEIPT, CENTER] {
            let request = Request::get(path).body(Body::empty()).unwrap();
            let response = app.clone().oneshot(request).await.unwrap();
            if path == CENTER && mask & 3 != 3 {
                assert_eq!(response.status(), S::NOT_FOUND);
                continue;
            }
            assert_eq!(response.status(), S::OK);
            let body = to_bytes(response.into_body(), 128 * 1024).await.unwrap();
            let html = std::str::from_utf8(&body).unwrap();
            assert_eq!(html.contains(" data-workspace"), features.collaboration);
            assert_eq!(html.contains(" data-files"), enabled && path != PAGE);
            assert_eq!(
                html.contains("/platform/reviews/files.css"),
                enabled && path != PAGE
            );
        }
    }
}

#[tokio::test]
async fn message_center_adds_only_its_marker_and_stylesheet_to_the_receipt() {
    for listed in [false, true] {
        let app = ui::routes(ORIGIN, listed, true, true);
        let roster = if listed { " data-reviewers" } else { "" };
        let tag =
            format!(r#"<html lang="en"{roster} data-threads data-messages data-live data-center>"#);
        let receipt = app
            .clone()
            .oneshot(Request::get(RECEIPT).body(Body::empty()).unwrap())
            .await
            .unwrap();
        let receipt = to_bytes(receipt.into_body(), 128 * 1024).await.unwrap();
        let style = format!(r#"<link rel="stylesheet" href="{CENTER_CSS}">"#);
        for cookie in [None, Some("cyanrex_platform_session=private-fixture")] {
            let mut request = Request::get(CENTER)
                .header("sec-fetch-site", "none")
                .header("sec-fetch-mode", "navigate")
                .header("sec-fetch-dest", "document");
            if let Some(value) = cookie {
                request = request.header("cookie", value);
            }
            let reply = app
                .clone()
                .oneshot(request.body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(reply.status(), S::OK);
            let bytes = to_bytes(reply.into_body(), 128 * 1024).await.unwrap();
            let html = std::str::from_utf8(&bytes).unwrap();
            assert!(html.contains(&tag));
            assert!(!html.contains("<!--center-assets-->"));
            assert_eq!(html.matches(CENTER_CSS).count(), 1);
            // The receipt module imports the center code only after seeing data-center.
            assert!(!html.contains(CENTER_JS));
            let ordinary = html
                .replacen(" data-center>", ">", 1)
                .replacen(&style, "", 1);
            assert!(ordinary.as_bytes() == receipt.as_ref());
        }
    }
}

#[tokio::test]
async fn review_page_is_fixed_same_origin_and_contains_no_session_or_runtime_configuration() {
    let scripts: Vec<_> = ui::base_scripts().collect();
    for entry in [
        "reviewers.js",
        "review.js",
        "receipt.js",
        "receipt-api.js",
        "receipt-contracts.js",
        "receipt-views.js",
        "receipt-flow.js",
        "receipt-live.js",
        "receipt-labels.js",
    ] {
        assert!(
            scripts.contains(&format!("{PAGE}/{entry}").as_str()),
            "{entry}"
        );
    }
    let documents_and_styles = [
        (PAGE, "text/html", "document"),
        ("/platform/reviews/review.css", "text/css", "style"),
        (RECEIPT, "text/html", "document"),
        (CENTER, "text/html", "document"),
        (CENTER_CSS, "text/css", "style"),
        (CENTER_JS, "text/javascript", "script"),
        ("/platform/reviews/receipt.css", "text/css", "style"),
    ];
    let modules = scripts
        .into_iter()
        .map(|path| (path, "text/javascript", "script"));
    for (path, mime, destination) in documents_and_styles.into_iter().chain(modules) {
        let req = Request::get(path)
            .header("cookie", "cyanrex_platform_session=private-fixture")
            .header("sec-fetch-site", "same-origin")
            .header("sec-fetch-dest", destination)
            .body(Body::empty())
            .unwrap();
        let res = page(matches!(path, CENTER | CENTER_CSS | CENTER_JS))
            .oneshot(req)
            .await
            .unwrap();
        assert_eq!(res.status(), S::OK);
        let headers = res.headers();
        assert_eq!(headers["content-type"], format!("{mime}; charset=utf-8"));
        assert_eq!(headers["cache-control"], "no-store");
        assert_eq!(headers["pragma"], "no-cache");
        assert_eq!(headers["x-content-type-options"], "nosniff");
        assert_eq!(headers["referrer-policy"], "no-referrer");
        assert_eq!(headers["cross-origin-resource-policy"], "same-origin");
        assert_eq!(headers["cross-origin-opener-policy"], "same-origin");
        assert_eq!(headers["x-frame-options"], "DENY");
        assert!(headers.get("set-cookie").is_none());
        let policy = headers["content-security-policy"].to_str().unwrap();
        for directive in [
            "default-src 'none'",
            "script-src 'self'",
            "style-src 'self'",
            "connect-src 'self'",
            "base-uri 'none'",
            "frame-ancestors 'none'",
            "form-action 'none'",
        ] {
            assert!(policy.split("; ").any(|part| part == directive));
        }
        let bytes = to_bytes(res.into_body(), 128 * 1024).await.unwrap();
        let body = std::str::from_utf8(&bytes).unwrap();
        assert!(!body.is_empty() && !body.contains("private-fixture") && !body.contains(ORIGIN));
        if destination == "document" {
            assert!(!body.contains("data-reviewers"));
        }
        if path == PAGE {
            assert!(body.contains(RECEIPT));
            for asset in ["review.js", "review.css"] {
                assert!(body.contains(&format!("{PAGE}/{asset}")));
            }
        }
        if matches!(path, RECEIPT | CENTER) {
            for asset in ["receipt.js", "review.css", "receipt.css"] {
                assert!(body.contains(&format!("{PAGE}/{asset}")));
            }
        }
    }
}

#[tokio::test]
async fn review_page_rejects_queries_wrong_method_embedding_and_unexpected_body() {
    for (builder, data, expected) in [
        (Request::post(CENTER), "", S::METHOD_NOT_ALLOWED),
        (Request::get(CENTER), "unexpected", S::BAD_REQUEST),
        (
            Request::get("/platform/reviews/messages?peer=1"),
            "",
            S::BAD_REQUEST,
        ),
        (
            Request::get("/platform/reviews/messages/1"),
            "",
            S::NOT_FOUND,
        ),
        (
            Request::get(CENTER).header("sec-fetch-dest", "iframe"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(CENTER).header("authorization", "other"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(CENTER_JS).header("sec-fetch-site", "cross-site"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(CENTER_CSS).header("sec-fetch-dest", "script"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get("/platform/reviews/receipt?x=1"),
            "",
            S::BAD_REQUEST,
        ),
        (Request::post(RECEIPT), "", S::METHOD_NOT_ALLOWED),
        (
            Request::get(RECEIPT).header("sec-fetch-site", "cross-site"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get("/platform/reviews/receipt-api.js").header("sec-fetch-dest", "document"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get("/platform/reviews/receipt.html"),
            "",
            S::NOT_FOUND,
        ),
        (
            Request::get("/platform/reviews?task=bad"),
            "",
            S::BAD_REQUEST,
        ),
        (
            Request::get("/platform/reviews/review%2Ejs"),
            "",
            S::NOT_FOUND,
        ),
        (
            Request::get("/platform/reviews/index.html"),
            "",
            S::NOT_FOUND,
        ),
        (Request::post(PAGE), "", S::METHOD_NOT_ALLOWED),
        (
            Request::get(PAGE).header("origin", "https://different.example"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(PAGE)
                .header("origin", ORIGIN)
                .header("origin", ORIGIN),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(PAGE).header("authorization", "other"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(PAGE).header("sec-fetch-dest", "iframe"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(PAGE).header("sec-fetch-site", "cross-site"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get("/platform/reviews/review.js").header("sec-fetch-site", "none"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(PAGE).header("sec-fetch-mode", "no-cors"),
            "",
            S::FORBIDDEN,
        ),
        (
            Request::get(PAGE).header("content-type", "application/json"),
            "",
            S::BAD_REQUEST,
        ),
        (Request::get(PAGE), "unexpected", S::BAD_REQUEST),
    ] {
        let request = builder.body(Body::from(data)).unwrap();
        let response = page(true).oneshot(request).await.unwrap();
        assert_eq!(response.status(), expected);
        assert_eq!(response.headers()["cache-control"], "no-store");
    }
    let request = Request::builder()
        .method(Method::HEAD)
        .uri(PAGE)
        .body(Body::empty())
        .unwrap();
    let response = page(false).oneshot(request).await.unwrap();
    assert_eq!(response.status(), S::METHOD_NOT_ALLOWED);
    assert_eq!(response.headers()[header::ALLOW], "GET");
    assert!(to_bytes(response.into_body(), 0).await.unwrap().is_empty());
}

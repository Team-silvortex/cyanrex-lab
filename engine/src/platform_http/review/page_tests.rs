use super::*;
use axum::{
    body::{to_bytes, Body},
    http::{header, Method, Request, StatusCode as S},
};
use tower::ServiceExt;

const ORIGIN: &str = "https://review.example";
const PAGE: &str = "/platform/reviews";
const RECEIPT: &str = "/platform/reviews/receipt";

fn page() -> Router {
    ui::routes(ORIGIN, false, false, false).layer(middleware::from_fn(security::response_headers))
}

#[tokio::test]
async fn thread_capability_is_opt_in_and_independent_of_roster_mode() {
    for listed in [false, true] {
        for (threads, messages) in [(false, false), (true, false), (true, true)] {
            let app = ui::routes(ORIGIN, listed, threads, messages);
            let reply = app
                .oneshot(Request::get(RECEIPT).body(Body::empty()).unwrap())
                .await
                .unwrap();
            let page = to_bytes(reply.into_body(), 128 * 1024).await.unwrap();
            let html = std::str::from_utf8(&page).unwrap();
            assert_eq!(html.contains(" data-threads"), threads);
            assert_eq!(html.contains(" data-messages"), messages);
            assert_eq!(html.contains(" data-live"), messages);
            assert_eq!(html.contains(" data-reviewers"), listed);
        }
    }
}

#[tokio::test]
async fn review_page_is_fixed_same_origin_and_contains_no_session_or_runtime_configuration() {
    for (path, mime, destination) in [
        (PAGE, "text/html", "document"),
        (
            "/platform/reviews/reviewers.js",
            "text/javascript",
            "script",
        ),
        ("/platform/reviews/review.js", "text/javascript", "script"),
        ("/platform/reviews/review.css", "text/css", "style"),
        (RECEIPT, "text/html", "document"),
        ("/platform/reviews/receipt.css", "text/css", "style"),
        ("/platform/reviews/receipt.js", "text/javascript", "script"),
        (
            "/platform/reviews/receipt-api.js",
            "text/javascript",
            "script",
        ),
        (
            "/platform/reviews/receipt-flow.js",
            "text/javascript",
            "script",
        ),
        (
            "/platform/reviews/receipt-live.js",
            "text/javascript",
            "script",
        ),
        (
            "/platform/reviews/receipt-labels.js",
            "text/javascript",
            "script",
        ),
    ] {
        let req = Request::get(path)
            .header("cookie", "cyanrex_platform_session=private-fixture")
            .header("sec-fetch-site", "same-origin")
            .header("sec-fetch-dest", destination)
            .body(Body::empty())
            .unwrap();
        let res = page().oneshot(req).await.unwrap();
        assert_eq!(res.status(), S::OK);
        let headers = res.headers();
        assert_eq!(headers["content-type"], format!("{mime}; charset=utf-8"));
        assert_eq!(headers["cache-control"], "no-store");
        assert_eq!(headers["referrer-policy"], "no-referrer");
        assert_eq!(headers["cross-origin-resource-policy"], "same-origin");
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
        if path == RECEIPT {
            for asset in ["receipt.js", "review.css", "receipt.css"] {
                assert!(body.contains(&format!("{PAGE}/{asset}")));
            }
        }
    }
}

#[tokio::test]
async fn review_page_rejects_queries_wrong_method_embedding_and_unexpected_body() {
    for (builder, data, expected) in [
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
        let response = page().oneshot(request).await.unwrap();
        assert_eq!(response.status(), expected);
        assert_eq!(response.headers()["cache-control"], "no-store");
    }
    let request = Request::builder()
        .method(Method::HEAD)
        .uri(PAGE)
        .body(Body::empty())
        .unwrap();
    let response = page().oneshot(request).await.unwrap();
    assert_eq!(response.status(), S::METHOD_NOT_ALLOWED);
    assert_eq!(response.headers()[header::ALLOW], "GET");
    assert!(to_bytes(response.into_body(), 0).await.unwrap().is_empty());
}

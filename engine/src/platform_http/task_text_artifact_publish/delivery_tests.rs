use super::{routes, security, test_support::*};
use axum::{
    body::Body,
    http::{header, StatusCode},
    middleware, Router,
};

fn workspace(backend: std::sync::Arc<Backend>) -> Router {
    routes()
        .layer(middleware::from_fn(security::response_headers))
        .with_state(state(backend, ORIGIN, 1))
}

#[tokio::test]
async fn delivery_receipt_has_no_standalone_route_or_mutation_method() {
    let backend = Backend::new(Outcome::Success);
    let path = format!("/platform/v1/tasks/{TASK}/delivery-receipts/8");
    let reply = capture(app(backend.clone(), 1), request("GET", &path, untouched())).await;
    assert_eq!(reply.status, StatusCode::NOT_FOUND);
    private(&reply);
    let host = workspace(backend.clone());
    for method in ["HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] {
        let reply = capture(host.clone(), request(method, &path, untouched())).await;
        assert_eq!(reply.status, StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(reply.headers[header::ALLOW], "GET");
        private(&reply);
    }
    assert_eq!(backend.calls(), 0);
}

#[tokio::test]
async fn delivery_receipt_requires_an_exact_path_empty_body_and_private_session() {
    let backend = Backend::new(Outcome::Success);
    let host = workspace(backend.clone());
    let root = format!("/platform/v1/tasks/{TASK}/delivery-receipts");
    for value in [
        "0",
        "1",
        "08",
        "+8",
        "1e1",
        "%38",
        "9007199254740992",
        "8?owner=x",
    ] {
        let reply = capture(
            host.clone(),
            request("GET", &format!("{root}/{value}"), untouched()),
        )
        .await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{value}");
        private(&reply);
    }
    let path = format!("{root}/8");
    for (key, status) in [
        (header::COOKIE, 401),
        (
            header::HeaderName::from_static("x-cyanrex-platform-request"),
            403,
        ),
    ] {
        let mut req = request("GET", &path, untouched());
        req.headers_mut().remove(key);
        let reply = capture(host.clone(), req).await;
        assert_eq!(reply.status.as_u16(), status);
        private(&reply);
    }
    let mut req = request("GET", &path, untouched());
    req.headers_mut()
        .insert(header::ORIGIN, "https://foreign.example".parse().unwrap());
    let reply = capture(host.clone(), req).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    private(&reply);
    let reply = capture(host.clone(), request("GET", &path, body())).await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST);
    private(&reply);
    let reply = capture(host, request("GET", &path, Body::empty())).await;
    error(&reply, StatusCode::NOT_FOUND, "not_found", "unconfirmed");
    assert_eq!(backend.calls(), 0);
}

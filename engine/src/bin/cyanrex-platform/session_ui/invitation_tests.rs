use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use tower::ServiceExt;

#[tokio::test]
async fn collaboration_assets_are_explicit_and_same_origin() {
    let origin = "http://127.0.0.1:43127";
    let script = "/platform/ui/invitation.js";
    for (enabled, app) in [
        (false, super::routes(origin)),
        (false, super::with_task_text_publication(origin, true)),
        (true, super::with_collaboration(origin)),
    ] {
        let page = app
            .clone()
            .oneshot(Request::get("/platform/").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(page.status(), StatusCode::OK);
        let html = page.into_body().collect().await.unwrap().to_bytes();
        let text = std::str::from_utf8(&html).unwrap();
        assert_eq!(text.contains(r#"data-collaboration="enabled""#), enabled);
        assert_eq!(text.contains(r#"data-collaboration="disabled""#), !enabled);
        for (path, site, expected) in [
            (script, origin, StatusCode::OK),
            (script, "https://other.invalid", StatusCode::FORBIDDEN),
            (
                "/platform/ui/invitation.js?task=test",
                origin,
                StatusCode::BAD_REQUEST,
            ),
        ] {
            let response = app
                .clone()
                .oneshot(
                    Request::get(path)
                        .header("origin", site)
                        .body(Body::empty())
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(
                response.status(),
                if enabled {
                    expected
                } else {
                    StatusCode::NOT_FOUND
                }
            );
            if enabled {
                assert_eq!(response.headers()["cache-control"], "no-store");
                assert_eq!(response.headers()["content-security-policy"], super::POLICY);
            }
        }
    }
}

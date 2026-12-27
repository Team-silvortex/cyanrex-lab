use super::*;
use axum::{
    body::Body,
    http::{header, Request, StatusCode},
    Router,
};
use serde_json::{json, Value};
use std::{
    fs,
    os::unix::fs::{symlink, DirBuilderExt, PermissionsExt},
    path::PathBuf,
};
use tower::ServiceExt;

const KEY: &str = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
const ORIGIN: &str = "http://127.0.0.1:17051";

struct Fixture(PathBuf);
impl Fixture {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("cyanrex-room-test-{}", uuid::Uuid::new_v4()));
        fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
        let f = Self(dir);
        f.write(ORIGIN);
        f
    }
    fn path(&self) -> PathBuf {
        self.0.join("host.json")
    }
    fn write(&self, origin: &str) {
        let config = json!({"schema_version":1,"origin":origin,"authority":uuid::Uuid::new_v4(),"founder":KEY});
        fs::write(self.path(), config.to_string()).unwrap();
        fs::set_permissions(self.path(), fs::Permissions::from_mode(0o600)).unwrap();
    }
    fn state(&self) -> PathBuf {
        self.0.join("groups-v1.ledger")
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn private_create_only_and_origin_pinned_no_repair_or_second_writer() {
    let f = Fixture::new();
    assert!(open(&f.path(), ORIGIN).is_err());
    assert!(!f.state().exists());
    initialize(&f.path()).unwrap();
    let initial = fs::read(f.state()).unwrap();
    assert!(initialize(&f.path()).is_err());
    assert!(open(&f.path(), "https://127.0.0.1:17051").is_err());
    let mut service = open(&f.path(), ORIGIN).unwrap();
    assert!(open(&f.path(), ORIGIN).is_err());
    assert_eq!(
        fs::metadata(f.state()).unwrap().permissions().mode() & 0o7777,
        0o600
    );
    f.write(ORIGIN);
    assert!(service.challenge(KEY.parse().unwrap()).is_err());
    drop(service);
    assert!(open(&f.path(), ORIGIN).is_err());
    assert_eq!(fs::read(f.state()).unwrap(), initial);
}

#[test]
fn live_storage_drift_and_partial_ledger_fail_closed() {
    let f = Fixture::new();
    initialize(&f.path()).unwrap();
    let mut service = open(&f.path(), ORIGIN).unwrap();
    let bytes = fs::read(f.state()).unwrap();
    fs::write(f.state(), &bytes[..bytes.len() - 1]).unwrap();
    assert!(service.challenge(KEY.parse().unwrap()).is_err());
    drop(service);
    assert!(open(&f.path(), ORIGIN).is_err());
    assert!(initialize(&f.path()).is_err());
    assert_eq!(fs::read(f.state()).unwrap(), &bytes[..bytes.len() - 1]);
}
#[test]
fn public_or_aliased_files_and_unscoped_origins_rejected() {
    let f = Fixture::new();
    for origin in [
        "http://localhost:12345",
        "http://192.0.2.1:12345",
        "https://127.0.0.1:12345/path",
        "http://127.0.0.1:80",
    ] {
        f.write(origin);
        assert!(initialize(&f.path()).is_err());
    }
    f.write(ORIGIN);
    fs::set_permissions(f.path(), fs::Permissions::from_mode(0o644)).unwrap();
    assert!(initialize(&f.path()).is_err());
    f.write(ORIGIN);
    symlink(f.path(), f.state()).unwrap();
    assert!(initialize(&f.path()).is_err());
    fs::remove_file(f.state()).unwrap();
    initialize(&f.path()).unwrap();
    fs::hard_link(f.state(), f.0.join("alias")).unwrap();
    assert!(open(&f.path(), ORIGIN).is_err());
}

async fn send(
    router: &Router,
    path: &str,
    body: Value,
    header: Option<(&str, &str)>,
) -> (StatusCode, Value) {
    let mut request = Request::post(path)
        .header("origin", ORIGIN)
        .header("content-type", "application/json");
    if let Some((key, value)) = header {
        request = request.header(key, value);
    }
    let response = router
        .clone()
        .oneshot(request.body(Body::from(body.to_string())).unwrap())
        .await
        .unwrap();
    assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
    let status = response.status();
    let bytes = axum::body::to_bytes(response.into_body(), 8192)
        .await
        .unwrap();
    (status, serde_json::from_slice(&bytes).unwrap())
}

#[tokio::test]
async fn only_exact_same_origin_json_requests_without_ambient_authority() {
    let f = Fixture::new();
    initialize(&f.path()).unwrap();
    let router = routes(open(&f.path(), ORIGIN).unwrap(), ORIGIN);
    let path = "/platform/groups/challenge";
    let input = json!({"actor":KEY});
    for header in [
        ("origin", ORIGIN),
        ("cookie", "a=private"),
        ("authorization", "private"),
        ("sec-fetch-site", "cross-site"),
        ("content-type", "text/plain"),
        ("content-encoding", "gzip"),
    ] {
        let (status, out) = send(&router, path, input.clone(), Some(header)).await;
        assert!(status.is_client_error());
        assert!(!out.to_string().contains("private"));
    }
    assert_eq!(
        send(&router, &format!("{path}?q=x"), input.clone(), None)
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        send(&router, path, json!({"actor":KEY,"owner":true}), None)
            .await
            .0,
        StatusCode::BAD_REQUEST
    );
    let (status, a) = send(&router, path, input, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(a["actor"], KEY);
    assert_eq!(a["origin"], ORIGIN);
    let invalid =
        json!({"actor":KEY,"nonce":a["nonce"],"payload":"private","signature":"00".repeat(64)});
    let (status, out) = send(&router, "/platform/groups/request", invalid, None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert!(!out.to_string().contains("private"));
    for path in ["/auth/login", "/platform/v1/session", "/platform/ui/app.js"] {
        let reply = router
            .clone()
            .oneshot(Request::get(path).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(reply.status(), StatusCode::NOT_FOUND);
    }
}

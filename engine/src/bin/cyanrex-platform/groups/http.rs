use super::{Disk, Service, WorkKey};
use axum::{
    body::to_bytes,
    extract::{Request, State},
    http::{header, HeaderMap, Method, StatusCode},
    middleware,
    response::{IntoResponse, Response},
    routing::any,
    Json, Router,
};
use cyanrex_engine::services::work_groups::Error;
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::Semaphore;

#[derive(Clone)]
struct Host {
    service: Arc<Mutex<Service<Disk>>>,
    slots: Arc<Semaphore>,
    origin: Arc<str>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Identify {
    actor: WorkKey,
}

pub(super) fn routes(service: Service<Disk>, origin: &str) -> Router {
    Router::new()
        .route("/platform/groups/challenge", any(dispatch))
        .route("/platform/groups/request", any(dispatch))
        .layer(middleware::from_fn(crate::session_ui::response_headers))
        .with_state(Host {
            service: Arc::new(Mutex::new(service)),
            slots: Arc::new(Semaphore::new(4)),
            origin: Arc::from(origin),
        })
}

fn error(e: Error) -> Response {
    use StatusCode as S;
    let (status, code) = match e {
        Error::Proof => (S::UNAUTHORIZED, "proof"),
        Error::Invalid => (S::BAD_REQUEST, "invalid"),
        Error::Denied => (S::FORBIDDEN, "denied"),
        Error::Stale => (S::CONFLICT, "stale"),
        Error::Full => (S::INSUFFICIENT_STORAGE, "full"),
        Error::Busy => (S::TOO_MANY_REQUESTS, "busy"),
        Error::Unavailable => (S::SERVICE_UNAVAILABLE, "unavailable"),
        Error::Unknown => (S::SERVICE_UNAVAILABLE, "unknown"),
    };
    (status, Json(json!({"error":code}))).into_response()
}

fn exact(h: &HeaderMap, name: &str, expected: &str) -> bool {
    let mut values = h.get_all(name).iter();
    values.next().map(|v| v.as_bytes()) == Some(expected.as_bytes()) && values.next().is_none()
}

fn admissible(req: &Request, origin: &str) -> bool {
    let h = req.headers();
    req.method() == Method::POST
        && req.uri().query().is_none()
        && exact(h, "origin", origin)
        && exact(h, "content-type", "application/json")
        && [
            header::AUTHORIZATION,
            header::COOKIE,
            header::CONTENT_ENCODING,
            header::TRANSFER_ENCODING,
        ]
        .iter()
        .all(|key| !h.contains_key(key))
        && [
            ("sec-fetch-site", "same-origin"),
            ("sec-fetch-mode", "same-origin"),
            ("sec-fetch-dest", "empty"),
        ]
        .iter()
        .all(|(key, value)| !h.contains_key(*key) || exact(h, key, value))
}

async fn dispatch(State(host): State<Host>, req: Request) -> Response {
    if !admissible(&req, &host.origin) {
        return error(Error::Invalid);
    }
    let Ok(slot) = host.slots.try_acquire_owned() else {
        return error(Error::Busy);
    };
    let challenge = req.uri().path() == "/platform/groups/challenge";
    let limit = if challenge { 256 } else { 4 * 1024 * 1024 };
    let Ok(Ok(bytes)) =
        tokio::time::timeout(Duration::from_secs(5), to_bytes(req.into_body(), limit)).await
    else {
        return error(Error::Invalid);
    };
    // The blocking worker, not the connection, owns admission and the writer lock until
    // verification / fsync / readback finish. Disconnect cannot roll a dispatched write back.
    let task = tokio::task::spawn_blocking(move || -> Result<Value, Error> {
        let _slot = slot;
        let mut service = host.service.lock().map_err(|_| Error::Unavailable)?;
        if challenge {
            let input: Identify = crate::config::record(&bytes).map_err(|_| Error::Invalid)?;
            serde_json::to_value(service.challenge(input.actor)?).map_err(|_| Error::Unavailable)
        } else {
            let response =
                service.apply(crate::config::record(&bytes).map_err(|_| Error::Invalid)?)?;
            if let Some(job) = service.take_exchange_job() {
                job.spawn(Arc::downgrade(&host.service));
            }
            Ok(response)
        }
    });
    match task.await {
        Ok(Ok(v)) => Json(v).into_response(),
        Ok(Err(e)) => error(e),
        Err(_) => error(Error::Unknown),
    }
}

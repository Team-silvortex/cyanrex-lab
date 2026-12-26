//! Fixed extra modules for the opt-in text host. The default shell never mounts these.
use super::{any, dispatch, Router, UiState};

pub(super) fn routes() -> Router<UiState> {
    Router::new()
        .route("/platform/ui/delivery.js", any(dispatch))
        .route("/platform/ui/delivery-contract.js", any(dispatch))
        .route("/platform/ui/task-save/taskTextHandoff.js", any(dispatch))
}

pub(super) fn asset(path: &str) -> Option<(&'static str, &'static str, &'static str)> {
    let content = match path {
        "/platform/ui/delivery.js" => include_str!("delivery.js"),
        "/platform/ui/delivery-contract.js" => include_str!("delivery-contract.js"),
        "/platform/ui/task-save/taskTextHandoff.js" => include_str!("task-save/taskTextHandoff.js"),
        _ => return None,
    };
    Some(("text/javascript; charset=utf-8", content, "script"))
}

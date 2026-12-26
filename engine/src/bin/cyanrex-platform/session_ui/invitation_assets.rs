//! This module is only exposed by the host with a named reviewer list and message ledger.
use super::{any, dispatch, Router, UiState};

const SCRIPT: &str = "/platform/ui/invitation.js";

pub(super) fn routes() -> Router<UiState> {
    Router::new().route(SCRIPT, any(dispatch))
}

pub(super) fn asset(path: &str) -> Option<(&'static str, &'static str, &'static str)> {
    (path == SCRIPT).then_some((
        "text/javascript; charset=utf-8",
        include_str!("invitation.js"),
        "script",
    ))
}

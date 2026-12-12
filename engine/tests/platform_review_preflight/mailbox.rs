//! Shared owner/reviewer list contracts. Both routes require the combined host binding.
use super::{
    fixture::Fixture,
    support::Harness,
    workflow::{command, router},
    *,
};
use axum::{body::Body, http::StatusCode as S, Router};
use cyanrex_engine::{
    platform_http::build_review_router, services::task_store::TaskContentSnapshot,
};
use serde_json::{json, Value};

pub(super) fn page(offset: u32) -> Value {
    json!({"schema_version":1,"offset":offset})
}

fn summary(grant: &Value, task: &TaskContentSnapshot, state: &str) -> Value {
    json!({
        "schema_version":1, "delegation_id":grant["delegation_id"], "delegation_revision":1,
        "task_id":task.task.reference.task_id, "task_revision":task.task.revision,
        "title":task.task.title, "review_state":state
    })
}

pub(super) fn item(grant: &Value, task: &TaskContentSnapshot, state: &str) -> Value {
    let mut row = summary(grant, task, state);
    row["owner_id"] = json!(task.task.owner.principal_id);
    row
}

pub(super) fn sent_item(
    grant: &Value,
    task: &TaskContentSnapshot,
    reviewer: ReviewParticipantRef,
    state: &str,
) -> Value {
    let mut row = summary(grant, task, state);
    row["reviewer_id"] = json!(reviewer.principal().principal_id);
    row
}

#[derive(Clone, Copy)]
pub(super) enum Mailbox {
    Inbox(usize),
    Outbox(usize),
    SelectedOutbox(usize, ReviewParticipantRef),
}
pub(super) use Mailbox::{Inbox, Outbox, SelectedOutbox};

impl Mailbox {
    pub(super) async fn check(
        self,
        h: &Harness<'_>,
        app: &Router,
        offset: u32,
        next: Option<u32>,
        items: &[Value],
    ) {
        let mut request = page(offset);
        let (actor, route) = match self {
            Inbox(actor) => (actor, "inbox"),
            Outbox(actor) => (actor, "outbox"),
            SelectedOutbox(actor, reviewer) => {
                request["reviewer_id"] = json!(reviewer.principal().principal_id);
                (actor, "outbox")
            }
        };
        let actual = h.call(app, actor, route, &request, S::OK).await;
        // Compare the entire projection, including the absence of pins, policy and opinion text.
        let expected = json!({"schema_version":1,"offset":offset,"next_offset":next,"items":items});
        assert!(
            actual == expected,
            "unexpected {route} projection at offset {offset}"
        );
    }
}

pub(super) async fn check_wire(actor: usize, route: &'static str) {
    Fixture::checked(move |f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = h.participants();
            let app = router(&h, pair).await;
            let body = page(0);
            for standalone in [
                h.router().await,
                build_review_router(h.commands(pair, f.config().origin())),
            ] {
                h.call(&standalone, actor, route, &body, S::NOT_FOUND).await;
            }
            for invalid in [
                json!({"schema_version":1}),
                json!({"offset":0}),
                json!({"schema_version":2,"offset":0}),
                json!({"schema_version":1,"offset":-4}),
                json!({"schema_version":1,"offset":"0"}),
                json!({"schema_version":1,"offset":1}),
                page(256),
                json!({"schema_version":1,"offset":0,"reviewer_id":Uuid::new_v4()}),
                json!({"schema_version":1,"offset":0,"limit":8}),
            ] {
                let req = command(&h, actor, route, &invalid);
                h.rejected(&app, req, S::BAD_REQUEST, "invalid_request")
                    .await;
            }
            let request = || command(&h, actor, route, &body);
            let mut duplicate = request();
            *duplicate.body_mut() = Body::from(r#"{"schema_version":1,"offset":0,"offset":4}"#);
            h.rejected(&app, duplicate, S::BAD_REQUEST, "invalid_request")
                .await;
            let query = command(&h, actor, &format!("{route}?offset=0"), &body);
            h.rejected(&app, query, S::BAD_REQUEST, "invalid_request")
                .await;
            let mut get = request();
            *get.method_mut() = axum::http::Method::GET;
            h.rejected(&app, get, S::METHOD_NOT_ALLOWED, "method_not_allowed")
                .await;
            for name in ["origin", "x-cyanrex-platform-request"] {
                let mut req = request();
                req.headers_mut().remove(name);
                h.rejected(&app, req, S::FORBIDDEN, "request_forbidden")
                    .await;
            }
            let mut anonymous = request();
            anonymous.headers_mut().remove("cookie");
            h.rejected(&app, anonymous, S::UNAUTHORIZED, "invalid_session")
                .await;
            h.toggle_binding().await;
            h.call(&app, actor, route, &body, S::SERVICE_UNAVAILABLE)
                .await;
            h.toggle_binding().await;
            let empty = h.call(&app, actor, route, &body, S::OK).await;
            assert!(empty == json!({"schema_version":1,"offset":0,"next_offset":null,"items":[]}));
            f.sql(&format!("DELETE FROM {}.sessions", f.source)).await;
            h.call(&app, actor, route, &body, S::UNAUTHORIZED).await;
            h.ledger_snapshot().await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

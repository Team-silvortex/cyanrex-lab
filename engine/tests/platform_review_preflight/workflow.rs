//! One explicit in-process router, two independent Sessions and distinct SQL connections.
//! The original readonly platform role never acquires the Session command role's grants.
use super::{
    fixture::{manifest, snapshot, Fixture},
    support::*,
    *,
};
use axum::{
    body::Body,
    http::{Request, StatusCode as S},
    Router,
};
use cyanrex_engine::{
    platform_host::{PlatformReviewBinding, PlatformStorageConnectionError::InvalidConfig},
    platform_http::{build_platform_review_router, build_review_router},
};
use serde_json::{json, Value};
use tower::ServiceExt;

pub(super) async fn router(h: &Harness<'_>, pair: [ReviewParticipantRef; 2]) -> Router {
    build_platform_review_router(
        h.storage().await,
        h.binding(&h.ledger, pair),
        h.commands(pair, h.f.config().origin()),
    )
    .unwrap()
}

async fn check_page(app: &Router, expected: S) {
    for path in ["/platform/reviews", "/platform/reviews/receipt"] {
        let request = Request::get(path).body(Body::empty()).unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        assert_eq!(response.status(), expected);
        assert_eq!(response.headers()["cache-control"], "no-store");
        if expected == S::OK {
            assert_eq!(
                response.headers()["content-type"],
                "text/html; charset=utf-8"
            );
            assert_eq!(response.headers()["x-frame-options"], "DENY");
        }
    }
    // These fixtures have no messaging tables or file workspace. Only a
    // composed review router may expose even the baseline receipt modules.
    for (asset, status) in [
        ("receipt-contracts.js", expected),
        ("receipt-views.js", expected),
        ("receipt-work.js", S::NOT_FOUND),
        ("receipt-thread-view.js", S::NOT_FOUND),
        ("file-panel.js", S::NOT_FOUND),
        ("receipt-center.js", S::NOT_FOUND),
        ("receipt-files.js", S::NOT_FOUND),
        ("file-jobs.js", S::NOT_FOUND),
    ] {
        let request = Request::get(format!("/platform/reviews/{asset}"))
            .header("sec-fetch-dest", "script")
            .header("sec-fetch-site", "same-origin")
            .body(Body::empty())
            .unwrap();
        let response = app.clone().oneshot(request).await.unwrap();
        assert_eq!(response.status(), status, "{asset}");
        assert_eq!(response.headers()["cache-control"], "no-store");
        if status == S::OK {
            assert_eq!(
                response.headers()["content-type"],
                "text/javascript; charset=utf-8"
            );
        }
    }
}

pub(super) fn command(h: &Harness<'_>, actor: usize, action: &str, body: &Value) -> Request<Body> {
    let mut req = h.request(actor, body);
    *req.uri_mut() = format!("/platform/v1/reviews/{action}").parse().unwrap();
    req
}

impl Harness<'_> {
    pub(super) async fn call(
        &self,
        app: &Router,
        actor: usize,
        action: &str,
        body: &Value,
        status: S,
    ) -> Value {
        self.exchange(app, command(self, actor, action, body), status)
            .await
    }
}

pub(super) fn confirm(mut body: Value) -> Value {
    body["confirm"] = json!(true);
    body
}

fn assert_error(body: Value, code: &str, outcome: &str) {
    let expected = json!({"schema_version":1,"error":{"code":code,"outcome":outcome}});
    assert!(body == expected);
}

pub(super) fn selection(opinion: &Value) -> Value {
    let mut result = json!({});
    for key in [
        "schema_version",
        "delegation_id",
        "delegation_revision",
        "task_id",
        "task_revision",
        "policy",
        "review_id",
        "review_revision",
    ] {
        assert!(!opinion[key].is_null());
        result[key] = opinion[key].clone();
    }
    result
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_workflow_approval() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let (owner, reviewer) = (1, 2);
            let app = router(&h, pair).await;
            check_page(&app, S::OK).await;
            let minutes = h.artifact(owner, b"Minutes").await;
            let task = h
                .task_manifest(
                    1,
                    owner,
                    manifest("Meeting", vec![minutes.reference.clone()]),
                )
                .await;
            let mut body = h.intent(&task).await;
            body["reviewer_id"] = json!(pair[1].principal().principal_id);
            h.post(&app, owner, &body, S::OK).await;
            let id = Uuid::new_v4();
            body["delegation_id"] = json!(id);
            // Only the original pinned revision is shared, never a newer attachment.
            h.revise(&minutes, b"Not shared").await;
            let rows = snapshot(f).await;
            let files = h.files();
            let before = h.ledger_snapshot().await;
            h.call(&app, 0, "invite", &body, S::NOT_FOUND).await;
            assert!(before == h.ledger_snapshot().await);
            let grant = h.call(&app, owner, "invite", &body, S::CREATED).await;
            assert!(
                grant == json!({"schema_version":1,"delegation_id":id,"delegation_revision":1})
            );
            let opened = h.call(&app, reviewer, "open", &grant, S::OK).await;
            assert!(
                opened["task_id"] == body["task_id"]
                    && opened["task_revision"] == body["task_revision"]
            );
            assert_eq!(opened["review_state"], "invited");
            assert!(opened["manifest"] == json!(task.manifest));
            let mut pins = body["targets"].clone();
            pins[0]["bytes_base64"] = json!("TWludXRlcw==");
            assert!(opened["inputs"] == pins);
            let mut submit = grant.clone();
            submit["verdict"] = json!("approved");
            submit["comment"] = json!("Approved the minutes");
            h.call(&app, owner, "submit", &submit, S::NOT_FOUND).await;
            let submitted = h.call(&app, reviewer, "submit", &submit, S::OK).await;
            let opinion = h.call(&app, owner, "opinion", &grant, S::OK).await;
            assert!(opinion == submitted && opinion["reviewer_id"] == body["reviewer_id"]);
            assert!(opinion["comment"] == submit["comment"] && opinion["verdict"] == "approved");
            let decision = selection(&opinion);
            h.call(&app, owner, "accept", &decision, S::BAD_REQUEST)
                .await;
            let mut stale = confirm(decision.clone());
            stale["task_revision"] = json!(2);
            h.call(&app, owner, "accept", &stale, S::NOT_FOUND).await;
            h.check_ledger([1, 1, 1, 1, 0]).await;
            let accepted = h
                .call(&app, owner, "accept", &confirm(decision.clone()), S::OK)
                .await;
            assert!(selection(&accepted) == decision && !accepted["accepted_at"].is_null());
            assert!(h.call(&app, owner, "acceptance", &decision, S::OK).await == accepted);
            let revoked = h
                .call(&app, owner, "revoke", &confirm(grant.clone()), S::OK)
                .await;
            assert!(
                revoked["delegation_id"] == id.to_string() && revoked["delegation_revision"] == 2
            );
            h.call(&app, reviewer, "open", &grant, S::NOT_FOUND).await;
            h.call(&app, owner, "acceptance", &decision, S::NOT_FOUND)
                .await;
            let after = h.check_ledger([1, 1, 2, 1, 1]).await;
            assert!(before.last() == after.last());
            assert!(snapshot(f).await == rows && h.files() == files);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_workflow_read_only() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = router(&h, h.participants()).await;
            let task = h.task(1, 0, "Agenda").await;
            let mut body = h.intent(&task).await;
            h.post(&app, 0, &body, S::OK).await;

            // A previous positive observation cannot be exchanged for a grant.
            body["delegation_id"] = json!(Uuid::new_v4());
            h.toggle_binding().await;
            let before = h.ledger_snapshot().await;
            let result = h
                .call(&app, 0, "share", &body, S::SERVICE_UNAVAILABLE)
                .await;
            assert_error(result, "service_unavailable", "unconfirmed");
            assert!(h.ledger_snapshot().await == before);
            h.toggle_binding().await;
            let mut expired = body.clone();
            expired["delegation_id"] = json!(Uuid::new_v4());
            expired["validity"] = json!({"not_before":10,"expires_at":20});
            h.call(&app, 0, "invite", &expired, S::NOT_FOUND).await;
            h.ledger_snapshot().await;
            body["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 0, "share", &body, S::CREATED).await;
            let opened = h.call(&app, 1, "open", &grant, S::OK).await;
            assert!(opened["review_state"] == "read_only" && opened["inputs"] == json!([]));
            let mut submit = grant.clone();
            submit["verdict"] = json!("approved");
            submit["comment"] = json!("");
            h.call(&app, 1, "submit", &submit, S::NOT_FOUND).await;
            h.check_ledger([1, 1, 1, 0, 0]).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_workflow_binding() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = h.participants();
            let state = h.commands(pair, f.config().origin());
            check_page(&h.router().await, S::NOT_FOUND).await;
            check_page(&build_review_router(state.clone()), S::NOT_FOUND).await;
            let binding = || h.binding(&h.ledger, pair);
            let other = h.commands(pair, "https://elsewhere.example");
            assert!(matches!(
                build_platform_review_router(h.storage().await, binding(), other),
                Err(InvalidConfig)
            ));
            for i in [0, 1] {
                let mut other = pair;
                other[i] = ReviewParticipantRef::new(
                    pair[i].principal(),
                    Uuid::new_v4().try_into().unwrap(),
                );
                let command = h.commands(other, f.config().origin());
                assert!(matches!(
                    build_platform_review_router(h.storage().await, binding(), command),
                    Err(InvalidConfig)
                ));
            }
            let reversed = h.commands([pair[1], pair[0]], f.config().origin());
            assert!(matches!(
                build_platform_review_router(h.storage().await, binding(), reversed),
                Err(InvalidConfig)
            ));
            for pins in h.ledger.contract_mismatches() {
                assert!(matches!(
                    build_platform_review_router(
                        h.storage().await,
                        h.binding(&pins, pair),
                        state.clone()
                    ),
                    Err(InvalidConfig)
                ));
            }
            let mut wrong_origins = h.origins.clone();
            wrong_origins.artifact_relations[0] = u32::MAX;
            let mut wrong_policy = policy();
            wrong_policy.version = 2.try_into().unwrap();
            for (origins, policy) in [
                (wrong_origins.mapping(true), policy()),
                (h.origins.mapping(true), wrong_policy),
            ] {
                let changed = PlatformReviewBinding::new(
                    h.ledger.expectation(),
                    origins,
                    policy,
                    pair[0],
                    pair[1],
                )
                .unwrap();
                assert!(matches!(
                    build_platform_review_router(h.storage().await, changed, state.clone()),
                    Err(InvalidConfig)
                ));
            }
            // Commands must honor the original physical pins even with no preflight request.
            let mut body = h.intent(&h.task(1, 0, "Agenda").await).await;
            let before = h.ledger_snapshot().await;
            for pins in h.ledger.physical_mismatches() {
                let app = build_platform_review_router(
                    h.storage().await,
                    h.binding(&pins, pair),
                    state.clone(),
                )
                .unwrap();
                body["delegation_id"] = json!(Uuid::new_v4());
                let response = h
                    .call(&app, 0, "share", &body, S::SERVICE_UNAVAILABLE)
                    .await;
                assert_error(response, "service_unavailable", "unconfirmed");
                assert!(before == h.ledger_snapshot().await);
            }
            drop(state);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_workflow_capacity() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = router(&h, h.participants()).await;
            let body = h.intent(&h.task(1, 0, "Minutes").await).await;
            let mut issue = body.clone();
            issue["delegation_id"] = json!(Uuid::new_v4());
            let mut held = Vec::new();
            for _ in 0..4 {
                let response = app.clone().oneshot(h.request(0, &body)).await.unwrap();
                assert_eq!(response.status(), S::OK);
                held.push(response);
            }
            h.rejected(
                &app,
                command(&h, 0, "invite", &issue),
                S::SERVICE_UNAVAILABLE,
                "capacity_exhausted",
            )
            .await;
            for (actor, route) in [(1, "inbox"), (0, "outbox")] {
                h.rejected(
                    &app,
                    command(&h, actor, route, &json!({"schema_version":1,"offset":0})),
                    S::SERVICE_UNAVAILABLE,
                    "capacity_exhausted",
                )
                .await;
            }
            drop(held.pop().unwrap());
            let grant = app
                .clone()
                .oneshot(command(&h, 0, "share", &issue))
                .await
                .unwrap();
            assert_eq!(grant.status(), S::CREATED);
            let busy = h
                .exchange(&app, h.request(0, &body), S::SERVICE_UNAVAILABLE)
                .await;
            assert_error(busy, "capacity_exhausted", "not_attempted");
            // Dropping an unconsumed response frees the slot but cannot undo the command.
            drop(grant);
            let eligible = h.exchange(&app, h.request(0, &body), S::OK).await;
            assert!(eligible["eligible"] == true);
            h.check_ledger([1, 1, 1, 0, 0]).await;
            drop((held, app));
            h.finish().await;
        })
    })
    .await;
}

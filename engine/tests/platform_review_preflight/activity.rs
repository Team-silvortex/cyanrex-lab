//! The activity view is read through the combined router and the participant's own Session.
use super::{
    fixture::{manifest, snapshot, within, Fixture},
    mailbox::{item, sent_item},
    query, schema,
    support::{ordinary_members, Harness, LEDGER},
    workflow::{command, confirm, router, selection},
    ReviewParticipantRef as Member, Row, Uuid,
};
use axum::{body::Body, http::StatusCode as S, Router};
use cyanrex_engine::{
    platform_host::PlatformReviewRoster, platform_http::build_review_router,
    services::task_store::TaskContentStore,
};
use serde_json::{json, Value};

fn request(side: &str, offset: u32) -> Value {
    json!({"schema_version":1,"box":side,"offset":offset})
}

fn selected(mut body: Value, reviewer: Member) -> Value {
    body["reviewer_id"] = json!(reviewer.principal().principal_id);
    body
}

async fn check(
    h: &Harness<'_>,
    app: &Router,
    actor: usize,
    body: &Value,
    next: Option<u32>,
    items: &[Value],
) {
    let actual = h.call(app, actor, "activity", body, S::OK).await;
    let expected = json!({
        "schema_version":1, "box":body["box"], "offset":body["offset"],
        "next_offset":next, "items":items
    });
    // Compare all fields, including absent private data. Do not print the response on failure.
    assert!(actual == expected, "unexpected activity projection");
}

// Get the exact persisted seconds from the independent fixture connection. PostgreSQL
// formats UTC here so a shared serialization mistake cannot make the assertion pass.
async fn stamps(h: &Harness<'_>, grant: &Value) -> Value {
    let id: Uuid = serde_json::from_value(grant["delegation_id"].clone()).unwrap();
    let row = query(&format!(
        r#"SELECT
          to_char(to_timestamp(d.issued_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          to_char(to_timestamp(r.recorded_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          to_char(to_timestamp(a.accepted_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
          to_char(to_timestamp(d.revoked_at) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
          FROM {LEDGER}.collaboration_review_delegations d
          LEFT JOIN {LEDGER}.collaboration_delegated_reviews r USING (delegation_id)
          LEFT JOIN {LEDGER}.collaboration_task_acceptances a USING (delegation_id)
          WHERE d.delegation_id=$1"#
    ))
    .bind(id)
    .fetch_one(h.f.owner())
    .await
    .unwrap();
    json!({
        "issued_at":row.get::<String,_>(0),
        "reviewed_at":row.get::<Option<String>,_>(1),
        "accepted_at":row.get::<Option<String>,_>(2),
        "revoked_at":row.get::<Option<String>,_>(3)
    })
}

fn active(entry: Value, times: &Value) -> Value {
    let accepted = if entry["review_state"] == "accepted" {
        &times["accepted_at"]
    } else {
        &Value::Null
    };
    json!({"kind":"active","entry":entry,"issued_at":times["issued_at"],
        "reviewed_at":times["reviewed_at"],"accepted_at":accepted})
}

fn revoked(grant: &Value, reviewer: Member, times: &Value) -> Value {
    json!({"kind":"revoked","delegation_id":grant["delegation_id"],"delegation_revision":2,
        "reviewer_id":reviewer.principal().principal_id,
        "issued_at":times["issued_at"],"revoked_at":times["revoked_at"]})
}

async fn next_second(f: &Fixture) {
    within(
        query(
            "SELECT pg_sleep_until(date_trunc('second', clock_timestamp()) + interval '1 second')",
        )
        .execute(f.owner()),
    )
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_activity_timeline() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let app = router(&h, pair).await;
            let (owner, reviewer) = (1, 2);
            let peer = pair[1];
            let incoming = request("inbox", 0);
            let outgoing = request("outbox", 0);
            let note = h.artifact(owner, b"Private attachment").await;
            let task = h
                .task_manifest(1, owner, manifest("Minutes", vec![note.reference]))
                .await;
            let rows = snapshot(f).await;
            let files = h.files();
            let mut body = selected(h.intent(&task).await, peer);
            body["delegation_id"] = json!(Uuid::from_u128(9902));
            let first = h.call(&app, owner, "invite", &body, S::CREATED).await;
            let issued = stamps(&h, &first).await;
            let received = |state, times: &Value| active(item(&first, &task, state), times);
            let sent = |state, times: &Value| active(sent_item(&first, &task, peer, state), times);
            check(
                &h,
                &app,
                reviewer,
                &incoming,
                None,
                &[received("invited", &issued)],
            )
            .await;
            check(
                &h,
                &app,
                owner,
                &outgoing,
                None,
                &[sent("invited", &issued)],
            )
            .await;

            next_second(f).await;
            let mut edit = first.clone();
            edit["verdict"] = json!("approved");
            edit["comment"] = json!("Private opinion");
            let opinion = h.call(&app, reviewer, "submit", &edit, S::OK).await;
            let reviewed = stamps(&h, &first).await;
            check(
                &h,
                &app,
                owner,
                &outgoing,
                None,
                &[sent("approved", &reviewed)],
            )
            .await;

            // This second share wins ties by ID. Later acceptance must promote the first
            // invitation on the owner's view only. The reviewer must see no reordering.
            body["delegation_id"] = json!(Uuid::from_u128(9901));
            let second = h.call(&app, owner, "share", &body, S::CREATED).await;
            let read_only = stamps(&h, &second).await;
            let shared = active(sent_item(&second, &task, peer, "read_only"), &read_only);
            let inbox = active(item(&second, &task, "read_only"), &read_only);
            let before = [inbox.clone(), received("submitted", &reviewed)];
            check(&h, &app, reviewer, &incoming, None, &before).await;
            check(
                &h,
                &app,
                owner,
                &outgoing,
                None,
                &[shared.clone(), sent("approved", &reviewed)],
            )
            .await;
            next_second(f).await;
            let decision = selection(&opinion);
            let acceptance = h
                .call(&app, owner, "accept", &confirm(decision.clone()), S::OK)
                .await;
            let accepted = stamps(&h, &first).await;
            assert!(accepted["accepted_at"] == acceptance["accepted_at"]);
            check(
                &h,
                &app,
                owner,
                &outgoing,
                None,
                &[sent("accepted", &accepted), shared.clone()],
            )
            .await;
            check(&h, &app, reviewer, &incoming, None, &before).await;

            next_second(f).await;
            h.call(&app, owner, "revoke", &confirm(first.clone()), S::OK)
                .await;
            let ledger = h.check_ledger([1, 2, 3, 1, 1]).await;
            let end = revoked(&first, peer, &stamps(&h, &first).await);
            check(&h, &app, owner, &outgoing, None, &[end, shared]).await;
            check(&h, &app, reviewer, &incoming, None, &[inbox]).await;
            h.call(&app, reviewer, "open", &first, S::NOT_FOUND).await;
            h.call(&app, owner, "opinion", &first, S::NOT_FOUND).await;
            h.call(&app, owner, "acceptance", &decision, S::NOT_FOUND)
                .await;
            assert!(h.check_ledger([1, 2, 3, 1, 1]).await == ledger);
            assert!(snapshot(f).await == rows && h.files() == files);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_activity_roster() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let owner = h.participants()[0];
            let [first, second] = ordinary_members(&h).await;
            let roster = |peer| {
                PlatformReviewRoster::new(owner, vec![(peer, "One".into()), (second, "Two".into())])
                    .unwrap()
            };
            let app = h.roster_router(roster(first)).await;
            let incoming = request("inbox", 0);
            let outgoing = request("outbox", 0);
            let sent = selected(outgoing.clone(), first);
            let other = selected(outgoing.clone(), second);
            for invalid in [outgoing.clone(), selected(incoming.clone(), first)] {
                h.rejected(
                    &app,
                    command(&h, 0, "activity", &invalid),
                    S::BAD_REQUEST,
                    "invalid_request",
                )
                .await;
            }
            let task = h.task(1, 0, "Review").await;
            let mut body = selected(h.intent(&task).await, first);
            body["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 0, "invite", &body, S::CREATED).await;
            let mut edit = grant.clone();
            edit["verdict"] = json!("changes_requested");
            edit["comment"] = json!("For the owner only");
            h.call(&app, 1, "submit", &edit, S::OK).await;
            let times = stamps(&h, &grant).await;
            let inbox_row = active(item(&grant, &task, "submitted"), &times);
            let outbox_row = active(sent_item(&grant, &task, first, "changes_requested"), &times);
            check(&h, &app, 1, &incoming, None, &[inbox_row]).await;
            check(&h, &app, 0, &sent, None, &[outbox_row]).await;
            check(&h, &app, 2, &incoming, None, &[]).await;
            check(&h, &app, 0, &other, None, &[]).await;
            for actor in [1, 2] {
                h.call(&app, actor, "activity", &sent, S::NOT_FOUND).await;
            }
            h.call(&app, 0, "activity", &incoming, S::NOT_FOUND).await;

            h.call(&app, 0, "revoke", &confirm(grant.clone()), S::OK)
                .await;
            let ledger = h.check_ledger([1, 1, 2, 1, 0]).await;
            let end = revoked(&grant, first, &stamps(&h, &grant).await);
            check(&h, &app, 0, &sent, None, &[end]).await;
            check(&h, &app, 0, &other, None, &[]).await;
            check(&h, &app, 1, &incoming, None, &[]).await;
            check(&h, &app, 2, &incoming, None, &[]).await;

            // Even redacted revocation metadata requires the same retained pair.
            let changed = Member::new(first.principal(), Uuid::new_v4().try_into().unwrap());
            let rebound = h.roster_router(roster(changed)).await;
            check(&h, &rebound, 0, &sent, None, &[]).await;
            h.call(&rebound, 1, "activity", &incoming, S::NOT_FOUND)
                .await;
            let reduced = h
                .roster_router(
                    PlatformReviewRoster::new(owner, vec![(second, "Two".into())]).unwrap(),
                )
                .await;
            h.call(&reduced, 0, "activity", &sent, S::NOT_FOUND).await;
            h.call(&reduced, 1, "activity", &incoming, S::NOT_FOUND)
                .await;
            h.suspend(1).await;
            check(&h, &app, 0, &sent, None, &[]).await;
            f.sql(&format!("DELETE FROM {}.sessions", f.source)).await;
            h.call(&app, 0, "activity", &sent, S::UNAUTHORIZED).await;
            h.call(&app, 2, "activity", &incoming, S::UNAUTHORIZED)
                .await;
            assert!(h.check_ledger([1, 1, 2, 1, 0]).await == ledger);
            drop((app, reduced, rebound));
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_activity_wire() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = h.participants();
            let app = router(&h, pair).await;
            let sent = request("outbox", 0);
            for standalone in [
                h.router().await,
                build_review_router(h.commands(pair, f.config().origin())),
            ] {
                h.call(&standalone, 0, "activity", &sent, S::NOT_FOUND)
                    .await;
            }
            for invalid in [
                json!({"schema_version":1,"offset":0}),
                json!({"schema_version":1,"box":"inbox"}),
                json!({"schema_version":2,"box":"outbox","offset":0}),
                json!({"schema_version":1,"box":"outbox","offset":0,"reviewer_id":null}),
                json!({"schema_version":1,"box":"outbox","offset":0,"limit":8}),
                request("outbox", 1),
                request("inbox", 256),
                request("all", 0),
                selected(sent.clone(), pair[1]),
                selected(request("inbox", 0), pair[1]),
            ] {
                h.rejected(
                    &app,
                    command(&h, 0, "activity", &invalid),
                    S::BAD_REQUEST,
                    "invalid_request",
                )
                .await;
            }
            let req = || command(&h, 0, "activity", &sent);
            let mut duplicate = req();
            *duplicate.body_mut() =
                Body::from(r#"{"schema_version":1,"box":"inbox","box":"outbox","offset":0}"#);
            h.rejected(&app, duplicate, S::BAD_REQUEST, "invalid_request")
                .await;
            h.rejected(
                &app,
                command(&h, 0, "activity?q=1", &sent),
                S::BAD_REQUEST,
                "invalid_request",
            )
            .await;
            let mut get = req();
            *get.method_mut() = axum::http::Method::GET;
            h.rejected(&app, get, S::METHOD_NOT_ALLOWED, "method_not_allowed")
                .await;
            for name in ["origin", "x-cyanrex-platform-request"] {
                let mut missing = req();
                missing.headers_mut().remove(name);
                h.rejected(&app, missing, S::FORBIDDEN, "request_forbidden")
                    .await;
            }
            let mut anonymous = req();
            anonymous.headers_mut().remove("cookie");
            h.rejected(&app, anonymous, S::UNAUTHORIZED, "invalid_session")
                .await;
            h.toggle_binding().await;
            h.call(&app, 0, "activity", &sent, S::SERVICE_UNAVAILABLE)
                .await;
            h.toggle_binding().await;
            check(&h, &app, 0, &sent, None, &[]).await;

            // Newer grants use smaller IDs. The order is deterministic even across a clock tick.
            let mut tasks = Vec::new();
            let mut outgoing = Vec::new();
            let mut incoming = Vec::new();
            for i in 1..=5 {
                let task = h.task(i, 0, &format!("Draft {i}")).await;
                let mut body = h.intent(&task).await;
                body["delegation_id"] = json!(Uuid::from_u128(9800 - i));
                let grant = h.call(&app, 0, "share", &body, S::CREATED).await;
                let times = stamps(&h, &grant).await;
                outgoing.insert(
                    0,
                    active(sent_item(&grant, &task, pair[1], "read_only"), &times),
                );
                incoming.insert(0, active(item(&grant, &task, "read_only"), &times));
                tasks.push(task.task);
            }
            let ledger = h.check_ledger([1, 5, 5, 0, 0]).await;
            for (actor, side, expected) in [(0, "outbox", &outgoing), (1, "inbox", &incoming)] {
                check(&h, &app, actor, &request(side, 0), Some(4), &expected[..4]).await;
                check(&h, &app, actor, &request(side, 4), None, &expected[4..]).await;
                check(&h, &app, actor, &request(side, 252), None, &[]).await;
            }
            // Replacing the first four visible revisions must leave a sparse first page.
            schema::path(f, &f.task).await;
            let store = TaskContentStore::new(f.owner().clone(), f.config().scope());
            for task in &tasks[1..] {
                store
                    .replace(
                        task.reference,
                        task.owner,
                        task.revision,
                        manifest("Replacement", vec![]),
                    )
                    .await
                    .unwrap();
            }
            schema::path(f, &f.source).await;
            for (actor, side, expected) in [(0, "outbox", &outgoing), (1, "inbox", &incoming)] {
                check(&h, &app, actor, &request(side, 0), Some(4), &[]).await;
                check(&h, &app, actor, &request(side, 4), None, &expected[4..]).await;
            }
            assert!(h.check_ledger([1, 5, 5, 0, 0]).await == ledger);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

//! A share and its one submitted opinion have independent, participant-private read markers.
//! Provision the optional table as the fixture owner only. Never pass a marker from the browser.
use super::{
    fixture::{manifest, snapshot, Fixture},
    mailbox::{item, sent_item},
    query, schema,
    support::{ordinary_members, provision_reads as provision, Harness, LEDGER},
    workflow::{command, confirm, router, selection},
    ReviewParticipantRef as Member, Row, Uuid,
};
use axum::{body::Body, http::StatusCode as S, Router};
use cyanrex_engine::{
    platform_host::PlatformReviewRoster,
    platform_http::{build_platform_review_router, build_review_router},
    services::task_store::TaskContentStore,
};
use serde_json::{json, Value};

const TABLE: &str = "collaboration_review_thread_reads";

async fn enabled(h: &Harness<'_>, pair: [Member; 2], table: u32) -> Router {
    build_platform_review_router(
        h.storage().await,
        h.binding(&h.ledger, pair),
        h.commands(pair, h.f.config().origin())
            .with_activity_threads(table)
            .unwrap(),
    )
    .unwrap()
}

async fn listed(h: &Harness<'_>, peers: Vec<Member>, table: u32) -> Router {
    let roster = PlatformReviewRoster::new(
        h.participants()[0],
        peers
            .into_iter()
            .enumerate()
            .map(|(i, peer)| (peer, format!("Peer {i}")))
            .collect(),
    )
    .unwrap();
    build_platform_review_router(
        h.storage().await,
        h.roster_binding(roster.clone()),
        h.roster_commands(roster)
            .with_activity_threads(table)
            .unwrap(),
    )
    .unwrap()
}

// Independent of the HTTP projection. Every persisted key must name the original installation
// and exact account. The cardinality check also rules out writes on a different delegation.
async fn markers(f: &Fixture, grant: &Value, members: &[Member]) {
    let rows = query(&format!(
        "SELECT r.actor_id, r.actor_account_id, r.delegation_id, r.installation_id = s.installation_id
         FROM {LEDGER}.{TABLE} r CROSS JOIN {LEDGER}.collaboration_review_delegation_schema s"
    ))
    .fetch_all(f.owner())
    .await
    .unwrap();
    assert_eq!(rows.len(), members.len());
    for member in members {
        assert!(rows.iter().any(|row| {
            row.get::<Uuid, _>(0) == member.principal().principal_id.as_uuid()
                && row.get::<Uuid, _>(1) == member.account_id().as_uuid()
                && json!(row.get::<Uuid, _>(2)) == grant["delegation_id"]
                && row.get::<bool, _>(3)
        }));
    }
}

fn lookup(grant: &Value, side: &str) -> Value {
    let mut body = grant.clone();
    body["box"] = json!(side);
    body
}

fn mark(thread: &Value) -> Value {
    let mut body = confirm(thread.clone());
    body["message"] = json!(if thread["box"] == "inbox" {
        "share"
    } else {
        "review"
    });
    body
}

fn page(side: &str) -> Value {
    json!({"schema_version":1, "box":side, "offset":0})
}

// Check both the exact thread and its activity summary. Only timestamps can vary by run.
async fn view(
    h: &Harness<'_>,
    app: &Router,
    actor: usize,
    request: &Value,
    entry: &Value,
    unread: bool,
) -> Value {
    let thread = h.call(app, actor, "thread", request, S::OK).await;
    let current = &thread["item"];
    let state = &entry["review_state"];
    assert!(current["issued_at"].is_string());
    if state == "invited" || state == "read_only" {
        assert!(current["reviewed_at"].is_null());
    } else {
        assert!(current["reviewed_at"].is_string());
    }
    if state == "accepted" {
        assert!(current["accepted_at"].is_string());
    } else {
        assert!(current["accepted_at"].is_null());
    }
    assert!(
        thread
            == json!({
                "schema_version":1, "box":request["box"],
                "item":{"kind":"active","entry":entry,"issued_at":current["issued_at"],
                    "reviewed_at":current["reviewed_at"],"accepted_at":current["accepted_at"],
                    "unread":unread}
            })
    );
    let list = page(request["box"].as_str().unwrap());
    let feed = h.call(app, actor, "activity", &list, S::OK).await;
    assert!(
        feed == json!({"schema_version":1,"box":request["box"],"offset":0,
        "next_offset":null,"items":[current]})
    );
    thread
}

async fn absent(h: &Harness<'_>, app: &Router, actor: usize, request: &Value) {
    for (path, body) in [("thread", request.clone()), ("mark-read", mark(request))] {
        h.call(app, actor, path, &body, S::NOT_FOUND).await;
    }
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_threads_persistence() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let reviewer = pair[1];
            let table = provision(f).await;
            let app = enabled(&h, pair, table).await;
            let task = h.task(1, 1, "Meeting").await;
            let mut issue = h.intent(&task).await;
            issue["reviewer_id"] = json!(reviewer.principal().principal_id);
            issue["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 1, "invite", &issue, S::CREATED).await;
            let received = lookup(&grant, "inbox");
            let sent = lookup(&grant, "outbox");
            let rows = snapshot(f).await;
            let ledger = h.check_ledger([1, 1, 1, 1, 0]).await;
            let invitation = item(&grant, &task, "invited");
            let mut seen = view(&h, &app, 2, &received, &invitation, true).await;
            let waiting = sent_item(&grant, &task, reviewer, "invited");
            view(&h, &app, 1, &sent, &waiting, false).await;
            // The author cannot acknowledge a future review by marking the invitation.
            h.call(&app, 1, "mark-read", &mark(&sent), S::NOT_FOUND)
                .await;
            markers(f, &grant, &[]).await;
            let read = mark(&received);
            // Overlap HTTP calls. The fixture's single command connection serializes the SQL.
            let (a, b) = tokio::join!(
                h.call(&app, 2, "mark-read", &read, S::OK),
                h.call(&app, 2, "mark-read", &read, S::OK)
            );
            seen["item"]["unread"] = json!(false);
            assert!(a == seen && b == seen);
            markers(f, &grant, &[reviewer]).await;
            assert!(h.check_ledger([1, 1, 1, 1, 0]).await == ledger);
            drop(app);

            // Force a new database connection as well as a new command router. The
            // original source is still selected, with the same independent Sessions.
            f.owner().acquire().await.unwrap().close().await.unwrap();
            schema::path(f, &f.source).await;
            let app = enabled(&h, pair, table).await;
            assert!(view(&h, &app, 2, &received, &invitation, false).await == seen);
            let mut reply = grant.clone();
            reply["verdict"] = json!("approved");
            reply["comment"] = json!("Only in the opinion");
            let opinion = h.call(&app, 2, "submit", &reply, S::OK).await;
            let submitted = item(&grant, &task, "submitted");
            let prior = view(&h, &app, 2, &received, &submitted, false).await;
            let approved = sent_item(&grant, &task, reviewer, "approved");
            view(&h, &app, 1, &sent, &approved, true).await;
            h.call(&app, 1, "accept", &confirm(selection(&opinion)), S::OK)
                .await;
            let accepted = sent_item(&grant, &task, reviewer, "accepted");
            let mut expected = view(&h, &app, 1, &sent, &accepted, true).await;
            markers(f, &grant, &[reviewer]).await;
            let ledger = h.check_ledger([1, 1, 1, 1, 1]).await;
            expected["item"]["unread"] = json!(false);
            assert!(h.call(&app, 1, "mark-read", &mark(&sent), S::OK).await == expected);
            drop(app);
            let app = enabled(&h, pair, table).await;
            assert!(view(&h, &app, 1, &sent, &accepted, false).await == expected);
            assert!(view(&h, &app, 2, &received, &submitted, false).await == prior);
            markers(f, &grant, &pair).await;
            assert!(h.check_ledger([1, 1, 1, 1, 1]).await == ledger);
            h.call(&app, 1, "revoke", &confirm(grant.clone()), S::OK)
                .await;
            absent(&h, &app, 2, &received).await;
            absent(&h, &app, 1, &sent).await;
            let after = h.call(&app, 1, "activity", &page("outbox"), S::OK).await;
            let end = &after["items"][0];
            assert!(
                end["kind"] == "revoked"
                    && end.get("unread").is_none()
                    && end.get("entry").is_none()
            );
            let after = h.call(&app, 2, "activity", &page("inbox"), S::OK).await;
            assert!(after["items"] == json!([]));
            markers(f, &grant, &pair).await;
            assert!(snapshot(f).await == rows);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_threads_roster() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let [one, two] = ordinary_members(&h).await;
            let table = provision(f).await;
            let app = listed(&h, vec![one, two], table).await;
            let task = h.task(1, 0, "Shared document").await;
            let mut issue = h.intent(&task).await;
            issue["delegation_id"] = json!(Uuid::new_v4());
            let first = h.call(&app, 0, "share", &issue, S::CREATED).await;
            issue["delegation_id"] = json!(Uuid::new_v4());
            issue["reviewer_id"] = json!(two.principal().principal_id);
            let second = h.call(&app, 0, "share", &issue, S::CREATED).await;
            let left = lookup(&first, "inbox");
            let right = lookup(&second, "inbox");
            let sent = lookup(&first, "outbox");
            absent(&h, &app, 0, &left).await;
            absent(&h, &app, 1, &sent).await;
            absent(&h, &app, 1, &right).await;
            absent(&h, &app, 2, &left).await;
            markers(f, &first, &[]).await;

            h.call(&app, 1, "mark-read", &mark(&left), S::OK).await;
            let entry = item(&first, &task, "read_only");
            view(&h, &app, 1, &left, &entry, false).await;
            let other = item(&second, &task, "read_only");
            view(&h, &app, 2, &right, &other, true).await;
            let changed = Member::new(one.principal(), Uuid::new_v4().try_into().unwrap());
            for peers in [vec![changed, two], vec![two]] {
                let narrowed = listed(&h, peers, table).await;
                absent(&h, &narrowed, 0, &sent).await;
                absent(&h, &narrowed, 1, &left).await;
                view(&h, &narrowed, 2, &right, &other, true).await;
            }
            // Reissuing the same revision to the same person starts a different thread.
            issue["reviewer_id"] = json!(one.principal().principal_id);
            issue["delegation_id"] = json!(Uuid::new_v4());
            let third = h.call(&app, 0, "share", &issue, S::CREATED).await;
            let fresh = lookup(&third, "inbox");
            let result = h.call(&app, 1, "thread", &fresh, S::OK).await;
            assert!(result["item"]["unread"] == true);
            h.suspend(1).await;
            absent(&h, &app, 0, &sent).await;
            view(&h, &app, 2, &right, &other, true).await;

            // A stale Task cannot be used to acknowledge the old revision.
            schema::path(f, &f.task).await;
            TaskContentStore::new(f.owner().clone(), f.config().scope())
                .replace(
                    task.task.reference,
                    task.task.owner,
                    task.task.revision,
                    manifest("Replacement", vec![]),
                )
                .await
                .unwrap();
            schema::path(f, &f.source).await;
            absent(&h, &app, 2, &right).await;
            absent(&h, &app, 0, &lookup(&second, "outbox")).await;
            markers(f, &first, &[one]).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_threads_wire() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = h.participants();
            let old = router(&h, pair).await;
            let task = h.task(1, 0, "Pre-existing share").await;
            let mut issue = h.intent(&task).await;
            issue["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&old, 0, "share", &issue, S::CREATED).await;
            let request = lookup(&grant, "inbox");
            let read = mark(&request);
            let before = h.call(&old, 1, "activity", &page("inbox"), S::OK).await;
            assert!(before["items"][0].get("unread").is_none());
            let table = provision(f).await;
            let direct = build_review_router(
                h.commands(pair, f.config().origin())
                    .with_activity_threads(table)
                    .unwrap(),
            );
            absent(&h, &direct, 1, &request).await;
            absent(&h, &old, 1, &request).await;
            let app = enabled(&h, pair, table).await;
            for (path, body) in [("thread", &request), ("mark-read", &read)] {
                for (key, value) in [
                    ("schema_version", json!(2)),
                    ("box", json!("both")),
                    ("reviewer_id", json!(pair[1].principal().principal_id)),
                    ("actor_id", json!(pair[1].principal().principal_id)),
                    ("unread", json!(false)),
                    ("delegation_id", Value::Null),
                    ("delegation_revision", json!(2)),
                    ("message", Value::Null),
                    ("confirm", Value::Null),
                ] {
                    let mut invalid = body.clone();
                    invalid[key] = value;
                    h.call(&app, 1, path, &invalid, S::BAD_REQUEST).await;
                }
                let req = || command(&h, 1, path, body);
                let extra = command(&h, 1, &format!("{path}?box=inbox"), body);
                h.exchange(&app, extra, S::BAD_REQUEST).await;
                let mut duplicate = req();
                *duplicate.body_mut() =
                    Body::from(format!(r#"{{"box":"inbox",{}"#, &body.to_string()[1..]));
                h.exchange(&app, duplicate, S::BAD_REQUEST).await;
                let mut get = req();
                *get.method_mut() = axum::http::Method::GET;
                h.exchange(&app, get, S::METHOD_NOT_ALLOWED).await;
                let mut anonymous = req();
                anonymous.headers_mut().remove("cookie");
                h.exchange(&app, anonymous, S::UNAUTHORIZED).await;
                for name in ["origin", "x-cyanrex-platform-request"] {
                    let mut missing = req();
                    missing.headers_mut().remove(name);
                    h.exchange(&app, missing, S::FORBIDDEN).await;
                }
            }
            h.call(&app, 1, "thread", &read, S::BAD_REQUEST).await;
            for invalid in [
                request.clone(),
                confirm(request.clone()),
                {
                    let mut row = read.clone();
                    row["confirm"] = json!(false);
                    row
                },
                {
                    let mut row = read.clone();
                    row["message"] = json!("review");
                    row
                },
            ] {
                h.call(&app, 1, "mark-read", &invalid, S::BAD_REQUEST).await;
            }
            let entry = item(&grant, &task, "read_only");
            view(&h, &app, 1, &request, &entry, true).await;
            markers(f, &grant, &[]).await;
            // A mismatched ledger binding cannot acknowledge another installation's share.
            h.toggle_binding().await;
            h.call(&app, 1, "mark-read", &read, S::SERVICE_UNAVAILABLE)
                .await;
            h.toggle_binding().await;
            markers(f, &grant, &[]).await;
            h.call(&app, 1, "mark-read", &read, S::OK).await;
            markers(f, &grant, &[pair[1]]).await;
            assert!(before == h.call(&old, 1, "activity", &page("inbox"), S::OK).await);

            // Recreating an empty table with the same name must not silently reset progress.
            f.sql(&format!(
                "ALTER TABLE {LEDGER}.{TABLE} RENAME TO original_thread_reads"
            ))
            .await;
            assert_ne!(provision(f).await, table);
            for (path, body) in [
                ("thread", request),
                ("mark-read", read),
                ("activity", page("inbox")),
            ] {
                h.call(&app, 1, path, &body, S::SERVICE_UNAVAILABLE).await;
            }
            markers(f, &grant, &[]).await;
            assert!(before == h.call(&old, 1, "activity", &page("inbox"), S::OK).await);
            drop((app, old, direct));
            h.finish().await;
        })
    })
    .await;
}

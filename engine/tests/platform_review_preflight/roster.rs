//! One owner, two independent ordinary-member Sessions, one retained ledger.
use super::{
    fixture::{manifest, snapshot, Fixture},
    mailbox::{item, page, sent_item, Inbox, SelectedOutbox},
    support::{ordinary_members, Harness},
    workflow::{command, confirm, router, selection},
    ReviewParticipantRef as Member, Uuid,
};
use axum::{
    body::{to_bytes, Body},
    http::{Request, StatusCode as S},
    Router,
};
use cyanrex_engine::{
    platform_host::{
        PlatformReviewRoster as Roster, PlatformStorageConnectionError::InvalidConfig,
    },
    platform_http::{build_platform_review_router, build_review_router},
};
use serde_json::{json, Value};
use tower::ServiceExt;

fn roster(owner: Member, [first, second]: [Member; 2]) -> Roster {
    Roster::new(
        owner,
        vec![(second, "Zeta".into()), (first, "Alpha".into())],
    )
    .unwrap()
}

fn for_member(mut body: Value, member: Member) -> Value {
    body["reviewer_id"] = json!(member.principal().principal_id);
    body
}

async fn check_list(h: &Harness<'_>, app: &Router, members: &[(Member, &str)]) {
    let list = h
        .call(app, 0, "reviewers", &json!({"schema_version":1}), S::OK)
        .await;
    let reviewers: Vec<_> = members
        .iter()
        .map(|(member, label)| json!({"reviewer_id":member.principal().principal_id,"label":label}))
        .collect();
    assert!(list == json!({"schema_version":1,"reviewers":reviewers}));
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_roster_decisions() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let members = ordinary_members(&h).await;
            let app = h.roster_router(roster(h.participants()[0], members)).await;
            let note = h.artifact(0, b"Private minutes").await;
            let task = h
                .task_manifest(1, 0, manifest("Meeting", vec![note.reference]))
                .await;
            let body = h.intent(&task).await;
            let rows = snapshot(f).await;
            let files = h.files();
            for reviewer in members {
                h.post(&app, 0, &for_member(body.clone(), reviewer), S::OK)
                    .await;
            }
            let mut grants = Vec::new();
            for reviewer in members {
                let mut issue = for_member(body.clone(), reviewer);
                issue["delegation_id"] = json!(Uuid::new_v4());
                grants.push(h.call(&app, 0, "invite", &issue, S::CREATED).await);
            }
            let mut decisions = Vec::new();
            for (i, (reviewer, grant)) in members.into_iter().zip(&grants).enumerate() {
                let (actor, other) = (i + 1, 2 - i);
                Inbox(actor)
                    .check(&h, &app, 0, None, &[item(grant, &task, "invited")])
                    .await;
                h.call(&app, other, "open", grant, S::NOT_FOUND).await;
                h.call(&app, actor, "open", grant, S::OK).await;
                let mut submit = grant.clone();
                submit["verdict"] = json!("approved");
                submit["comment"] = json!(format!("Private opinion {i}"));
                h.call(&app, other, "submit", &submit, S::NOT_FOUND).await;
                let submitted = h.call(&app, actor, "submit", &submit, S::OK).await;
                h.call(&app, other, "opinion", grant, S::NOT_FOUND).await;
                let opinion = h.call(&app, 0, "opinion", grant, S::OK).await;
                assert!(opinion == submitted && opinion["comment"] == submit["comment"]);
                assert!(opinion["reviewer_id"] == json!(reviewer.principal().principal_id));
                let decision = selection(&opinion);
                h.call(
                    &app,
                    other,
                    "accept",
                    &confirm(decision.clone()),
                    S::NOT_FOUND,
                )
                .await;
                h.call(&app, other, "revoke", &confirm(grant.clone()), S::NOT_FOUND)
                    .await;
                decisions.push(decision);
            }
            // The Task and revision are identical. An opinion from the other grant cannot
            // stand in for the one selected by the owner.
            let mut mixed = decisions[0].clone();
            mixed["review_id"] = decisions[1]["review_id"].clone();
            h.call(&app, 0, "accept", &confirm(mixed), S::NOT_FOUND)
                .await;
            h.check_ledger([1, 2, 2, 2, 0]).await;
            let accepted = h
                .call(&app, 0, "accept", &confirm(decisions[0].clone()), S::OK)
                .await;
            assert!(selection(&accepted) == decisions[0]);
            let ledger = h.check_ledger([1, 2, 2, 2, 1]).await;
            for (i, state) in ["accepted", "approved"].into_iter().enumerate() {
                let expected = sent_item(&grants[i], &task, members[i], state);
                SelectedOutbox(0, members[i])
                    .check(&h, &app, 0, None, &[expected])
                    .await;
                let received = item(&grants[i], &task, "submitted");
                Inbox(i + 1).check(&h, &app, 0, None, &[received]).await;
            }
            h.call(&app, 2, "acceptance", &decisions[0], S::NOT_FOUND)
                .await;
            h.call(&app, 0, "acceptance", &decisions[1], S::NOT_FOUND)
                .await;
            assert!(h.check_ledger([1, 2, 2, 2, 1]).await == ledger);
            h.call(&app, 0, "revoke", &confirm(grants[0].clone()), S::OK)
                .await;
            Inbox(1).check(&h, &app, 0, None, &[]).await;
            SelectedOutbox(0, members[0])
                .check(&h, &app, 0, None, &[])
                .await;
            h.call(&app, 1, "open", &grants[0], S::NOT_FOUND).await;
            h.call(&app, 2, "open", &grants[1], S::OK).await;
            let expected = sent_item(&grants[1], &task, members[1], "approved");
            SelectedOutbox(0, members[1])
                .check(&h, &app, 0, None, &[expected])
                .await;
            h.check_ledger([1, 2, 3, 2, 1]).await;
            assert!(snapshot(f).await == rows && h.files() == files);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_collaboration_binds_private_workspace_and_named_audience() {
    use super::support::{policy, provision_messages, provision_reads};
    use cyanrex_engine::platform_http::build_platform_collaboration_router;
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let members = ordinary_members(&h).await;
            let owner = h.participants()[0];
            let named = roster(owner, members);
            let cmd = || h.roster_commands(named.clone());
            let binding = || h.roster_binding(named.clone());
            let reads = provision_reads(f).await;
            let (texts, receipts) = provision_messages(f).await;
            let full = || {
                cmd()
                    .with_activity_threads(reads)
                    .unwrap()
                    .with_thread_messages(texts, receipts)
                    .unwrap()
            };
            let body = json!({"schema_version":1});
            let old = build_platform_review_router(h.storage().await, binding(), full()).unwrap();
            h.call(&old, 0, "audience", &body, S::NOT_FOUND).await;
            for incomplete in [cmd(), cmd().with_activity_threads(reads).unwrap()] {
                assert!(matches!(
                    build_platform_collaboration_router(h.storage().await, binding(), incomplete),
                    Err(InvalidConfig)
                ));
            }
            let pair = h.participants();
            let unnamed = h
                .commands(pair, f.config().origin())
                .with_activity_threads(reads)
                .unwrap()
                .with_thread_messages(texts, receipts)
                .unwrap();
            assert!(matches!(
                build_platform_collaboration_router(
                    h.storage().await,
                    h.binding(&h.ledger, pair),
                    unnamed
                ),
                Err(InvalidConfig)
            ));
            let app =
                build_platform_collaboration_router(h.storage().await, binding(), full()).unwrap();
            let before = h.ledger_snapshot().await;
            let list = h.call(&app, 0, "reviewers", &body, S::OK).await;
            let expected = json!({"schema_version":1, "owner_id":owner.principal().principal_id,
                "policy":policy(), "reviewers":list["reviewers"]});
            assert_eq!(h.call(&app, 0, "audience", &body, S::OK).await, expected);
            for other in [1, 2] {
                h.call(&app, other, "audience", &body, S::NOT_FOUND).await;
            }
            h.call(&app, 0, "audience", &expected, S::BAD_REQUEST).await;
            let fallback = app
                .clone()
                .oneshot(Request::get("/not-an-api").body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(fallback.status(), S::NOT_FOUND);
            assert_eq!(fallback.headers()["cache-control"], "no-store");
            assert!(before == h.ledger_snapshot().await);
            drop((app, old));
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_roster_visibility() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let owner = h.participants()[0];
            let members = ordinary_members(&h).await;
            let [first, second] = members;
            let app = h.roster_router(roster(owner, members)).await;
            let task = h.task(1, 0, "Minutes").await;
            let intent = for_member(h.intent(&task).await, first);
            let mut body = intent.clone();
            body["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 0, "share", &body, S::CREATED).await;
            let ledger = h.check_ledger([1, 1, 1, 0, 0]).await;
            check_list(&h, &app, &[(second, "Zeta"), (first, "Alpha")]).await;
            let row = sent_item(&grant, &task, first, "read_only");
            SelectedOutbox(0, first)
                .check(&h, &app, 0, None, &[row])
                .await;
            SelectedOutbox(0, second)
                .check(&h, &app, 0, None, &[])
                .await;
            Inbox(2).check(&h, &app, 0, None, &[]).await;
            h.call(&app, 1, "open", &grant, S::OK).await;

            // The original grant still exists, but this host's list excludes that recipient.
            let only_second = Roster::new(owner, vec![(second, "Zeta".into())]).unwrap();
            let smaller = h.roster_router(only_second).await;
            check_list(&h, &smaller, &[(second, "Zeta")]).await;
            h.call(&smaller, 1, "inbox", &page(0), S::NOT_FOUND).await;
            h.call(&smaller, 1, "open", &grant, S::NOT_FOUND).await;
            h.call(&smaller, 0, "revoke", &confirm(grant.clone()), S::NOT_FOUND)
                .await;
            h.call(
                &smaller,
                0,
                "outbox",
                &for_member(page(0), first),
                S::NOT_FOUND,
            )
            .await;
            h.call(&smaller, 0, "preflight", &intent, S::NOT_FOUND)
                .await;
            body["delegation_id"] = json!(Uuid::new_v4());
            for action in ["share", "invite"] {
                h.call(&smaller, 0, action, &body, S::NOT_FOUND).await;
            }

            // A matching principal alone is insufficient, and a previously listed member
            // cannot be used after the membership is suspended.
            let stale = Member::new(first.principal(), Uuid::new_v4().try_into().unwrap());
            let changed = h.roster_router(roster(owner, [stale, second])).await;
            check_list(&h, &changed, &[(second, "Zeta")]).await;
            h.call(&changed, 1, "inbox", &page(0), S::NOT_FOUND).await;
            h.call(&changed, 1, "open", &grant, S::NOT_FOUND).await;
            SelectedOutbox(0, stale)
                .check(&h, &changed, 0, None, &[])
                .await;
            h.suspend(1).await;
            check_list(&h, &app, &[(second, "Zeta")]).await;
            SelectedOutbox(0, first).check(&h, &app, 0, None, &[]).await;
            h.call(&app, 0, "preflight", &intent, S::NOT_FOUND).await;
            h.call(&app, 0, "share", &body, S::NOT_FOUND).await;
            assert!(h.check_ledger([1, 1, 1, 0, 0]).await == ledger);
            drop((app, smaller, changed));
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_roster_wire() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let owner = h.participants()[0];
            let members = ordinary_members(&h).await;
            let [first, second] = members;
            let duplicate = Member::new(second.principal(), first.account_id());
            for invalid in [
                vec![],
                vec![(owner, "Owner".into())],
                vec![(first, "".into())],
                vec![(first, "One".into()), (first, "Two".into())],
                vec![(first, "Same".into()), (second, "Same".into())],
                vec![(first, "One".into()), (duplicate, "Two".into())],
            ] {
                assert!(Roster::new(owner, invalid).is_err());
            }
            let nine: Vec<_> = (1..=9)
                .map(|i| {
                    let mut principal = owner.principal();
                    principal.principal_id = Uuid::new_v4().try_into().unwrap();
                    let member = Member::new(principal, Uuid::new_v4().try_into().unwrap());
                    (member, format!("Reviewer {i}"))
                })
                .collect();
            assert!(Roster::new(owner, nine[..8].to_vec()).is_ok());
            assert!(Roster::new(owner, nine).is_err());
            let full = roster(owner, members);
            let reduced = Roster::new(owner, vec![(first, "Alpha".into())]).unwrap();
            // Even a one-member roster is a different contract from the original pair.
            assert!(matches!(
                build_platform_review_router(
                    h.storage().await,
                    h.binding(&h.ledger, [owner, first]),
                    h.roster_commands(reduced.clone())
                ),
                Err(InvalidConfig)
            ));
            assert!(matches!(
                build_platform_review_router(
                    h.storage().await,
                    h.roster_binding(full.clone()),
                    h.roster_commands(reduced)
                ),
                Err(InvalidConfig)
            ));
            let list = json!({"schema_version":1});
            for other in [
                router(&h, h.participants()).await,
                h.router().await,
                build_review_router(h.roster_commands(full.clone())),
            ] {
                h.call(&other, 0, "reviewers", &list, S::NOT_FOUND).await;
            }
            let app = h.roster_router(full).await;
            for path in ["/platform/reviews", "/platform/reviews/receipt"] {
                let req = Request::get(path).body(Body::empty()).unwrap();
                let response = app.clone().oneshot(req).await.unwrap();
                assert_eq!(response.status(), S::OK);
                assert_eq!(response.headers()["cache-control"], "no-store");
                let bytes = to_bytes(response.into_body(), 128 * 1024).await.unwrap();
                let text = std::str::from_utf8(&bytes).unwrap();
                assert!(text.contains(r#"<html lang="en" data-reviewers>"#));
                assert!(!text.contains("Alpha") && !text.contains("Zeta"));
                for member in [owner, first, second] {
                    assert!(!text.contains(&member.principal().principal_id.as_uuid().to_string()));
                    assert!(!text.contains(&member.account_id().as_uuid().to_string()));
                }
            }
            check_list(&h, &app, &[(second, "Zeta"), (first, "Alpha")]).await;
            for actor in [1, 2] {
                h.call(&app, actor, "reviewers", &list, S::NOT_FOUND).await;
                h.call(
                    &app,
                    actor,
                    "outbox",
                    &for_member(page(0), first),
                    S::NOT_FOUND,
                )
                .await;
            }
            for (route, body) in [
                ("reviewers", page(0)),
                ("reviewers", json!({"schema_version":2})),
                ("reviewers", for_member(list.clone(), first)),
                ("outbox", page(0)),
                (
                    "outbox",
                    json!({"schema_version":1,"offset":0,"reviewer_id":false}),
                ),
                ("inbox", for_member(page(0), first)),
            ] {
                h.rejected(
                    &app,
                    command(&h, 0, route, &body),
                    S::BAD_REQUEST,
                    "invalid_request",
                )
                .await;
            }
            let mut anonymous = command(&h, 0, "reviewers", &list);
            anonymous.headers_mut().remove("cookie");
            h.rejected(&app, anonymous, S::UNAUTHORIZED, "invalid_session")
                .await;
            for key in ["origin", "x-cyanrex-platform-request"] {
                let mut missing = command(&h, 0, "reviewers", &list);
                missing.headers_mut().remove(key);
                h.rejected(&app, missing, S::FORBIDDEN, "request_forbidden")
                    .await;
            }
            // An unconsumed roster response must keep one admission slot shared with
            // preflight and the action endpoints.
            let mut held = Vec::new();
            for _ in 0..4 {
                let response = app
                    .clone()
                    .oneshot(command(&h, 0, "reviewers", &list))
                    .await
                    .unwrap();
                assert_eq!(response.status(), S::OK);
                held.push(response);
            }
            h.rejected(
                &app,
                command(&h, 1, "inbox", &page(0)),
                S::SERVICE_UNAVAILABLE,
                "capacity_exhausted",
            )
            .await;
            drop(held);
            h.toggle_binding().await;
            h.call(&app, 0, "reviewers", &list, S::SERVICE_UNAVAILABLE)
                .await;
            h.toggle_binding().await;
            let task = h.task(1, 0, "Minutes").await;
            let intent = h.intent(&task).await;
            f.sql(&format!("DELETE FROM {}.sessions", f.source)).await;
            h.call(&app, 0, "reviewers", &list, S::UNAUTHORIZED).await;
            // The same expired owner Session must be rejected before reporting whether
            // a syntactically valid recipient is one of this host's named pairs.
            for recipient in [first, owner] {
                let mut request = for_member(intent.clone(), recipient);
                h.call(&app, 0, "preflight", &request, S::UNAUTHORIZED)
                    .await;
                request["delegation_id"] = json!(Uuid::new_v4());
                for action in ["share", "invite"] {
                    h.call(&app, 0, action, &request, S::UNAUTHORIZED).await;
                }
            }
            h.ledger_snapshot().await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

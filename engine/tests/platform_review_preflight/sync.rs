//! One authorized history, two independent node identities, no listener or application DB.
use super::{
    fixture::Fixture,
    messages::{counts, select, send, Tables},
    support::{ordinary_members, Harness},
    workflow::confirm,
    Uuid,
};
use axum::http::StatusCode as S;
use serde_json::json;

#[cfg(target_os = "linux")]
#[path = "sync_fixture.rs"]
mod nodes;

#[tokio::test]
#[ignore = "requires disposable PostgreSQL with database and role administration"]
async fn postgres_platform_review_replica_source() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let tables = Tables::provision(f).await;
            let app = tables.paired(&h, pair).await;
            let task = h.task(1, 1, "Local title").await;
            let mut issue = h.intent(&task).await;
            issue["reviewer_id"] = json!(pair[1].principal().principal_id);
            issue["delegation_id"] = json!(Uuid::new_v4());
            let share = h.call(&app, 1, "share", &issue, S::CREATED).await;
            let inbox = select(&share, "inbox");
            let outbox = select(&share, "outbox");
            for i in 1..=21 {
                let (actor, side) = if i % 2 == 1 {
                    (1, &outbox)
                } else {
                    (2, &inbox)
                };
                h.call(
                    &app,
                    actor,
                    "send-message",
                    &send(side, &format!("文{i}")),
                    S::OK,
                )
                .await;
            }
            let mut query = inbox.clone();
            query["after"] = json!(20);
            let tail = h.call(&app, 2, "message-page", &query, S::OK).await;
            assert!(tail["total"] == 21 && tail["messages"][0]["text"] == "文21");
            let before = h.check_ledger([1, 1, 1, 0, 0]).await;

            #[cfg(target_os = "linux")]
            let (mut source, mut replica, devices) = {
                use cyanrex_engine::platform_http::review_message_sync::*;
                let devices = nodes::paired();
                let grant = Grant {
                    source: devices.source.pin().clone(),
                    replica: devices.replica.pin().clone(),
                    protocol: nodes::PROTOCOL,
                    validity: serde_json::from_value(issue["validity"].clone()).unwrap(),
                    owner: pair[0],
                    reviewer: pair[1],
                    participant: Participant::Reviewer,
                    task: task.task.reference,
                    task_revision: task.task.revision,
                    delegation_id: serde_json::from_value(share["delegation_id"].clone()).unwrap(),
                    delegation_revision: serde_json::from_value(
                        share["delegation_revision"].clone(),
                    )
                    .unwrap(),
                };
                let bind = async |grant| {
                    Source::bind(
                        h.storage().await,
                        h.binding(&h.ledger, pair),
                        tables.enable(h.commands(pair, h.f.config().origin())),
                        &devices.source.dir,
                        grant,
                    )
                    .unwrap()
                };
                assert!(Source::bind(
                    h.storage().await,
                    h.binding(&h.ledger, pair),
                    h.commands(pair, h.f.config().origin()),
                    &devices.source.dir,
                    grant.clone()
                )
                .is_err());
                let mut source = bind(grant.clone()).await;
                let ticket = source.subscription();
                let mut expired = ticket.clone();
                expired.validity =
                    cyanrex_engine::models::collaboration::ReviewDelegationValidity::new(1, 2)
                        .unwrap();
                assert!(Replica::open(&devices.replica.dir, expired).is_err());
                assert!(Replica::open(&devices.source.dir, ticket.clone()).is_err());
                let mut replica = Replica::open(&devices.replica.dir, ticket).unwrap();
                let token = &h.tokens[2];

                // Failed proofs, a different local Session and a different pinned
                // Task cannot get a single page, even with an active pairing.
                for (protocol, session) in [
                    (b"cyanrex-node-proof/2".as_slice(), token),
                    (ALPN, &h.tokens[1]),
                    (ALPN, &h.tokens[0]),
                ] {
                    let (server, client) = nodes::pipes(protocol).await;
                    let (tx, rx) =
                        tokio::join!(source.serve(server, session), replica.pull(client));
                    assert!(tx.is_err() && rx.is_err() && replica.through() == 0);
                }
                let mut wrong = grant.clone();
                wrong.task_revision = 2u64.try_into().unwrap();
                let mut changed = bind(wrong).await;
                let mut other =
                    Replica::open(&devices.replica.dir, changed.subscription()).unwrap();
                for remote in [&mut replica, &mut other] {
                    let (server, client) = nodes::pipes(ALPN).await;
                    let (tx, rx) = tokio::join!(changed.serve(server, token), remote.pull(client));
                    assert!(tx.is_err() && rx.is_err() && remote.through() == 0);
                }
                let (server, client) = nodes::pipes(ALPN).await;
                let (tx, rx) = tokio::join!(source.serve(server, token), replica.pull(client));
                tx.unwrap();
                let page = rx.unwrap();
                assert_eq!(
                    (page.messages.len(), page.total, replica.through()),
                    (20, 21, 20)
                );
                for (index, row) in page.messages.iter().enumerate() {
                    assert_eq!(row.sequence as usize, index + 1);
                    assert_eq!(row.own, index % 2 == 1);
                    assert!(row.text == format!("文{}", index + 1));
                }
                let (broken, client) = nodes::pipes(ALPN).await;
                drop(broken);
                assert!(replica.pull(client).await.is_err());
                assert_eq!(replica.through(), 20);
                // Cancel after the first poll, while the server has not yet
                // started the proof. No detached job may own this connection.
                let (server, client) = nodes::pipes(ALPN).await;
                tokio::select! {
                    biased;
                    _ = replica.pull(client) => panic!("proof without a server"),
                    _ = std::future::ready(()) => {}
                }
                assert!(source.serve(server, token).await.is_err());
                assert_eq!(replica.through(), 20);
                for expected in [1, 0] {
                    let (server, client) = nodes::pipes(ALPN).await;
                    let (tx, rx) = tokio::join!(source.serve(server, token), replica.pull(client));
                    tx.unwrap();
                    let last = rx.unwrap();
                    assert_eq!((last.messages.len(), replica.through()), (expected, 21));
                    if expected == 1 {
                        assert!(last.messages[0].text == "文21" && !last.messages[0].own);
                    }
                }
                let mut own = bind(Grant {
                    participant: Participant::Owner,
                    ..grant
                })
                .await;
                let mut mirror = Replica::open(&devices.replica.dir, own.subscription()).unwrap();
                let (server, client) = nodes::pipes(ALPN).await;
                let (tx, rx) = tokio::join!(own.serve(server, &h.tokens[1]), mirror.pull(client));
                tx.unwrap();
                assert!(rx.unwrap().messages[0].own);
                (source, replica, devices)
            };

            counts(f, 21, 0).await;
            assert!(h.check_ledger([1, 1, 1, 0, 0]).await == before);
            assert!(h.call(&app, 2, "message-page", &query, S::OK).await == tail);
            h.call(&app, 1, "send-message", &send(&outbox, "New"), S::OK)
                .await;
            #[cfg(target_os = "linux")]
            {
                use cyanrex_engine::platform_http::review_message_sync::ALPN;
                let (server, client) = nodes::pipes(ALPN).await;
                let (tx, rx) =
                    tokio::join!(source.serve(server, &h.tokens[2]), replica.pull(client));
                tx.unwrap();
                let next = rx.unwrap();
                assert_eq!(
                    (next.total, next.messages.len(), replica.through()),
                    (22, 1, 22)
                );
                assert!(next.messages[0].text == "New" && !next.messages[0].own);
            }
            // Leave an actual message pending when the source revokes access.
            h.call(&app, 1, "send-message", &send(&outbox, "Pending"), S::OK)
                .await;
            counts(f, 23, 0).await;
            h.call(&app, 1, "revoke", &confirm(share), S::OK).await;
            h.call(&app, 2, "message-page", &query, S::NOT_FOUND).await;
            #[cfg(target_os = "linux")]
            {
                use cyanrex_engine::{
                    platform_http::review_message_sync::*,
                    services::federation_identity::pairing::Pairings,
                };
                let (server, client) = nodes::pipes(ALPN).await;
                let (tx, rx) =
                    tokio::join!(source.serve(server, &h.tokens[2]), replica.pull(client));
                assert!(tx.is_err() && rx.is_err() && replica.through() == 22);
                let dir = &devices.replica.dir;
                Pairings::read(dir)
                    .unwrap()
                    .revoke(dir, devices.source.pin())
                    .unwrap();
                assert!(Replica::open(dir, source.subscription()).is_err());
                let (server, client) = nodes::pipes(ALPN).await;
                let (tx, rx) =
                    tokio::join!(source.serve(server, &h.tokens[2]), replica.pull(client));
                assert!(tx.is_err() && rx.is_err() && replica.through() == 22);
                drop(source);
            }
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

//! An inbox is a bounded view of the exact retained pair. A row remains only a selector.
use super::{
    fixture::{manifest, snapshot, within, Fixture},
    mailbox::*,
    support::*,
    workflow::{confirm, router},
    *,
};
use axum::http::StatusCode as S;
use cyanrex_engine::services::task_store::TaskContentStore;
use serde_json::json;
use sqlx_core::connection::Connection;
use sqlx_postgres::PgConnection;
use std::{collections::HashMap, time::Duration};

// Both issuance and expiry are measured against PostgreSQL's clock, in whole seconds.
async fn wait_until(f: &Fixture, second: i64) {
    within(
        query("SELECT pg_sleep_until(to_timestamp($1::bigint))")
            .bind(second)
            .execute(f.owner()),
    )
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_inbox_pages() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = router(&h, h.participants()).await;
            let mut issued = HashMap::new();
            for n in [1, 5, 2, 4, 3] {
                let task = h.task(n, 0, &format!("Minutes {n}")).await;
                let mut body = h.intent(&task).await;
                let id = Uuid::from_u128(9000 + n);
                body["delegation_id"] = json!(id);
                let action = if n == 1 { "share" } else { "invite" };
                let grant = h.call(&app, 0, action, &body, S::CREATED).await;
                let state = match n {
                    1 => {
                        // The smallest ID must sort last, independently of timestamp ties.
                        let issued_at = query(&format!(
                            "SELECT issued_at FROM {LEDGER}.collaboration_review_delegations"
                        ))
                        .fetch_one(f.owner())
                        .await
                        .unwrap()
                        .get::<i64, _>(0);
                        wait_until(f, issued_at + 1).await;
                        "read_only"
                    }
                    2 => {
                        let mut submit = grant.clone();
                        submit["verdict"] = json!("commented");
                        submit["comment"] = json!("Only in the opinion");
                        h.call(&app, 1, "submit", &submit, S::OK).await;
                        "submitted"
                    }
                    _ => "invited",
                };
                let sent_state = if n == 2 { "commented" } else { state };
                let sent = sent_item(&grant, &task, h.participants()[1], sent_state);
                issued.insert(id, (item(&grant, &task, state), task, grant, sent));
            }
            // The fixture may span a database second. Use the persisted issue times, not
            // insertion order or a timing assumption about ties.
            let ids = query(&format!(
                "SELECT delegation_id FROM {LEDGER}.collaboration_review_delegations
                 ORDER BY issued_at DESC, delegation_id ASC"
            ))
            .fetch_all(f.owner())
            .await
            .unwrap()
            .into_iter()
            .map(|row| row.get::<Uuid, _>(0))
            .collect::<Vec<_>>();
            let received: Vec<_> = ids.iter().map(|id| issued[id].0.clone()).collect();
            let sent: Vec<_> = ids.iter().map(|id| issued[id].3.clone()).collect();
            let rows = snapshot(f).await;
            let files = h.files();
            let ledger = h.check_ledger([1, 5, 5, 4, 0]).await;
            for (side, expected) in [(Inbox(1), &received), (Outbox(0), &sent)] {
                side.check(&h, &app, 0, Some(4), &expected[..4]).await;
                side.check(&h, &app, 4, None, &expected[4..]).await;
                side.check(&h, &app, 252, None, &[]).await;
            }
            assert!(snapshot(f).await == rows && h.files() == files);
            assert!(h.check_ledger([1, 5, 5, 4, 0]).await == ledger);

            // All four candidates on page one become stale. Never expose the new titles or
            // silently scan ahead, and leave the valid fifth candidate reachable.
            schema::path(f, &f.task).await;
            let store = TaskContentStore::new(f.owner().clone(), f.config().scope());
            for id in &ids[..4] {
                let task = &issued[id].1.task;
                store
                    .replace(
                        task.reference,
                        task.owner,
                        task.revision,
                        manifest("New title", vec![]),
                    )
                    .await
                    .unwrap();
            }
            schema::path(f, &f.source).await;
            let rows = snapshot(f).await;
            for (side, expected) in [(Inbox(1), &received), (Outbox(0), &sent)] {
                side.check(&h, &app, 0, Some(4), &[]).await;
                side.check(&h, &app, 4, None, &expected[4..]).await;
            }
            assert!(h.check_ledger([1, 5, 5, 4, 0]).await == ledger);
            let last = &issued[&ids[4]].2;
            h.call(&app, 0, "revoke", &confirm(last.clone()), S::OK)
                .await;
            let revoked = h.check_ledger([1, 5, 6, 4, 0]).await;
            for side in [Inbox(1), Outbox(0)] {
                side.check(&h, &app, 0, None, &[]).await;
                side.check(&h, &app, 4, None, &[]).await;
            }
            assert!(h.check_ledger([1, 5, 6, 4, 0]).await == revoked);
            assert!(snapshot(f).await == rows && h.files() == files);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_inbox_visibility() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let members = ordinary_members(&h).await;
            // Both other pairs have visible invitations in the very same ledger.
            for (n, owner, reviewer, pair) in [(1, 0, 1, h.participants()), (2, 1, 2, members)] {
                let other = router(&h, pair).await;
                let task = h.task(n, owner, "Other pair").await;
                let mut body = h.intent(&task).await;
                body["reviewer_id"] = json!(pair[1].principal().principal_id);
                body["delegation_id"] = json!(Uuid::new_v4());
                let grant = h.call(&other, owner, "invite", &body, S::CREATED).await;
                Inbox(reviewer)
                    .check(&h, &other, 0, None, &[item(&grant, &task, "invited")])
                    .await;
                let sent = sent_item(&grant, &task, pair[1], "invited");
                Outbox(owner).check(&h, &other, 0, None, &[sent]).await;
                // Reusing either principal with another account instance is a different pair.
                let mut changed = pair;
                changed[0] = ReviewParticipantRef::new(
                    pair[0].principal(),
                    Uuid::new_v4().try_into().unwrap(),
                );
                let wrong_owner = router(&h, changed).await;
                Inbox(reviewer).check(&h, &wrong_owner, 0, None, &[]).await;
                h.call(&wrong_owner, owner, "outbox", &page(0), S::NOT_FOUND)
                    .await;
                let mut changed = pair;
                changed[1] = ReviewParticipantRef::new(
                    pair[1].principal(),
                    Uuid::new_v4().try_into().unwrap(),
                );
                let wrong_reviewer = router(&h, changed).await;
                Outbox(owner).check(&h, &wrong_reviewer, 0, None, &[]).await;
                h.call(&wrong_reviewer, reviewer, "inbox", &page(0), S::NOT_FOUND)
                    .await;
            }
            let pair = [h.participants()[0], members[1]];
            let app = router(&h, pair).await;
            Inbox(2).check(&h, &app, 0, None, &[]).await;
            Outbox(0).check(&h, &app, 0, None, &[]).await;
            let note = h.artifact(0, b"private note").await;
            let task = h
                .task_manifest(3, 0, manifest("Minutes", vec![note.reference]))
                .await;
            let mut body = h.intent(&task).await;
            let expires = query("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint + 4")
                .fetch_one(f.owner())
                .await
                .unwrap()
                .get::<i64, _>(0);
            body["validity"]["expires_at"] = json!(expires);
            body["reviewer_id"] = json!(pair[1].principal().principal_id);
            body["delegation_id"] = json!(Uuid::new_v4());
            let grant = h.call(&app, 0, "invite", &body, S::CREATED).await;
            let rows = snapshot(f).await;
            let files = h.files();
            let ledger = h.check_ledger([1, 3, 3, 3, 0]).await;
            Inbox(2)
                .check(&h, &app, 0, None, &[item(&grant, &task, "invited")])
                .await;
            let sent = sent_item(&grant, &task, pair[1], "invited");
            Outbox(0).check(&h, &app, 0, None, &[sent]).await;
            for actor in [1, 2] {
                h.call(&app, actor, "outbox", &page(0), S::NOT_FOUND).await;
            }
            for actor in [0, 1] {
                h.call(&app, actor, "inbox", &page(0), S::NOT_FOUND).await;
            }
            wait_until(f, expires).await;
            Inbox(2).check(&h, &app, 0, None, &[]).await;
            Outbox(0).check(&h, &app, 0, None, &[]).await;
            h.call(&app, 2, "open", &grant, S::NOT_FOUND).await;
            assert!(snapshot(f).await == rows && h.files() == files);
            let member_app = router(&h, members).await;
            h.suspend(1).await;
            Inbox(2).check(&h, &member_app, 0, None, &[]).await;
            Outbox(0)
                .check(&h, &router(&h, h.participants()).await, 0, None, &[])
                .await;
            assert!(h.check_ledger([1, 3, 3, 3, 0]).await == ledger);
            drop((member_app, app));
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_inbox_wire() {
    check_wire(1, "inbox").await;
}

// The Session command uses the fixture owner's single connection. Keep the probe on the
// independent holder, so it cannot queue behind the very command it is observing.
async fn blocked_at(holder: &mut PgConnection, reader: i32) -> Option<i64> {
    query(
        "SELECT floor(extract(epoch FROM clock_timestamp()))::bigint
         WHERE pg_backend_pid() = ANY(pg_blocking_pids($1))",
    )
    .bind(reader)
    .fetch_optional(holder)
    .await
    .unwrap()
    .map(|row| row.get(0))
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_inbox_recheck() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = router(&h, h.participants()).await;
            let first = h.task(1, 0, "Expires during wait").await;
            let second = h.task(2, 0, "Still current").await;
            // Issue the second candidate first. Even a same-second tie puts the smaller
            // first ID ahead of the row that will block.
            let mut body = h.intent(&second).await;
            body["delegation_id"] = json!(Uuid::from_u128(9502));
            let later = h.call(&app, 0, "share", &body, S::CREATED).await;
            let retained = item(&later, &second, "read_only");
            let mut holder = within(PgConnection::connect_with(
                f.owner().connect_options().as_ref(),
            ))
            .await
            .unwrap();
            let mut body = h.intent(&first).await;
            let expires = query("SELECT floor(extract(epoch FROM clock_timestamp()))::bigint + 4")
                .fetch_one(f.owner())
                .await
                .unwrap()
                .get::<i64, _>(0);
            body["delegation_id"] = json!(Uuid::from_u128(9501));
            body["validity"]["expires_at"] = json!(expires);
            let earlier = h.call(&app, 0, "invite", &body, S::CREATED).await;
            let rows = snapshot(f).await;
            let ledger = h.check_ledger([1, 2, 2, 1, 0]).await;
            let both = [item(&earlier, &first, "invited"), retained.clone()];
            Inbox(1).check(&h, &app, 0, None, &both).await;

            query("BEGIN").execute(&mut holder).await.unwrap();
            query(&format!(
                "SELECT task_id FROM {}.collaboration_tasks WHERE task_id=$1 FOR UPDATE",
                f.task
            ))
            .bind(second.task.reference.task_id.as_uuid())
            .fetch_one(&mut holder)
            .await
            .unwrap();
            let reader = query("SELECT pg_backend_pid()")
                .fetch_one(f.owner())
                .await
                .unwrap()
                .get::<i32, _>(0);
            // Leave a full second on either side of the fixture's two-second lock timeout.
            wait_until(f, expires - 1).await;
            let remaining = [retained];
            tokio::join!(Inbox(1).check(&h, &app, 0, None, &remaining), async {
                let start = tokio::time::timeout(Duration::from_secs(2), async {
                    loop {
                        if let Some(now) = blocked_at(&mut holder, reader).await {
                            break now;
                        }
                        tokio::time::sleep(Duration::from_millis(5)).await;
                    }
                })
                .await
                .expect("inbox did not wait for the second Task");
                assert!(start < expires, "first share expired before the Task wait");
                query("SELECT pg_sleep_until(to_timestamp($1::bigint))")
                    .bind(expires)
                    .execute(&mut holder)
                    .await
                    .unwrap();
                let end = blocked_at(&mut holder, reader)
                    .await
                    .expect("Task wait ended early");
                assert!(end >= expires);
                query("ROLLBACK").execute(&mut holder).await.unwrap();
            });
            within(holder.close()).await.unwrap();
            assert!(snapshot(f).await == rows);
            assert!(h.check_ledger([1, 2, 2, 1, 0]).await == ledger);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

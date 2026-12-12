//! Owner decisions are specific to one submitted opinion, even on the same Task revision.
use super::{
    fixture::{manifest, snapshot, Fixture},
    mailbox::*,
    support::{ordinary_members, Harness},
    workflow::{confirm, router, selection},
    Uuid,
};
use axum::http::StatusCode as S;
use serde_json::json;

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_outbox_decisions() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let app = router(&h, pair).await;
            let (owner, reviewer) = (1, 2);
            let sent = Outbox(owner);
            let note = h.artifact(owner, b"Private minutes").await;
            let task = h
                .task_manifest(1, owner, manifest("Meeting", vec![note.reference]))
                .await;
            let rows = snapshot(f).await;
            let files = h.files();
            let mut expected = Vec::new();
            let mut received = Vec::new();
            let mut grants = Vec::new();
            let mut decisions = Vec::new();
            sent.check(&h, &app, 0, None, &[]).await;
            // Decreasing IDs keep the newest invitation first even for same-second ties.
            for (id, verdict) in [
                (9603, "approved"),
                (9602, "approved"),
                (9601, "changes_requested"),
            ] {
                let mut body = h.intent(&task).await;
                body["reviewer_id"] = json!(pair[1].principal().principal_id);
                body["delegation_id"] = json!(Uuid::from_u128(id));
                let grant = h.call(&app, owner, "invite", &body, S::CREATED).await;
                expected.insert(0, sent_item(&grant, &task, pair[1], "invited"));
                sent.check(&h, &app, 0, None, &expected).await;

                let mut submit = grant.clone();
                submit["verdict"] = json!(verdict);
                submit["comment"] = json!("Private opinion");
                let opinion = h.call(&app, reviewer, "submit", &submit, S::OK).await;
                if verdict == "approved" {
                    decisions.push(selection(&opinion));
                }
                expected[0]["review_state"] = json!(verdict);
                sent.check(&h, &app, 0, None, &expected).await;
                received.insert(0, item(&grant, &task, "submitted"));
                grants.push(grant);
            }
            let accepted = h
                .call(&app, owner, "accept", &confirm(decisions[0].clone()), S::OK)
                .await;
            assert!(selection(&accepted) == decisions[0]);
            let ledger = h.check_ledger([1, 3, 3, 3, 1]).await;
            expected[2]["review_state"] = json!("accepted");
            sent.check(&h, &app, 0, None, &expected).await;
            Inbox(reviewer).check(&h, &app, 0, None, &received).await;
            h.call(&app, owner, "acceptance", &decisions[1], S::NOT_FOUND)
                .await;
            assert!(h.check_ledger([1, 3, 3, 3, 1]).await == ledger);

            // The acceptance row survives revocation, without moving to another opinion.
            h.call(&app, owner, "revoke", &confirm(grants[0].clone()), S::OK)
                .await;
            let revoked = h.check_ledger([1, 3, 4, 3, 1]).await;
            sent.check(&h, &app, 0, None, &expected[..2]).await;
            h.call(&app, owner, "opinion", &grants[0], S::NOT_FOUND)
                .await;
            assert!(h.check_ledger([1, 3, 4, 3, 1]).await == revoked);
            assert!(snapshot(f).await == rows && h.files() == files);
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_outbox_wire() {
    check_wire(0, "outbox").await;
}

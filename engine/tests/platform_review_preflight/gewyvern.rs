//! A supplied release report is task content. Its result cannot stand in for a human decision.
use super::{
    fixture::{snapshot, Fixture},
    support::{ordinary_members, Harness},
    workflow::{confirm, router, selection},
};
use axum::http::StatusCode as S;
use cyanrex_engine::{
    domain_packs::task_payload_adapters,
    models::collaboration::VersionedName,
    services::{
        auth_service::durable_source::SessionDraftPublicationProgress as Progress,
        task_draft_import::TaskPayloadAdapter,
    },
};
use serde_json::{json, Value};
use uuid::Uuid;

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_gewyvern_report() {
    let bytes = include_bytes!("../fixtures/gewyvern/release-gate.json");
    assert_eq!(serde_json::from_slice::<Value>(bytes).unwrap()["ok"], true);
    let schema = VersionedName {
        name: "gewyvern.release-gate".parse().unwrap(),
        version: 1.try_into().unwrap(),
    };
    let plan = TaskPayloadAdapter::select(&task_payload_adapters(), &schema)
        .unwrap()
        .prepare(bytes)
        .unwrap()
        .into_publication_plan();
    assert_eq!(plan.items().len(), 1);
    let text = plan.items()[0].text();
    assert!(text.contains("incomplete") && text.contains("needs_review"));
    let expected = data_encoding::BASE64.encode(text.as_bytes());

    Fixture::checked(move |f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let pair = ordinary_members(&h).await;
            let (manager, owner, reviewer) = (0, 1, 2);
            let (source, workspace) = h.pooled();
            let token = &h.tokens[owner];
            let mut publication = source
                .prepare_task_draft_publication(token, workspace, plan)
                .unwrap();
            assert_eq!(
                publication.advance(token).await,
                Ok(Progress::ArtifactConfirmed { index: 0 })
            );
            assert_eq!(
                publication.advance(token).await,
                Ok(Progress::TaskConfirmed)
            );
            let task = publication.confirmed_task().unwrap();
            assert_eq!(task.task.owner, pair[0].principal());
            assert_eq!(task.task.input_refs.len(), 1);
            let rows = snapshot(f).await;
            let files = h.files();
            let app = router(&h, pair).await;
            let mut intent = h.intent(task).await;
            intent["reviewer_id"] = json!(pair[1].principal().principal_id);
            h.post(&app, owner, &intent, S::OK).await;
            intent["delegation_id"] = json!(Uuid::new_v4());
            h.call(&app, manager, "invite", &intent, S::NOT_FOUND).await;
            let grant = h.call(&app, owner, "invite", &intent, S::CREATED).await;
            let opened = h.call(&app, reviewer, "open", &grant, S::OK).await;
            assert_eq!(opened["review_state"], "invited");
            assert!(opened["manifest"] == json!(task.manifest));
            let mut pins = intent["targets"].clone();
            pins[0]["bytes_base64"] = json!(expected);
            assert!(opened["inputs"] == pins);
            h.call(&app, owner, "opinion", &grant, S::NOT_FOUND).await;

            let mut submit = grant.clone();
            submit["verdict"] = json!("approved");
            submit["comment"] = json!("Reviewed the report summary only.");
            for actor in [manager, owner] {
                h.call(&app, actor, "submit", &submit, S::NOT_FOUND).await;
            }
            // The server derives the exact task revision from the invitation.
            let mut other = submit.clone();
            other["task_revision"] = json!(2);
            h.call(&app, reviewer, "submit", &other, S::BAD_REQUEST)
                .await;
            let opinion = h.call(&app, reviewer, "submit", &submit, S::OK).await;
            assert_eq!(opinion["reviewer_id"], intent["reviewer_id"]);
            assert_eq!(opinion["task_id"], intent["task_id"]);
            assert_eq!(opinion["task_revision"], intent["task_revision"]);
            assert_eq!(opinion["verdict"], "approved");

            // Even an affirmative opinion leaves acceptance to the owner.
            let decision = selection(&opinion);
            h.call(&app, owner, "acceptance", &decision, S::NOT_FOUND)
                .await;
            h.check_ledger([1, 1, 1, 1, 0]).await;
            h.call(&app, owner, "revoke", &confirm(grant.clone()), S::OK)
                .await;
            h.call(&app, reviewer, "open", &grant, S::NOT_FOUND).await;
            h.call(&app, reviewer, "submit", &submit, S::NOT_FOUND)
                .await;
            h.call(&app, owner, "accept", &confirm(decision), S::NOT_FOUND)
                .await;
            h.check_ledger([1, 1, 2, 1, 0]).await;
            assert!(snapshot(f).await == rows && h.files() == files);
            drop((app, publication, source));
            h.finish().await;
        })
    })
    .await;
}

use super::{
    fixture::{manifest, Fixture},
    support::*,
    *,
};
use axum::{body::Body, http::StatusCode as S};
use serde_json::json;

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_empty_and_text() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = h.router().await;
            let task = h.task(1, 0, "Minutes").await;
            let empty = h.intent(&task).await;
            h.post(&app, 0, &empty, S::OK).await;

            let a = h.artifact(0, b"Agenda").await;
            let b = h.artifact(0, "会议纪要".as_bytes()).await;
            let task = h
                .task_manifest(
                    2,
                    0,
                    manifest("Meeting", vec![b.reference.clone(), a.reference]),
                )
                .await;
            let body = h.intent(&task).await;
            h.post(&app, 0, &body, S::OK).await;
            // The newer Artifact revision is not the pinned input. Never return either body.
            h.revise(&b, b"Unshared replacement").await;
            h.post(&app, 0, &body, S::OK).await;
            let mut reversed = body.clone();
            reversed["targets"].as_array_mut().unwrap().reverse();
            h.post(&app, 0, &reversed, S::NOT_FOUND).await;
            let mut wrong_digest = body.clone();
            wrong_digest["targets"][0]["sha256"] = json!("a".repeat(64));
            h.post(&app, 0, &wrong_digest, S::NOT_FOUND).await;
            std::fs::remove_file(h.blob(&b.reference)).unwrap();
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_selectors() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            h.check_configuration().await;
            let app = h.router().await;
            let task = h.task(1, 0, "Minutes").await;
            let body = h.intent(&task).await;
            let foreign = h.task(2, 1, "Private").await;
            for (field, value) in [
                ("task_revision", json!(2)),
                ("task_id", json!(foreign.task.reference.task_id)),
                ("task_id", json!(Uuid::new_v4())),
                ("policy", json!({"name":"sample.review", "version":2})),
                ("validity", json!({"not_before": 10, "expires_at": 20})),
            ] {
                let mut changed = body.clone();
                changed[field] = value;
                h.post(&app, 0, &changed, S::NOT_FOUND).await;
            }
            h.post(&app, 0, &body, S::OK).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_participants() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = h.router().await;
            let task = h.task(1, 0, "Minutes").await;
            let body = h.intent(&task).await;
            // Both members have teaching roles in this fixture. They cannot exchange roles
            // on this exact delegation or bypass the bound account incarnation.
            h.post(&app, 1, &body, S::NOT_FOUND).await;
            h.post(&app, 0, &body, S::OK).await;
            for index in [0, 1] {
                let mut participants = h.participants();
                participants[index] = ReviewParticipantRef::new(
                    participants[index].principal(),
                    Uuid::new_v4().try_into().unwrap(),
                );
                let other = h.bound_router(&h.ledger, participants).await;
                h.post(&other, 0, &body, S::NOT_FOUND).await;
            }
            check_ordinary_members(&h).await;
            h.suspend(1).await;
            h.post(&app, 0, &body, S::NOT_FOUND).await;
            f.sql(&format!("DELETE FROM {}.sessions", f.source)).await;
            h.post(&app, 0, &body, S::UNAUTHORIZED).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

// Use the manager only for fixture setup. The owner and reviewer below have neither
// teaching roles nor deployment rights. Only the new owner may make this observation.
pub(super) async fn ordinary_members(h: &Harness<'_>) -> [ReviewParticipantRef; 2] {
    use cyanrex_engine::services::{
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionBindCommand, SessionPolicyCommand,
        },
        collaboration_identity_store::{CollaborationIdentityStore, LegacyAccessPolicy},
    };
    let scope = h.f.config().scope();
    let source = DurableAuthSource::new(h.f.owner().clone(), scope.authority_id);
    let registry = CollaborationIdentityStore::new(h.f.owner().clone());
    let target = source
        .bind_session_account(
            &h.tokens[0],
            &SessionBindCommand {
                command_id: Uuid::new_v4().try_into().unwrap(),
                workspace: scope,
                target: DurableAccountRef {
                    authority_id: scope.authority_id,
                    username: "index-owner-2".parse().unwrap(),
                    account_id: Uuid::from_u128(8302).try_into().unwrap(),
                },
            },
        )
        .await
        .unwrap()
        .entry
        .after;
    let pair = [
        h.participants()[1],
        ReviewParticipantRef::new(target.principal.reference, target.account_id),
    ];
    for member in pair {
        let principal_id = member.principal().principal_id;
        let current = registry.legacy_access(scope, principal_id).await.unwrap();
        source
            .apply_session_policy_command(
                &h.tokens[0],
                &SessionPolicyCommand {
                    command_id: Uuid::new_v4().try_into().unwrap(),
                    expected_revision: current.map(|p| p.revision),
                    desired: LegacyAccessPolicy {
                        membership: Membership {
                            workspace: scope,
                            principal_id,
                            role_refs: vec![],
                            status: MembershipStatus::Active,
                        },
                        deployment_granted: false,
                    },
                },
            )
            .await
            .unwrap();
    }
    pair
}

async fn check_ordinary_members(h: &Harness<'_>) {
    let pair = ordinary_members(h).await;
    let task = h.task(3, 1, "Minutes").await;
    let mut body = h.intent(&task).await;
    body["reviewer_id"] = json!(pair[1].principal().principal_id);
    let app = h.bound_router(&h.ledger, pair).await;
    h.post(&app, 1, &body, S::OK).await;
    h.post(&app, 2, &body, S::NOT_FOUND).await;
    h.post(&app, 0, &body, S::NOT_FOUND).await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_ledger() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = h.router().await;
            let task = h.task(1, 0, "Minutes").await;
            let body = h.intent(&task).await;
            h.post(&app, 0, &body, S::OK).await;
            f.sql(&format!("REVOKE USAGE ON SCHEMA {LEDGER} FROM {}", f.role))
                .await;
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            f.sql(&format!("GRANT USAGE ON SCHEMA {LEDGER} TO {}", f.role))
                .await;
            h.post(&app, 0, &body, S::OK).await;
            f.sql(&format!("GRANT USAGE ON SCHEMA {LEDGER} TO PUBLIC"))
                .await;
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            f.sql(&format!("REVOKE USAGE ON SCHEMA {LEDGER} FROM PUBLIC"))
                .await;
            for table in TABLES {
                f.sql(&format!(
                    "REVOKE SELECT ON {LEDGER}.{table} FROM {}",
                    f.role
                ))
                .await;
                h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
                f.sql(&format!("GRANT SELECT ON {LEDGER}.{table} TO {}", f.role))
                    .await;
            }
            let marker = TABLES[0];
            // Access to a private ledger cannot be inherited through a public read grant.
            for grant in ["SELECT", "SELECT (singleton)"] {
                f.sql(&format!("GRANT {grant} ON {LEDGER}.{marker} TO PUBLIC"))
                    .await;
                h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
                f.sql(&format!("REVOKE {grant} ON {LEDGER}.{marker} FROM PUBLIC"))
                    .await;
            }
            f.sql(&format!(
                "GRANT SELECT ON {LEDGER}.{marker} TO {} WITH GRANT OPTION",
                f.role
            ))
            .await;
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            f.sql(&format!(
                "REVOKE GRANT OPTION FOR SELECT ON {LEDGER}.{marker} FROM {}",
                f.role
            ))
            .await;
            h.post(&app, 0, &body, S::OK).await;
            for pins in h.ledger.mismatches() {
                let drifted = h.bound_router(&pins, h.participants()).await;
                h.post(&drifted, 0, &body, S::SERVICE_UNAVAILABLE).await;
            }
            // Change the installed marker after constructing the router, not the expectation.
            h.toggle_binding().await;
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            h.toggle_binding().await;
            h.post(&app, 0, &body, S::OK).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_original_storage() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = h.router().await;
            let task = h.task(1, 0, "Meeting").await;
            let body = h.intent(&task).await;
            h.post(&app, 0, &body, S::OK).await;
            assert!(h.root.swap());
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            assert!(h.root.restore());
            h.post(&app, 0, &body, S::OK).await;

            // A copied schema marker has the same values, owner and read grants but a new OID.
            let marker = TABLES[0];
            f.sql(&format!(
                "ALTER TABLE {LEDGER}.{marker} RENAME TO held_marker"
            ))
            .await;
            f.sql(&format!(
                "CREATE TABLE {LEDGER}.{marker} (LIKE {LEDGER}.held_marker INCLUDING ALL)"
            ))
            .await;
            f.sql(&format!(
                "INSERT INTO {LEDGER}.{marker} SELECT * FROM {LEDGER}.held_marker"
            ))
            .await;
            f.sql(&format!("GRANT SELECT ON {LEDGER}.{marker} TO {}", f.role))
                .await;
            h.post(&app, 0, &body, S::SERVICE_UNAVAILABLE).await;
            f.sql(&format!("DROP TABLE {LEDGER}.{marker}")).await;
            f.sql(&format!(
                "ALTER TABLE {LEDGER}.held_marker RENAME TO {marker}"
            ))
            .await;
            h.post(&app, 0, &body, S::OK).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

#[tokio::test]
#[ignore = "requires a disposable CYANREX_TEST_DATABASE_URL with database and role administration"]
async fn postgres_platform_review_preflight_wire() {
    Fixture::checked(|f| {
        Box::pin(async move {
            let h = Harness::new(f).await;
            let app = h.router().await;
            let task = h.task(1, 0, "Meeting").await;
            let body = h.intent(&task).await;
            for (key, value) in [
                ("delegation_id", json!(Uuid::new_v4())),
                ("confirm", json!(true)),
                ("owner", json!(h.participants()[0])),
                ("reviewer_id", json!(Uuid::new_v4())),
                ("account_id", json!(Uuid::new_v4())),
                ("task_revision", json!(0)),
                ("targets", json!([[1, 2, 3]])),
                ("policy", json!(["sample.review", 1])),
            ] {
                let mut extra = body.clone();
                extra[key] = value;
                h.rejected(
                    &app,
                    h.request(0, &extra),
                    S::BAD_REQUEST,
                    "invalid_request",
                )
                .await;
            }
            let mut duplicate = h.request(0, &body);
            *duplicate.body_mut() = Body::from(
                body.to_string()
                    .replace("\"version\":1", "\"version\":1,\"version\":1"),
            );
            h.rejected(&app, duplicate, S::BAD_REQUEST, "invalid_request")
                .await;
            let mut oversized = h.request(0, &body);
            *oversized.body_mut() = Body::from(vec![b' '; MAX_REVIEW_DELEGATION_JSON_BYTES + 1]);
            h.rejected(&app, oversized, S::PAYLOAD_TOO_LARGE, "request_too_large")
                .await;
            for key in ["origin", "x-cyanrex-platform-request"] {
                let mut req = h.request(0, &body);
                req.headers_mut().remove(key);
                h.rejected(&app, req, S::FORBIDDEN, "request_forbidden")
                    .await;
            }
            let mut req = h.request(0, &body);
            req.headers_mut().remove("cookie");
            h.rejected(&app, req, S::UNAUTHORIZED, "invalid_session")
                .await;
            let mut req = h.request(0, &body);
            *req.method_mut() = axum::http::Method::GET;
            h.rejected(&app, req, S::METHOD_NOT_ALLOWED, "method_not_allowed")
                .await;
            let mut req = h.request(0, &body);
            *req.uri_mut() = "/platform/v1/reviews/preflight?task_id=x".parse().unwrap();
            h.rejected(&app, req, S::BAD_REQUEST, "invalid_request")
                .await;
            // Unconsumed responses share the same capacity across router clones.
            use tower::ServiceExt;
            let mut pending = Vec::new();
            for _ in 0..4 {
                let response = app.clone().oneshot(h.request(0, &body)).await.unwrap();
                assert_eq!(response.status(), S::OK);
                pending.push(response);
            }
            h.rejected(
                &app,
                h.request(0, &body),
                S::SERVICE_UNAVAILABLE,
                "capacity_exhausted",
            )
            .await;
            drop(pending.pop().unwrap());
            h.post(&app, 0, &body, S::OK).await;
            drop(pending);
            for name in [
                "invite",
                "share",
                "open",
                "submit",
                "opinion",
                "accept",
                "acceptance",
                "revoke",
            ] {
                let mut req = h.request(0, &body);
                *req.uri_mut() = format!("/platform/v1/reviews/{name}").parse().unwrap();
                h.rejected(&app, req, S::NOT_FOUND, "not_found").await;
            }
            h.post(&app, 0, &body, S::OK).await;
            drop(app);
            h.finish().await;
        })
    })
    .await;
}

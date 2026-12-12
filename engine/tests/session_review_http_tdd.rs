#![cfg(unix)]
//! Two independent, role-free Sessions across the real standalone HTTP router and PostgreSQL.
use axum::{
    body::{to_bytes, Body},
    http::{Request, StatusCode as S},
    Router,
};
use chrono::Utc;
use cyanrex_engine::{
    models::collaboration::*,
    platform_http::{build_review_router, ReviewHttpState},
    services::{
        artifact_store::{ArtifactDraft, ArtifactStore},
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionArtifactWorkspace, SessionBindCommand,
            SessionCatalogTaskContentWorkspace, SessionPolicyCommand,
            SessionReviewDelegationIssueError as IssueError,
            SessionReviewDelegationIssueWorkspace as IssueWorkspace,
            SessionReviewDelegationPreflightError as Error,
            SessionReviewDelegationPreflightWorkspace as Workspace, SessionTaskContent,
            SessionTaskContentWorkspace, SessionTaskError, SessionTaskInputs,
            SessionTaskInputsWorkspace, SessionTaskWorkspace,
        },
        collaboration_identity_store::{
            CollaborationIdentityStore, LegacyAccessPolicy, StoredLegacyAccessPolicy,
            StoredLegacyIdentity,
        },
        review_delegation_store::*,
        task_catalog::TaskDefinitionCatalog,
        task_store::{TaskContentSnapshot, TaskContentStore, TaskStore},
    },
};
use serde_json::{json, Value};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use std::{fs, path::PathBuf};
use tower::ServiceExt;
use uuid::Uuid;

#[allow(dead_code)]
#[path = "durable_auth_source/fixture.rs"]
mod source_fixture;
use source_fixture::{authority, id, otp, PASSWORD};
#[allow(dead_code)]
#[path = "durable_collaboration/fixture.rs"]
mod identity_fixture;
use identity_fixture::scope;
#[allow(dead_code)]
#[path = "session_task_content/fixture.rs"]
mod content;
#[allow(dead_code)]
#[path = "session_task_inputs/fixture.rs"]
mod input_fixture;
#[allow(dead_code)]
#[path = "review_delegation_sql_origin/fixture.rs"]
mod origins;
#[allow(dead_code)]
#[path = "session_review_delegation_preflight/support.rs"]
mod support;

fn policy() -> VersionedName {
    VersionedName {
        name: "sample.review".parse().unwrap(),
        version: 1.try_into().unwrap(),
    }
}

#[allow(dead_code)]
#[path = "session_review_delegation_issue/fixture.rs"]
mod fixture;

use fixture::Fixture;
#[path = "session_review_http/flow.rs"]
mod flow;

const ORIGIN: &str = "https://platform.example";

fn command(name: &str, token: &str, body: &Value) -> Request<Body> {
    Request::builder()
        .method("POST")
        .uri(format!("/platform/v1/reviews/{name}"))
        .header("x-cyanrex-platform-request", "1")
        .header("origin", ORIGIN)
        .header("cookie", format!("cyanrex_platform_session={token}"))
        .header("content-type", "application/json")
        .body(Body::from(body.to_string()))
        .unwrap()
}

fn grant(key: ReviewDelegationId) -> Value {
    json!({"schema_version":1,"delegation_id":key,"delegation_revision":1})
}

fn submit(key: ReviewDelegationId) -> Value {
    let mut body = grant(key);
    body["verdict"] = json!("approved");
    body["comment"] = json!("Checked the minutes.\n已确认。");
    body
}

fn confirm(mut body: Value) -> Value {
    body["confirm"] = json!(true);
    body
}

fn decision(opinion: &Value) -> Value {
    let mut body = json!({});
    for field in [
        "schema_version",
        "delegation_id",
        "delegation_revision",
        "task_id",
        "task_revision",
        "policy",
        "review_id",
        "review_revision",
    ] {
        assert!(!opinion[field].is_null());
        body[field] = opinion[field].clone();
    }
    body
}

fn pin(input: &ArtifactRef) -> Value {
    json!({"artifact_id":input.artifact_id,"revision_id":input.revision_id,"sha256":input.sha256})
}

impl Fixture {
    fn route(&self, owner: ReviewParticipantRef, reviewer: ReviewParticipantRef) -> Router {
        build_review_router(
            ReviewHttpState::new(
                self.auth.source.clone(),
                self.issue_workspace.clone(),
                owner,
                reviewer,
                ORIGIN,
            )
            .unwrap(),
        )
    }

    fn router(&self) -> Router {
        self.route(self.owner, self.reviewer)
    }

    fn invitation(&self, task: &TaskSnapshot, key: ReviewDelegationId) -> Value {
        json!({
            "schema_version":1,"delegation_id":key,
            "task_id":task.reference.task_id,"task_revision":task.revision,
            "reviewer_id":self.reviewer.principal().principal_id,
            "targets":task.input_refs.iter().map(pin).collect::<Vec<_>>(),
            "policy":policy(),"validity":self.window,
        })
    }

    async fn send(&self, app: &Router, req: Request<Body>, expected: S) -> Value {
        let action = req.uri().path().to_owned();
        let response = app.clone().oneshot(req).await.unwrap();
        let result = self.check(response, expected, &action).await;
        if !expected.is_success() {
            let code = match expected {
                S::NOT_FOUND => "not_found",
                S::CONFLICT => "conflict",
                S::UNAUTHORIZED => "invalid_session",
                S::SERVICE_UNAVAILABLE => "service_unavailable",
                _ => panic!("unexpected status"),
            };
            assert!(
                result == json!({"schema_version":1,"error":{"code":code,"outcome":"unconfirmed"}}),
                "{action}"
            );
        }
        result
    }

    async fn check(&self, response: axum::response::Response, expected: S, action: &str) -> Value {
        assert_eq!(response.status(), expected, "{action}");
        let headers = response.headers();
        assert_eq!(headers["cache-control"], "no-store");
        assert_eq!(headers["pragma"], "no-cache");
        assert_eq!(headers["x-content-type-options"], "nosniff");
        assert_eq!(headers["content-type"], "application/json");
        for key in [
            "set-cookie",
            "access-control-allow-origin",
            "retry-after",
            "location",
        ] {
            assert!(!headers.contains_key(key));
        }
        let bytes = to_bytes(response.into_body(), 64 * 1024).await.unwrap();
        let wire = std::str::from_utf8(&bytes).unwrap();
        // Avoid printing credentials, private content or complete responses on test failure.
        for sensitive in [
            self.owner.account_id().to_string().as_str(),
            self.reviewer.account_id().to_string().as_str(),
            &self.auth.learner_token,
            &self.auth.target_token,
            &self.auth.manager_token,
            &self.namespace,
            &self.task_schema,
            &self.artifact_schema,
            &self.auth.base.schema,
            "account_id",
            "source-learner",
            "source-target",
            "source-manager",
            "session_token",
            "parent_revision",
        ] {
            assert!(!wire.contains(sensitive));
        }
        let result: Value = serde_json::from_slice(&bytes).unwrap();
        assert!(result["schema_version"] == 1);
        result
    }

    async fn refused(&self, app: &Router, req: Request<Body>, expected: S, code: &str) {
        let response = app.clone().oneshot(req).await.unwrap();
        if expected == S::METHOD_NOT_ALLOWED {
            assert_eq!(response.headers()["allow"], "POST");
        }
        let result = self.check(response, expected, code).await;
        assert!(
            result == json!({"schema_version":1,"error":{"code":code,"outcome":"not_attempted"}})
        );
    }

    async fn post(&self, app: &Router, token: &str, name: &str, body: &Value, status: S) -> Value {
        let result = self.send(app, command(name, token, body), status).await;
        if status.is_success() {
            assert!(result["delegation_id"] == body["delegation_id"]);
            assert!(result["delegation_revision"] == if name == "revoke" { 2 } else { 1 });
        }
        result
    }

    async fn invite(&self, app: &Router, task: &TaskSnapshot) -> ReviewDelegationId {
        let key = id();
        self.post(
            app,
            &self.auth.learner_token,
            "invite",
            &self.invitation(task, key),
            S::CREATED,
        )
        .await;
        key
    }

    async fn approvals(&self) -> i64 {
        query("SELECT count(*) FROM collaboration_task_acceptances")
            .fetch_one(&self.ledger)
            .await
            .unwrap()
            .get(0)
    }
}

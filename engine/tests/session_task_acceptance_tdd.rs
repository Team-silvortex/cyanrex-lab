#![cfg(unix)]
//! Exact-version owner acceptance is a separate decision from a human opinion.
use chrono::Utc;
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        artifact_store::{ArtifactDraft, ArtifactStore},
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionArtifactWorkspace, SessionBindCommand,
            SessionPolicyCommand, SessionReviewDelegationIssueError as IssueError,
            SessionReviewDelegationIssueWorkspace as IssueWorkspace,
            SessionReviewDelegationPreflightError as Error,
            SessionReviewDelegationPreflightWorkspace as Workspace, SessionTaskAcceptance,
            SessionTaskAcceptanceError as AcceptError, SessionTaskAcceptanceRequest as Request,
            SessionTaskContent, SessionTaskContentWorkspace, SessionTaskError, SessionTaskInputs,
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
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use std::{fs, path::PathBuf};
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

use cyanrex_engine::services::review_store::HumanReviewEdit;
use fixture::Fixture;
use origins::rev;

#[path = "session_task_acceptance/behavior.rs"]
mod behavior;

const ACCEPTANCES: &str = "collaboration_task_acceptances";
type Outcome = Result<Option<SessionTaskAcceptance>, AcceptError>;

impl Fixture {
    async fn invite(&self, task: &TaskSnapshot) -> ReviewDelegationId {
        let key = id();
        let issued = self
            .auth
            .source
            .issue_session_review_invitation(
                &self.auth.learner_token,
                &self.issue_workspace,
                key,
                self.intent(task),
            )
            .await
            .unwrap();
        assert_eq!(issued.id(), key);
        assert_eq!(issued.revision(), rev(1));
        key
    }

    async fn request_for(&self, task: &TaskSnapshot, verdict: HumanReviewVerdict) -> Request {
        let key = self.invite(task).await;
        let opinion = self
            .auth
            .source
            .submit_session_delegated_review(
                &self.auth.target_token,
                &self.issue_workspace,
                key,
                rev(1),
                HumanReviewEdit::new(verdict, "Review of these minutes").unwrap(),
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(opinion.review().reviewer, self.reviewer.principal());
        assert_eq!(opinion.task(), task.reference);
        assert_eq!(opinion.task_revision(), task.revision);
        assert!(opinion.review().targets == task.input_refs);
        let request = Request {
            delegation_id: key,
            delegation_revision: rev(1),
            task: task.reference,
            task_revision: task.revision,
            policy: policy(),
            review: opinion.review().reference,
        };
        let proposed = opinion.acceptance_request();
        if verdict == HumanReviewVerdict::Approved {
            assert!(proposed.as_ref() == Some(&request));
        } else {
            assert!(proposed.is_none());
        }
        request
    }

    async fn approved(&self, task: &TaskSnapshot) -> Request {
        self.request_for(task, HumanReviewVerdict::Approved).await
    }

    async fn accept_as(&self, token: &str, request: &Request) -> Outcome {
        self.auth
            .source
            .accept_session_task_revision(token, &self.issue_workspace, request)
            .await
    }

    async fn accept(&self, request: &Request) -> Outcome {
        self.accept_as(&self.auth.learner_token, request).await
    }

    async fn inspect_as(&self, token: &str, request: &Request) -> Outcome {
        self.auth
            .source
            .read_session_task_acceptance(token, &self.issue_workspace, request)
            .await
    }

    async fn inspect(&self, request: &Request) -> Outcome {
        self.inspect_as(&self.auth.learner_token, request).await
    }

    async fn absent(&self, request: &Request) {
        assert!(self.accept(request).await.unwrap().is_none());
        assert!(self.inspect(request).await.unwrap().is_none());
    }

    fn check(&self, accepted: &SessionTaskAcceptance, expected: &Request) {
        let actual = accepted.request();
        assert_eq!(actual.delegation_id, expected.delegation_id);
        assert_eq!(actual.delegation_revision, expected.delegation_revision);
        assert_eq!(actual.task, expected.task);
        assert_eq!(actual.task_revision, expected.task_revision);
        assert_eq!(actual.policy, expected.policy);
        assert_eq!(actual.review, expected.review);
        assert_eq!(accepted.owner(), self.owner.principal());
        assert_eq!(accepted.reviewer(), self.reviewer.principal());
        assert!(self
            .window
            .contains(accepted.accepted_at().unix_seconds() as u64));
    }

    async fn accepted_count(&self) -> i64 {
        query(&format!("SELECT count(*) FROM {ACCEPTANCES}"))
            .fetch_one(&self.ledger)
            .await
            .unwrap()
            .get(0)
    }

    async fn revoke(&self, key: ReviewDelegationId) {
        let revoked = self
            .auth
            .source
            .revoke_session_review_delegation_metadata(
                &self.auth.learner_token,
                self.issue_workspace.metadata(),
                key,
                rev(1),
            )
            .await
            .unwrap()
            .unwrap();
        assert_eq!(revoked.state(), ReviewDelegationState::Revoked);
    }
}

#[path = "session_task_acceptance/authority.rs"]
mod authority;
#[path = "session_task_acceptance/faults.rs"]
mod faults;
#[path = "session_task_acceptance/resources.rs"]
mod resources;
#[path = "session_task_acceptance/waits.rs"]
mod waits;

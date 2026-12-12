#![cfg(unix)]
//! Single-use delegated human opinions, separate from shared reads and Task acceptance.
use chrono::Utc;
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        artifact_store::{ArtifactDraft, ArtifactStore},
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionArtifactWorkspace, SessionBindCommand,
            SessionDelegatedReview, SessionDelegatedReviewError, SessionPolicyCommand,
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

#[path = "session_delegated_review/behavior.rs"]
mod behavior;

type Outcome = Result<Option<SessionDelegatedReview>, SessionDelegatedReviewError>;
const REVIEWS: &str = "collaboration_delegated_reviews";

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

    async fn submit_as(
        &self,
        token: &str,
        key: ReviewDelegationId,
        revision: RevisionNumber,
        verdict: HumanReviewVerdict,
        comment: &str,
    ) -> Outcome {
        self.auth
            .source
            .submit_session_delegated_review(
                token,
                &self.issue_workspace,
                key,
                revision,
                HumanReviewEdit::new(verdict, comment).unwrap(),
            )
            .await
    }

    async fn submit(&self, key: ReviewDelegationId) -> Outcome {
        self.submit_as(
            &self.auth.target_token,
            key,
            rev(1),
            HumanReviewVerdict::Approved,
            "",
        )
        .await
    }

    async fn opinion_as(
        &self,
        token: &str,
        key: ReviewDelegationId,
        revision: RevisionNumber,
    ) -> Outcome {
        self.auth
            .source
            .read_session_delegated_review(token, &self.issue_workspace, key, revision)
            .await
    }

    async fn opinion(&self, key: ReviewDelegationId) -> Outcome {
        self.opinion_as(&self.auth.learner_token, key, rev(1)).await
    }

    async fn totals(&self) -> (i64, i64) {
        let row = query(&format!("SELECT count(*), count(review_id) FROM {REVIEWS}"))
            .fetch_one(&self.ledger)
            .await
            .unwrap();
        (row.get(0), row.get(1))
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

#[path = "session_delegated_review/authority.rs"]
mod authority;
#[path = "session_delegated_review/faults.rs"]
mod faults;
#[path = "session_delegated_review/resources.rs"]
mod resources;
#[path = "session_delegated_review/waits.rs"]
mod waits;

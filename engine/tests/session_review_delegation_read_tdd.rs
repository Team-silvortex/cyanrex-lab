#![cfg(unix)]
//! Recipient-only shared reads of a delegation issued in the original Session ledger.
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
            SessionReviewDelegationPreflightWorkspace as Workspace, SessionReviewReadError,
            SessionReviewWork, SessionTaskContent, SessionTaskContentWorkspace, SessionTaskError,
            SessionTaskInputs, SessionTaskInputsWorkspace, SessionTaskWorkspace,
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

#[path = "session_review_delegation_read/authority.rs"]
mod authority;
#[path = "session_review_delegation_read/behavior.rs"]
mod behavior;
#[path = "session_review_delegation_read/resources.rs"]
mod resources;
#[path = "session_review_delegation_read/waits.rs"]
mod waits;

impl fixture::Fixture {
    async fn read_as(
        &self,
        token: &str,
        key: ReviewDelegationId,
        revision: RevisionNumber,
    ) -> Result<Option<SessionReviewWork>, SessionReviewReadError> {
        self.auth
            .source
            .read_session_review_delegation(token, &self.issue_workspace, key, revision)
            .await
    }

    async fn read(
        &self,
        key: ReviewDelegationId,
    ) -> Result<Option<SessionReviewWork>, SessionReviewReadError> {
        self.read_as(&self.auth.target_token, key, origins::rev(1))
            .await
    }
}

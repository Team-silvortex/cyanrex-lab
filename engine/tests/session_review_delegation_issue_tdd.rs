#![cfg(unix)]
//! Current-Session issuance against one original Source and explicitly installed ledger.
use chrono::Utc;
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        artifact_store::{ArtifactDraft, ArtifactStore},
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthSource, SessionArtifactWorkspace, SessionBindCommand,
            SessionCommandError, SessionPolicyCommand,
            SessionReviewDelegationIssueError as IssueError,
            SessionReviewDelegationIssueWorkspace as IssueWorkspace,
            SessionReviewDelegationMetadataError as MetadataError,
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

#[path = "session_review_delegation_issue/behavior.rs"]
mod behavior;
#[path = "session_review_delegation_issue/faults.rs"]
mod faults;
#[path = "session_review_delegation_issue/fixture.rs"]
mod fixture;
#[path = "session_review_delegation_issue/origination.rs"]
mod origination;
#[path = "session_review_delegation_issue/waits.rs"]
mod waits;

#[tokio::test]
async fn issue_cannot_capture_an_installation_from_a_closed_source() {
    let source = input_fixture::unavailable_source().await;
    let routing = ReviewDelegationSqlOrigins::new(
        ReviewSqlDatabaseOrigin::new(1, 2, 3).unwrap(),
        ReviewTaskSqlOrigin::new("private_tasks", 4, 5, 2, [6, 7, 8], [5; 3]).unwrap(),
        None,
    )
    .unwrap();
    let preflight = source
        .review_delegation_preflight_workspace(scope(), routing, None, policy(), None)
        .unwrap();
    assert!(source
        .review_delegation_issue_workspace(Uuid::new_v4(), "private_delegations", 8, preflight)
        .await
        .is_err());
}

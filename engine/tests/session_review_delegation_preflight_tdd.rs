#![cfg(unix)]
//! Preflight checks the current work and both participants without issuing a delegation.
use chrono::Utc;
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        artifact_store::{ArtifactDraft, ArtifactStore, ArtifactStoreError},
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthError, DurableAuthSource, SessionArtifactWorkspace,
            SessionBindCommand, SessionCatalogTaskContentWorkspace, SessionCatalogTaskWorkspace,
            SessionCommandError, SessionPolicyCommand,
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
        task_store::{TaskContentSnapshot, TaskContentStore, TaskDraft, TaskStore, TaskStoreError},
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
#[path = "session_review_delegation_preflight/authority.rs"]
mod authority;
#[path = "session_review_delegation_preflight/behavior.rs"]
mod behavior;
#[allow(dead_code)]
#[path = "session_task_content/fixture.rs"]
mod content;
#[path = "session_review_delegation_preflight/defaults.rs"]
mod defaults;
#[allow(dead_code)]
#[path = "session_task_inputs/fixture.rs"]
mod input_fixture;
#[allow(dead_code)]
#[path = "review_delegation_sql_origin/fixture.rs"]
mod origins;
#[path = "session_review_delegation_preflight/resources.rs"]
mod resources;
#[path = "session_review_delegation_preflight/support.rs"]
mod support;

fn policy() -> VersionedName {
    VersionedName {
        name: "sample.review".parse().unwrap(),
        version: 1.try_into().unwrap(),
    }
}

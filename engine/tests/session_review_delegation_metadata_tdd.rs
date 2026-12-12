//! Current-Session own ledger metadata only: fixtures do not authenticate issuance or share bytes.
use chrono::Utc;
use cyanrex_engine::{
    models::collaboration::*,
    services::{
        auth_service::durable_source::{
            DurableAccountRef, DurableAuthError, DurableAuthSource, SessionBindCommand,
            SessionCommandError, SessionPolicyCommand, SessionReviewDelegationMetadataError,
            SessionReviewDelegationMetadataWorkspace,
        },
        collaboration_identity_store::{
            CollaborationIdentityStore, IdentityStoreError, LegacyAccessPolicy,
            LegacyIdentityAction, LegacyIdentityCommand, StoredLegacyAccessPolicy,
            StoredLegacyIdentity,
        },
        review_delegation_store::*,
    },
};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use uuid::Uuid;

#[allow(dead_code)]
#[path = "durable_auth_source/fixture.rs"]
mod source_fixture;
use source_fixture::{authority, id, otp, PASSWORD};
#[allow(dead_code)]
#[path = "durable_collaboration/fixture.rs"]
mod identity_fixture;
use identity_fixture::scope;
#[path = "session_review_delegation_metadata/behavior.rs"]
mod behavior;
#[path = "session_review_delegation_metadata/boundaries.rs"]
mod boundaries;
#[path = "session_review_delegation_metadata/defaults.rs"]
mod defaults;
#[path = "session_review_delegation_metadata/faults.rs"]
mod faults;
#[path = "session_review_delegation_metadata/fixture.rs"]
mod fixture;
#[path = "session_review_delegation_metadata/lifecycle.rs"]
mod lifecycle;
#[allow(dead_code)]
#[path = "review_delegation_sql_origin/fixture.rs"]
mod origin_fixture;
#[path = "session_review_delegation_metadata/waits.rs"]
mod waits;

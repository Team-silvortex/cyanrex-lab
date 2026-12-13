#![cfg(unix)]
//! Same retained host storage, pre-existing synthetic Sessions and a separately installed
//! review ledger. Only the combined router receives a separate Session command handle.
//! No login, browser or listener in this suite.
use cyanrex_engine::{models::collaboration::*, services::review_delegation_store::*};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use uuid::Uuid;

mod config {
    use cyanrex_engine::models::collaboration::WorkspaceRef;
    pub(super) fn scope() -> WorkspaceRef {
        WorkspaceRef {
            authority_id: uuid::Uuid::from_u128(4201).try_into().unwrap(),
            workspace_id: uuid::Uuid::from_u128(4202).try_into().unwrap(),
        }
    }
}

#[allow(dead_code)]
#[path = "platform_host_preflight/fixture.rs"]
mod catalog_fixture;
#[allow(dead_code)]
#[path = "platform_catalog_expectation/support.rs"]
mod expectation_helpers;
#[allow(dead_code, unused_imports)]
#[path = "platform_task_content_connection/fixture.rs"]
mod fixture;
#[allow(dead_code)]
#[path = "platform_task_index_connection/fixture.rs"]
mod index_fixture;
#[allow(dead_code)]
#[path = "review_delegation_sql_origin/fixture.rs"]
mod origins;
#[path = "platform_task_index_connection/schema.rs"]
mod schema;
#[allow(dead_code)]
#[path = "platform_storage_connection/support.rs"]
mod storage_helpers;

#[path = "platform_review_preflight/activity.rs"]
mod activity;
#[path = "platform_review_preflight/conversations.rs"]
mod conversations;
#[path = "platform_review_preflight/flow.rs"]
mod flow;
#[path = "platform_review_preflight/gewyvern.rs"]
mod gewyvern;
#[path = "platform_review_preflight/inbox.rs"]
mod inbox;
#[path = "platform_review_preflight/mailbox.rs"]
mod mailbox;
#[path = "platform_review_preflight/messages.rs"]
mod messages;
#[path = "platform_review_preflight/outbox.rs"]
mod outbox;
#[path = "platform_review_preflight/roster.rs"]
mod roster;
#[path = "platform_review_preflight/support.rs"]
mod support;
#[path = "platform_review_preflight/sync.rs"]
mod sync;
#[path = "platform_review_preflight/threads.rs"]
mod threads;
#[path = "platform_review_preflight/waits.rs"]
mod waits;
#[path = "platform_review_preflight/workflow.rs"]
mod workflow;

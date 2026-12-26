#![cfg(target_os = "linux")]
//! Explicit collaboration host. Disposable roles and three real logins, without API interception.
use cyanrex_engine::{models::collaboration::*, services::review_delegation_store::*};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use uuid::Uuid;

#[allow(dead_code)]
#[path = "review_delegation_sql_origin/fixture.rs"]
mod origins;
mod platform_browser_collaboration;
mod config {
    use cyanrex_engine::models::collaboration::WorkspaceRef;
    pub(super) fn scope() -> WorkspaceRef {
        WorkspaceRef {
            authority_id: uuid::Uuid::from_u128(4801).try_into().unwrap(),
            workspace_id: uuid::Uuid::from_u128(4802).try_into().unwrap(),
        }
    }
}
#[allow(dead_code)]
#[path = "platform_browser_task_body/storage.rs"]
mod body_storage;
#[allow(dead_code)]
#[path = "platform_browser_tasks/fixture.rs"]
mod browser_fixture;
#[allow(dead_code)]
#[path = "platform_host_preflight/fixture.rs"]
mod catalog_fixture;
#[allow(dead_code)]
#[path = "platform_serve_loopback_tls_defaults/certificates.rs"]
mod certificates;
#[allow(dead_code)]
#[path = "platform_loopback_host/child.rs"]
mod child;
#[allow(dead_code, unused_imports)]
#[path = "platform_task_content_connection/fixture.rs"]
mod content_fixture;
#[allow(dead_code)]
#[path = "platform_catalog_expectation/support.rs"]
mod expectation_helpers;
#[allow(dead_code, unused_imports)]
#[path = "platform_browser_task_body/fixture.rs"]
mod fixture;
#[allow(dead_code)]
#[path = "platform_task_index_connection/fixture.rs"]
mod index_fixture;
#[allow(dead_code)]
#[path = "platform_config_input/kernel.rs"]
mod kernel;
#[allow(dead_code)]
#[path = "platform_login_connection/fixture.rs"]
mod login_fixture;
#[allow(dead_code)]
#[path = "platform_storage_markers/fixture.rs"]
mod marker_fixture;
#[allow(dead_code)]
#[path = "platform_marker_expectation/support.rs"]
mod marker_helpers;
#[allow(dead_code, unused_imports)]
#[path = "platform_browser_task_metadata/fixture.rs"]
mod metadata_fixture;
#[allow(dead_code)]
#[path = "platform_browser_task_first_body/process.rs"]
mod process;
#[path = "platform_task_index_connection/schema.rs"]
mod schema;
#[allow(dead_code)]
#[path = "platform_browser_task_first_body/storage.rs"]
mod storage;
#[allow(dead_code)]
#[path = "platform_storage_connection/support.rs"]
mod storage_helpers;

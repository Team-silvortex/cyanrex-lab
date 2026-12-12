//! R1b SQL origin metadata only; these fixtures never establish current Session authority.
use cyanrex_engine::{models::collaboration::*, services::review_delegation_store::*};
use sqlx_core::{query::query, row::Row};
use sqlx_postgres::{PgPool, PgPoolOptions};
use uuid::Uuid;

#[path = "review_delegation_sql_origin/behavior.rs"]
mod behavior;
#[path = "review_delegation_sql_origin/boundaries.rs"]
mod boundaries;
#[path = "review_delegation_sql_origin/defaults.rs"]
mod defaults;
#[path = "review_delegation_sql_origin/drift.rs"]
mod drift;
#[path = "review_delegation_sql_origin/faults.rs"]
mod faults;
#[path = "review_delegation_sql_origin/fixture.rs"]
mod fixture;
#[path = "review_delegation_sql_origin/privileges.rs"]
mod privileges;

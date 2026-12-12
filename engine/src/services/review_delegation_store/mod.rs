//! R1a/R1b explicit trusted metadata ledger, not runtime authority or a shared-work service.
//!
//! Supplied owner/reviewer claims are not authenticated. No Task, Artifact, Session, membership,
//! current-validity or byte lookup occurs. Optional SQL origins identify metadata only.
//! Construction is inert and installation is fresh-only.
//! Expired and revoked records retain quota. An unconfirmed COMMIT never permits retry/adoption.
use super::prepared_resource_sql;
use crate::{
    models::collaboration::*,
    sqlx_compat::{self as sqlx, PgPool, Postgres, Row},
    timestamp::UtcTimestamp,
};
use sqlx_core::transaction::Transaction;
use uuid::Uuid;

mod commands;
mod installation;
mod ledger;
mod mutation;
mod namespace;
mod read;
mod records;
mod schema;
mod shape;
mod sql_origin;

pub use sql_origin::{
    ReviewArtifactSqlOrigin, ReviewDelegationSqlOrigins, ReviewSqlDatabaseOrigin,
    ReviewTaskSqlOrigin,
};

#[cfg(test)]
mod read_context_tests;
#[cfg(test)]
mod writer_context_tests;
pub(crate) use mutation::PendingReviewDelegationMutation;

pub const MAX_REVIEW_DELEGATIONS: u32 = 256;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReviewDelegationState {
    Issued,
    Revoked,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StoredReviewDelegation {
    id: ReviewDelegationId,
    revision: RevisionNumber,
    intent: TaskReviewDelegationIntent,
    issued_at: UtcTimestamp,
    revoked_at: Option<UtcTimestamp>,
}

impl StoredReviewDelegation {
    pub fn id(&self) -> ReviewDelegationId {
        self.id
    }
    pub fn revision(&self) -> RevisionNumber {
        self.revision
    }
    pub fn state(&self) -> ReviewDelegationState {
        if self.revoked_at.is_some() {
            ReviewDelegationState::Revoked
        } else {
            ReviewDelegationState::Issued
        }
    }
    pub fn intent(&self) -> &TaskReviewDelegationIntent {
        &self.intent
    }
    pub fn issued_at(&self) -> UtcTimestamp {
        self.issued_at
    }
    pub fn revoked_at(&self) -> Option<UtcTimestamp> {
        self.revoked_at
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum ReviewDelegationStoreError {
    #[error("review delegation storage did not confirm the operation")]
    StorageUnavailable,
    #[error("unsupported review delegation schema")]
    UnsupportedSchema,
    #[error("review delegation namespace is not empty")]
    NamespaceNotEmpty,
    #[error("review delegation scope does not match")]
    ScopeMismatch,
    #[error("review delegation installation does not match")]
    IncarnationMismatch,
    #[error("review delegation SQL origin does not match")]
    SqlOriginMismatch,
    #[error("invalid review delegation input")]
    InvalidInput,
    #[error("invalid persisted review delegation")]
    InvalidRecord,
    #[error("review delegation transition conflicts")]
    Conflict,
    #[error("review delegation quota exceeded")]
    QuotaExceeded,
}

type Result<T> = std::result::Result<T, ReviewDelegationStoreError>;
type Tx<'a> = Transaction<'a, Postgres>;

impl From<sqlx::Error> for ReviewDelegationStoreError {
    fn from(error: sqlx::Error) -> Self {
        if error
            .as_database_error()
            .is_some_and(|error| error.is_unique_violation())
        {
            Self::Conflict
        } else {
            Self::StorageUnavailable
        }
    }
}

#[derive(Clone)]
pub struct ReviewDelegationStore {
    pool: PgPool,
    scope: WorkspaceRef,
    installation_id: Uuid,
    namespace: String,
    max_delegations: u32,
    sql_origins: Option<ReviewDelegationSqlOrigins>,
}

impl ReviewDelegationStore {
    pub(crate) fn namespace(&self) -> &str {
        &self.namespace
    }

    pub(crate) fn scope(&self) -> WorkspaceRef {
        self.scope
    }

    fn require_sql_origins(&self) -> Result<()> {
        if self.sql_origins.is_none() {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        Ok(())
    }

    /// Freeze explicit trusted configuration without connecting or adopting any ambient schema.
    pub fn new(
        pool: PgPool,
        scope: WorkspaceRef,
        installation_id: Uuid,
        namespace: impl Into<String>,
        max_delegations: u32,
    ) -> Result<Self> {
        let namespace = namespace.into();
        if !(1..=MAX_REVIEW_DELEGATIONS).contains(&max_delegations)
            || installation_id.get_version() != Some(uuid::Version::Random)
            || installation_id.get_variant() != uuid::Variant::RFC4122
            || !namespace::valid_name(&namespace)
        {
            return Err(ReviewDelegationStoreError::InvalidInput);
        }
        Ok(Self {
            pool,
            scope,
            installation_id,
            namespace,
            max_delegations,
            sql_origins: None,
        })
    }

    /// Freeze trusted physical SQL metadata coordinates. Never upgrade or adopt an old ledger.
    pub fn new_with_sql_origins(
        pool: PgPool,
        scope: WorkspaceRef,
        installation_id: Uuid,
        namespace: impl Into<String>,
        max_delegations: u32,
        origins: ReviewDelegationSqlOrigins,
    ) -> Result<Self> {
        let mut store = Self::new(pool, scope, installation_id, namespace, max_delegations)?;
        origins.check_ledger_namespace(&store.namespace)?;
        store.sql_origins = Some(origins);
        Ok(store)
    }

    async fn verify_sql_origins(&self, tx: &mut Tx<'_>) -> Result<()> {
        if let Some(origins) = &self.sql_origins {
            origins.verify(tx, self.scope).await?;
        }
        Ok(())
    }

    fn check_owner(&self, owner: ReviewParticipantRef) -> Result<()> {
        if owner.principal().authority_id != self.scope.authority_id {
            return Err(ReviewDelegationStoreError::ScopeMismatch);
        }
        Ok(())
    }

    fn check_intent(&self, intent: &TaskReviewDelegationIntent) -> Result<()> {
        if intent.task().workspace != self.scope {
            return Err(ReviewDelegationStoreError::ScopeMismatch);
        }
        self.check_owner(intent.owner())?;
        self.check_owner(intent.reviewer())?;
        if let Some(origins) = &self.sql_origins {
            origins.supports_targets(!intent.targets().is_empty())?;
        }
        Ok(())
    }
}

async fn bounded<T>(future: impl std::future::Future<Output = Result<T>>) -> Result<T> {
    tokio::time::timeout(std::time::Duration::from_secs(10), future)
        .await
        .map_err(|_| ReviewDelegationStoreError::StorageUnavailable)?
}

fn confirmed_one(rows: u64) -> Result<()> {
    if rows != 1 {
        return Err(ReviewDelegationStoreError::InvalidRecord);
    }
    Ok(())
}

//! Separate trusted metadata and Session-bound review delegation ledgers.
//!
//! Direct commands accept trusted declarations only. Session-bound operations borrow their
//! caller's transaction and rely on that caller for authentication and resource checks.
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

#[cfg(unix)]
mod acceptance;
mod commands;
mod installation;
mod ledger;
mod mutation;
mod namespace;
#[cfg(unix)]
mod opinion;
#[cfg(unix)]
mod outbox;
#[cfg(unix)]
mod pages;
#[cfg(unix)]
mod participants;
mod payload;
mod read;
mod records;
mod schema;
mod shape;
mod sql_origin;
#[cfg(unix)]
mod thread_files;
#[cfg(unix)]
pub(crate) use thread_files::StoredSnapshot;
#[cfg(unix)]
mod thread_messages;
#[cfg(unix)]
mod thread_reads;
#[cfg(unix)]
mod thread_tables;

#[cfg(unix)]
pub use outbox::{ReviewDelegationEvent, ReviewDelegationOutbox};
pub use sql_origin::{
    ReviewArtifactSqlOrigin, ReviewDelegationSqlOrigins, ReviewSqlDatabaseOrigin,
    ReviewTaskSqlOrigin,
};

#[cfg(test)]
mod read_context_tests;
#[cfg(all(test, unix))]
mod session_tests;
#[cfg(test)]
mod writer_context_tests;
#[cfg(unix)]
pub(crate) use acceptance::AcceptanceState;
pub(crate) use mutation::PendingReviewDelegationMutation;
#[cfg(unix)]
pub(crate) use opinion::ReviewInvitation;
#[cfg(unix)]
pub(crate) use pages::{ReviewPageSide, ReviewPageView, REVIEW_PAGE_SIZE};
#[cfg(unix)]
pub(crate) use schema::verify_session_marker;
#[cfg(unix)]
pub(crate) use thread_messages::{
    valid_thread_text, MessagePage, MessageWindow, ThreadMessage, ThreadMessageAction,
    ThreadMessageTables, MAX_THREAD_MESSAGES,
};
#[cfg(target_os = "linux")]
pub(crate) use thread_messages::{MAX_BYTES as MAX_TEXT_BYTES, PAGE_SIZE as MESSAGE_PAGE_SIZE};

pub const MAX_REVIEW_DELEGATIONS: u32 = 256;
#[cfg(unix)]
pub(crate) const MAX_REVIEWERS: usize = 8;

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

/// Previously recorded physical identity of a schema-3 ledger, in schema, heads,
/// changes, opinions and acceptances order. Never learned from a request.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct ReviewLedgerPins {
    pub(crate) namespace_oid: u32,
    pub(crate) namespace_owner: u32,
    pub(crate) relation_oids: [u32; 5],
    pub(crate) relation_owners: [u32; 5],
}

#[derive(Clone, PartialEq, Eq)]
struct Participants {
    owner: ReviewParticipantRef,
    reviewers: std::sync::Arc<[ReviewParticipantRef]>,
    // A one-member roster must not be interchangeable with the original pair.
    #[cfg(unix)]
    roster: bool,
}

impl Participants {
    fn includes(&self, owner: ReviewParticipantRef, reviewer: ReviewParticipantRef) -> bool {
        self.owner == owner && self.reviewers.contains(&reviewer)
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
    session_binding: Option<[u8; 64]>,
    participants: Option<Participants>,
    pins: Option<ReviewLedgerPins>,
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

    fn require_direct(&self) -> Result<()> {
        if self.session_binding.is_some() {
            return Err(ReviewDelegationStoreError::UnsupportedSchema);
        }
        Ok(())
    }

    fn schema_version(&self) -> i32 {
        if self.session_binding.is_some() {
            3
        } else if self.sql_origins.is_some() {
            2
        } else {
            1
        }
    }

    /// Select a fresh Session-only format before any IO. Never rebind an existing declaration.
    #[cfg(unix)]
    pub(crate) fn for_session(mut self, binding: [u8; 64]) -> Result<Self> {
        self.require_sql_origins()?;
        self.require_direct()?;
        self.session_binding = Some(binding);
        Ok(self)
    }

    /// Pin an existing participant filter without changing its pool or credentials.
    #[cfg(unix)]
    pub(crate) fn retain_ledger(
        &mut self,
        namespace: &str,
        installation: Uuid,
        limit: u32,
        pins: ReviewLedgerPins,
    ) -> Option<()> {
        self.participants.as_ref()?;
        if self.namespace != namespace
            || self.installation_id != installation
            || self.max_delegations != limit
            || self.pins.is_some_and(|original| original != pins)
        {
            return None;
        }
        self.pins = Some(pins);
        Some(())
    }

    /// Refuse misrouting before consulting any Session, including on metadata-only reopening.
    #[cfg(unix)]
    pub(crate) async fn session_source(&self, tx: &mut Tx<'_>) -> Result<Option<[u8; 32]>> {
        let Some(binding) = self.session_binding else {
            return Ok(None);
        };
        self.sql_origins
            .as_ref()
            .ok_or(ReviewDelegationStoreError::UnsupportedSchema)?
            .verify_database(tx)
            .await?;
        let mut source = [0; 32];
        source.copy_from_slice(&binding[..32]);
        Ok(Some(source))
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
            session_binding: None,
            participants: None,
            pins: None,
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
        if intent.task().workspace != self.scope
            || self
                .participants
                .as_ref()
                .is_some_and(|people| !people.includes(intent.owner(), intent.reviewer()))
        {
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

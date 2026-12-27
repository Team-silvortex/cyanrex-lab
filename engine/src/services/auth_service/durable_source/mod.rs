//! Explicit PostgreSQL authentication-source staging, not composed into AuthService or AppState.
//! Only an empty legacy auth schema can be activated; registration assigns no roles or Principal.
//! Separately initialized audited registries support explicit session-authorized staging commands.
//! No import, public registration/route, environment switch or memory credential/session fallback.
//! Account references and session snapshots are not reusable authorization for later commands.

use std::{
    collections::HashMap,
    future::Future,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use sqlx_core::transaction::Transaction;
use sqlx_postgres::PgConnection;
use uuid::Uuid;

use super::{
    build_otpauth_uri, generate_password_salt, generate_totp_secret, hash_session_token,
    same_credentials, RegisterOk, UserRecord,
};
use crate::{
    models::collaboration::{AuthorityId, ContractError, LegacyAccountId, LegacyUsername},
    sqlx_compat::{self as sqlx, PgPool, Postgres, Row},
    timestamp::{TimestampSpan, UtcTimestamp},
};
use password_work::{derive_password_hash, verify_password};

mod accounts;
#[cfg(unix)]
mod artifact_commands;
mod bootstrap;
#[cfg(unix)]
mod catalog_draft_publication;
#[cfg(unix)]
pub(crate) mod content_payload;
mod credentials;
#[cfg(unix)]
mod delegated_review;
mod deletion;
#[cfg(unix)]
mod draft_publication;
#[cfg(unix)]
mod draft_publication_checks;
#[cfg(unix)]
mod file_chunk_read;
#[cfg(unix)]
mod file_commands;
#[cfg(unix)]
mod file_download;
mod file_grant_management;
mod file_publisher_commands;
#[cfg(unix)]
mod file_publishing;
mod file_recipient_commands;
#[cfg(unix)]
mod file_sharing;
pub(crate) mod login_transaction;
mod namespace;
mod otp;
mod otp_consumption;
mod otp_storage;
mod password_profile;
mod password_work;
mod private_work;
pub(crate) mod reconciliation;
#[cfg(unix)]
mod review_commands;
#[cfg(unix)]
mod review_delegation_issue;
mod review_delegation_metadata;
#[cfg(unix)]
mod review_delegation_preflight;
#[cfg(unix)]
mod review_delegation_read;
#[cfg(unix)]
pub(crate) mod review_files;
#[cfg(unix)]
mod review_pages;
#[cfg(unix)]
pub(crate) mod review_preflight_transaction;
#[cfg(unix)]
mod review_threads;
mod schema;
mod session_cleanup;
mod session_commands;
mod session_source;
mod session_stock;
pub(crate) mod session_transaction;
mod sessions;
mod source_relations;
mod task_commands;
#[cfg(unix)]
pub(crate) mod task_content_transaction;
#[cfg(unix)]
pub(crate) mod task_create_transaction;
#[cfg(unix)]
pub(crate) mod task_delivery_transaction;
pub(crate) mod task_index_transaction;
#[cfg(unix)]
pub(crate) mod task_replace_transaction;
#[cfg(unix)]
pub(crate) mod task_text_artifact_transaction;
#[cfg(unix)]
mod task_workspace;
#[cfg(unix)]
pub(crate) mod text_artifact_transaction;

#[cfg(unix)]
pub use artifact_commands::{SessionArtifactError, SessionArtifactWorkspace};
pub use bootstrap::{AuthorityBootstrap, BootstrapError};
#[cfg(unix)]
pub use catalog_draft_publication::SessionCatalogTaskDraftPublication;
#[cfg(unix)]
pub use delegated_review::{
    SessionDelegatedReview, SessionDelegatedReviewError, SessionTaskAcceptance,
    SessionTaskAcceptanceError, SessionTaskAcceptanceRequest,
};
pub use deletion::SessionDeleteAccountCommand;
#[cfg(unix)]
pub use draft_publication::{
    SessionDraftCheckpointInspectionError, SessionDraftCheckpointObservation,
    SessionDraftCheckpointObservedOutcome, SessionDraftCheckpointState, SessionDraftDispatchError,
    SessionDraftIntentError, SessionDraftIntentWorkspace, SessionDraftJournalInspection,
    SessionDraftJournalObservationError, SessionDraftJournalObservedOutcome,
    SessionDraftJournalStepObservation, SessionDraftObservedOutcome,
    SessionDraftPublicationCheckpoint, SessionDraftPublicationError, SessionDraftPublicationIntent,
    SessionDraftPublicationObservation, SessionDraftPublicationProgress,
    SessionDraftPublicationState, SessionDraftPublicationStep, SessionDraftRecordedStepStatus,
    SessionJournaledTaskDraftPublication, SessionTaskDraftPublication,
    MAX_SESSION_DRAFT_CHECKPOINT_BYTES,
};
#[cfg(unix)]
pub use file_chunk_read::{
    SessionFileChunkRead, SessionFileChunkReadError, SessionFileChunkReadRequest,
    SessionFileChunkReadWorkspace,
};
#[cfg(unix)]
pub use file_commands::{
    SessionFileMetadataError, SessionFilePublicationWorkspace, SessionFileUploadWorkspace,
};
#[cfg(unix)]
pub use file_download::{
    SessionFileDownloadError, SessionFileDownloadRequest, SessionFileDownloadWorkspace,
};
pub use file_grant_management::SessionFileGrantManagementWorkspace;
pub use file_publisher_commands::{
    SessionFilePublisherGrantError, SessionFilePublisherGrantWorkspace,
};
#[cfg(unix)]
pub use file_publishing::{SessionFilePublishingError, SessionFilePublishingWorkspace};
pub use file_recipient_commands::{
    SessionFileRecipientGrantError, SessionFileRecipientGrantWorkspace,
};
#[cfg(unix)]
pub use file_sharing::{
    SessionFileRecipientGrantIssue, SessionFileSharingError, SessionFileSharingWorkspace,
};
pub(crate) use namespace::valid_name as valid_platform_namespace;
pub use reconciliation::{AuthorityReconciliation, ReconciliationError};
#[cfg(unix)]
pub use review_commands::{SessionReviewError, SessionReviewWorkspace};
#[cfg(unix)]
pub use review_delegation_issue::{
    SessionReviewDelegationIssueError, SessionReviewDelegationIssueWorkspace,
};
pub use review_delegation_metadata::{
    SessionReviewDelegationMetadataError, SessionReviewDelegationMetadataWorkspace,
};
#[cfg(unix)]
pub use review_delegation_preflight::{
    SessionReviewDelegationPreflightError, SessionReviewDelegationPreflightWorkspace,
};
#[cfg(unix)]
pub(crate) use review_delegation_read::SessionReviewAccess;
#[cfg(unix)]
pub use review_delegation_read::{SessionReviewReadError, SessionReviewWork};
#[cfg(unix)]
pub(crate) use review_pages::{
    SessionReviewActivityItem, SessionReviewActivityPage, SessionReviewPage, SessionReviewPageItem,
    SessionReviewProgress, SessionReviewSide, SessionReviewSummary, REVIEW_PAGE_SIZE,
};
#[cfg(target_os = "linux")]
pub(crate) use review_threads::ReviewSyncPins;
#[cfg(unix)]
pub(crate) use review_threads::{
    ReviewThreadAction, ReviewThreadReply, ReviewThreadRequest, ReviewThreadTables,
};
pub use session_commands::{SessionBindCommand, SessionCommandError, SessionPolicyCommand};
pub use session_stock::SessionStockLimits;
#[cfg(unix)]
pub use task_commands::{
    SessionCatalogTaskContentWorkspace, SessionCatalogTaskWorkspace, SessionTaskContent,
    SessionTaskContentWorkspace, SessionTaskInputs, SessionTaskInputsWorkspace,
};
pub use task_commands::{SessionTaskContentIndexWorkspace, SessionTaskError, SessionTaskWorkspace};

#[cfg(test)]
#[path = "session_stock_sql/mod.rs"]
mod session_stock_sql_tests;
#[cfg(test)]
#[path = "session_stock_tests.rs"]
mod session_stock_tests;

#[derive(Clone)]
pub struct DurableAuthSource {
    pool: PgPool,
    authority_id: AuthorityId,
    attempts: Arc<Mutex<HashMap<String, (u8, Instant)>>>,
    #[cfg(test)]
    otp_clock: Option<Arc<dyn Fn() -> UtcTimestamp + Send + Sync>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DurableAccountRef {
    pub authority_id: AuthorityId,
    pub username: LegacyUsername,
    pub account_id: LegacyAccountId,
}

/// Read-time authentication snapshot only; revocation can happen immediately after return.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DurableSession {
    pub account: DurableAccountRef,
    pub expires_at: UtcTimestamp,
}

// Secrets intentionally have no Debug or Serialize implementation.
pub struct DurableRegistration {
    pub account: DurableAccountRef,
    pub bootstrap: RegisterOk,
}
pub struct DurableLogin {
    pub token: String,
    pub session: DurableSession,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
pub enum DurableAuthError {
    #[error("durable authentication storage did not confirm the operation")]
    StorageUnavailable,
    #[error("unsupported durable authentication source schema")]
    UnsupportedSchema,
    #[error("durable authentication source authority does not match")]
    SourceMismatch,
    #[error(
        "existing accounts or sessions require reviewed migration, not empty-source installation"
    )]
    LegacyDataPresent,
    #[error("invalid durable authentication record")]
    InvalidRecord,
    #[error("invalid authentication input")]
    InvalidInput,
    #[error("account already exists")]
    AccountExists,
    #[error("invalid credentials")]
    InvalidCredentials,
    #[error("authentication attempts are temporarily limited")]
    RateLimited,
}
type Result<T> = std::result::Result<T, DurableAuthError>;
const SOURCE_SCHEMA_VERSION: i32 = 2;
impl From<otp_consumption::ConsumptionError> for DurableAuthError {
    fn from(error: otp_consumption::ConsumptionError) -> Self {
        match error {
            otp_consumption::ConsumptionError::InvalidState => Self::InvalidRecord,
            otp_consumption::ConsumptionError::InvalidCredentials => Self::InvalidCredentials,
        }
    }
}
impl From<sqlx::Error> for DurableAuthError {
    fn from(_: sqlx::Error) -> Self {
        Self::StorageUnavailable
    }
}
impl From<ContractError> for DurableAuthError {
    fn from(_: ContractError) -> Self {
        Self::InvalidRecord
    }
}
async fn bounded<T>(operation: impl Future<Output = Result<T>>) -> Result<T> {
    // Cancellation/timeout can race commit; failure never promises rollback.
    tokio::time::timeout(Duration::from_secs(10), operation)
        .await
        .map_err(|_| DurableAuthError::StorageUnavailable)?
}
fn confirmed_one(rows: u64) -> Result<()> {
    if rows == 1 {
        Ok(())
    } else {
        Err(DurableAuthError::StorageUnavailable)
    }
}
pub(crate) fn valid_token(token: &str) -> bool {
    token.len() == 36
        && Uuid::parse_str(token).is_ok_and(|id| !id.is_nil() && id.to_string() == token)
}

impl DurableAuthSource {
    /// Does not connect, seed an owner, install tables or read environment variables.
    pub fn new(pool: PgPool, authority_id: AuthorityId) -> Self {
        Self {
            pool,
            authority_id,
            attempts: Arc::new(Mutex::new(HashMap::new())),
            #[cfg(test)]
            otp_clock: None,
        }
    }
    async fn transaction(&self) -> Result<Transaction<'_, Postgres>> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("SET LOCAL lock_timeout = '2s'")
            .execute(&mut *tx)
            .await?;
        sqlx::query("SET LOCAL statement_timeout = '5s'")
            .execute(&mut *tx)
            .await?;
        Ok(tx)
    }
    async fn lock_source(&self, connection: &mut PgConnection, writer: bool) -> Result<()> {
        Self::lock_source_for(self.authority_id, connection, writer).await
    }
    async fn lock_source_for(
        authority_id: AuthorityId,
        connection: &mut PgConnection,
        writer: bool,
    ) -> Result<()> {
        // Coherent account/session snapshots, including absent rows, across independent pools.
        let query = if writer {
            "SELECT version, authority_id FROM collaboration_auth_source_schema WHERE singleton FOR UPDATE"
        } else {
            "SELECT version, authority_id FROM collaboration_auth_source_schema WHERE singleton FOR SHARE"
        };
        let row = sqlx::query(query).fetch_one(connection).await?;
        if row.try_get::<i32, _>("version")? != SOURCE_SCHEMA_VERSION {
            return Err(DurableAuthError::UnsupportedSchema);
        }
        if AuthorityId::try_from(row.try_get::<Uuid, _>("authority_id")?)? != authority_id {
            return Err(DurableAuthError::SourceMismatch);
        }
        Ok(())
    }
    async fn now(connection: &mut PgConnection) -> Result<UtcTimestamp> {
        // Fresh database time after lock waits; transaction-start timestamps can already be stale.
        Ok(sqlx::query("SELECT clock_timestamp() AS now")
            .fetch_one(connection)
            .await?
            .try_get("now")?)
    }
    fn admit_login(&self, username: &LegacyUsername) -> Result<()> {
        login_transaction::LoginContext::from_source(self).admit(username)
    }
    fn clear_login_attempts(&self, username: &LegacyUsername) {
        login_transaction::LoginContext::from_source(self).clear(username);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn login_admission_is_bounded_and_shared_by_clones() {
        let pool = sqlx::PgPoolOptions::new()
            .connect_lazy("postgres://synthetic@127.0.0.1/unused")
            .unwrap();
        let source = DurableAuthSource::new(pool, AuthorityId::try_from(Uuid::new_v4()).unwrap());
        for number in 0..1024 {
            source
                .admit_login(&format!("synthetic-{number}").parse().unwrap())
                .unwrap();
        }
        let clone = source.clone();
        assert_eq!(
            clone.admit_login(&"overflow-user".parse().unwrap()),
            Err(DurableAuthError::RateLimited)
        );
        let user = "synthetic-0".parse().unwrap();
        for _ in 0..4 {
            clone.admit_login(&user).unwrap();
        }
        assert_eq!(
            source.admit_login(&user),
            Err(DurableAuthError::RateLimited)
        );
        source.clear_login_attempts(&user);
        clone
            .admit_login(&"overflow-user".parse().unwrap())
            .unwrap();
    }
}
